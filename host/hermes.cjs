'use strict';

// Hermes API server v0.22.5 Runs protocol. Transport/authentication belong to the caller.
const { createHash } = require('node:crypto');
const hash = (value) => createHash('sha256').update(value).digest('hex').slice(0, 24);
const terminal = new Set(['completed', 'failed', 'cancelled', 'interrupted']);
const statusKind = (s) =>
  ({
    queued: 'pending',
    started: 'working',
    running: 'working',
    waiting_for_approval: 'approval',
    waiting_for_clarification: 'question',
    stopping: 'working',
    completed: 'done',
    failed: 'failed',
    cancelled: 'stopped',
    interrupted: 'failed',
    unknown: 'unknown',
  })[s] || 'unknown';
const textOf = (e) =>
  String(
    e.text ??
      e.output ??
      e.message ??
      e.preview ??
      e.description ??
      e.command ??
      e.error ??
      e.status ??
      e.event ??
      ''
  );
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

class Adapter {
  constructor(request, config) {
    if (
      typeof request !== 'function' ||
      !config ||
      typeof config.sessionKey !== 'string' ||
      !config.sessionKey ||
      typeof config.profile !== 'string' ||
      !config.profile
    )
      throw new Error('Hermes requires a sessionKey and profile');
    if (config.runId != null && (typeof config.runId !== 'string' || !config.runId))
      throw new Error('Invalid run ID');
    this.request = request;
    this.config = { ...config };
    this.runId = config.runId || null;
    this.prefix = config.profile === 'default' ? '' : '/p/' + encodeURIComponent(config.profile);
    this.events = [];
    this.keys = new Set();
    this.lastSeq = null;
    this.stream = null;
    this.terminalStreamDone = false;
    this.closed = false;
    this.caps = null;
    this.controls = [];
    this.status = null;
  }
  async json(path, options) {
    const response = await this.request(this.prefix + path, options);
    if (!response.ok) {
      const error = new Error(`Hermes HTTP ${response.status}`);
      error.status = response.status;
      throw error;
    }
    return response.json();
  }
  add(event) {
    if (this.keys.has(event.key)) return;
    this.keys.add(event.key);
    if (this.keys.size > 4096) this.keys.delete(this.keys.values().next().value);
    event.text = event.text.slice(0, 8200);
    this.events.push(event);
    if (this.events.length > 512) this.events.shift();
  }
  async capabilities() {
    const c = await this.json('/v1/capabilities');
    const f = c.features || {},
      ep = c.endpoints || {};
    const submit = f.run_submission === true || (f.run_submission !== false && !!ep.runs);
    const result = [];
    if (submit && f.run_status === true) result.push('start', 'continue');
    if (f.run_steer === true && f.run_status === true) result.push('steer');
    if (f.run_stop === true && f.run_status === true) result.push('stop');
    if ((f.run_approval_response === true || f.run_approval === true) && f.run_status === true)
      result.push('approve', 'deny');
    if ((f.run_clarify === true || !!ep.run_clarify) && f.run_status === true) result.push('clarify');
    this.caps = { actions: result, sse: f.run_events_sse === true };
    return this.caps;
  }
  async readStatus() {
    const s = await this.json('/v1/runs/' + encodeURIComponent(this.runId));
    if (s.run_id !== this.runId || s.session_id !== this.config.sessionKey)
      throw new Error('Hermes run/session identity mismatch');
    const nextControls = Array.isArray(s.pending_controls) ? s.pending_controls : [];
    for (const previous of this.controls) {
      if (!nextControls.some((c) => eq(c, previous)))
        this.add({
          id: this.runId,
          key: `${this.runId}:resolved:${hash(JSON.stringify(previous))}`,
          kind: 'resolved',
          text: 'Control no longer pending',
          control: structuredClone(previous),
        });
    }
    this.status = s;
    this.controls = nextControls;
    const kind = statusKind(s.status);
    this.add({
      id: this.runId,
      key: `${this.runId}:status:${hash(JSON.stringify([s.status, s.output, s.error]))}`,
      kind,
      text: textOf(s),
    });
    for (const c of this.controls) {
      if (!c || typeof c !== 'object') continue;
      const k =
        c.kind === 'approval'
          ? 'approval'
          : c.kind === 'clarification' || c.kind === 'clarify'
            ? 'question'
            : 'unknown';
      this.add({
        id: this.runId,
        key: `${this.runId}:control:${hash(JSON.stringify(c))}`,
        kind: k,
        text: textOf(c),
        control: structuredClone(c),
      });
    }
    return s;
  }
  ingest(frame, run) {
    if (run !== this.runId || !frame.data.length) return;
    let data;
    try {
      data = JSON.parse(frame.data.join('\n'));
    } catch {
      return;
    }
    if (!data || data.run_id !== run) return;
    const seq =
      Number.isSafeInteger(data.seq) && data.seq >= 0
        ? data.seq
        : /^\d+$/.test(frame.id || '')
          ? Number(frame.id)
          : null;
    if (seq !== null && (this.lastSeq === null || seq > this.lastSeq)) this.lastSeq = seq;
    const name = data.event || frame.event || '';
    const kind =
      name === 'approval.request'
        ? 'approval'
        : name.startsWith('clarification.')
          ? 'question'
          : name.startsWith('tool.')
            ? 'tool'
            : name === 'run.completed'
              ? 'done'
              : name === 'run.failed' || name === 'run.interrupted'
                ? 'failed'
                : name === 'run.cancelled'
                  ? 'stopped'
                  : name === 'replay.truncated'
                    ? 'unknown'
                    : name.startsWith('run.') ||
                        name.startsWith('message.') ||
                        name.startsWith('subagent.')
                      ? 'working'
                      : 'unknown';
    const event = {
      id: run,
      key: `${run}:sse:${seq === null ? hash(JSON.stringify(data)) : seq}`,
      kind,
      text: textOf(data),
    };
    // Only status.pending_controls supplies authoritative control identity.
    this.add(event);
  }
  startStream() {
    if (this.closed || this.stream || !this.runId || !this.caps.sse || this.terminalStreamDone) return;
    const run = this.runId,
      controller = new AbortController();
    const token = { controller };
    this.stream = token;
    token.promise = (async () => {
      try {
        const headers = { Accept: 'text/event-stream' };
        if (this.lastSeq !== null) headers['Last-Event-ID'] = String(this.lastSeq);
        const response = await this.request(
          this.prefix + '/v1/runs/' + encodeURIComponent(run) + '/events',
          { headers, signal: controller.signal }
        );
        if (
          !response.ok ||
          !response.body ||
          !(response.headers.get('content-type') || '').toLowerCase().includes('text/event-stream')
        )
          return;
        const reader = response.body.getReader(),
          decoder = new TextDecoder();
        let buffer = '',
          frame = { data: [] };
        const line = (l) => {
          if (!l) {
            this.ingest(frame, run);
            frame = { data: [] };
            return;
          }
          if (l.startsWith(':')) return;
          const i = l.indexOf(':'),
            field = i < 0 ? l : l.slice(0, i);
          let value = i < 0 ? '' : l.slice(i + 1);
          if (value.startsWith(' ')) value = value.slice(1);
          if (field === 'data') frame.data.push(value);
          else if (field === 'id' && !value.includes('\0')) frame.id = value;
          else if (field === 'event') frame.event = value;
        };
        while (!this.closed && !controller.signal.aborted) {
          const { value, done } = await reader.read();
          if (done) {
            if (terminal.has(this.status?.status)) this.terminalStreamDone = true;
            break;
          }
          buffer += decoder.decode(value, { stream: true });
          if (buffer.length > 1048576) throw new Error('SSE frame too large');
          let m;
          while ((m = /\r\n|\r|\n/.exec(buffer))) {
            if (m[0] === '\r' && m.index === buffer.length - 1) break;
            line(buffer.slice(0, m.index));
            buffer = buffer.slice(m.index + m[0].length);
          }
        }
      } catch (_) {
        /* Status polling recovers after disconnect; no writes are retried. */
      } finally {
        if (this.stream === token) this.stream = null;
      }
    })();
  }
  async snapshot() {
    if (this.closed) throw new Error('Adapter closed');
    const caps = await this.capabilities();
    if (this.runId) {
      await this.readStatus();
      this.startStream();
    }
    return {
      task: this.config.sessionKey,
      generation: 1,
      capabilities: [...caps.actions],
      events: structuredClone(this.events),
    };
  }
  async act(action, payload = {}) {
    if (this.closed) throw new Error('Adapter closed');
    const caps = await this.capabilities();
    if (!caps.actions.includes(action)) throw new Error('Unsupported Hermes action');
    if (
      typeof payload.operationId !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        payload.operationId
      )
    )
      throw new Error('operationId must be a UUID');
    if (action === 'start' || action === 'continue') {
      if (typeof payload.text !== 'string' || !payload.text.trim()) throw new Error('Text required');
      if (action === 'start' && this.runId) throw new Error('Run already bound');
      if (action === 'continue') {
        if (!this.runId || payload.id !== this.runId) throw new Error('Run identity mismatch');
        const s = await this.readStatus();
        if (!terminal.has(s.status)) throw new Error('Run has not finished');
      }
      const result = await this.json('/v1/runs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': payload.operationId },
        body: JSON.stringify({ input: payload.text, session_id: this.config.sessionKey }),
      });
      if (typeof result.run_id !== 'string' || !result.run_id) throw new Error('Missing run ID');
      if (this.stream) this.stream.controller.abort();
      this.stream = null;
      this.runId = result.run_id;
      this.lastSeq = null;
      this.terminalStreamDone = false;
      this.status = null;
      this.controls = [];
      return { id: this.runId, status: String(result.status || 'started'), events: [] };
    }
    if (!this.runId || payload.id !== this.runId) throw new Error('Run identity mismatch');
    const current = await this.readStatus();
    let path = action,
      body = {};
    if (action === 'steer') {
      if (current.status !== 'running' || typeof payload.text !== 'string' || !payload.text.trim())
        throw new Error('Cannot steer this run');
      body = { input: payload.text };
    }
    if (action === 'approve' || action === 'deny' || action === 'clarify') {
      const control = this.controls.find((c) => eq(c, payload.control));
      if (
        !control ||
        typeof control.prompt_id !== 'string' ||
        !Number.isSafeInteger(control.execution_generation) ||
        (payload.requestId != null && payload.requestId !== control.prompt_id) ||
        (payload.revision != null && payload.revision !== control.execution_generation)
      )
        throw new Error('Stale or foreign control');
      if ((action === 'clarify') !== (control.kind === 'clarification' || control.kind === 'clarify'))
        throw new Error('Control kind mismatch');
      if (action !== 'clarify' && control.kind !== 'approval') throw new Error('Control kind mismatch');
      body = { request_id: control.prompt_id, execution_generation: control.execution_generation };
      if (action === 'clarify') {
        if (typeof payload.text !== 'string' || !payload.text.trim()) throw new Error('Answer required');
        body.answer = payload.text;
      } else {
        path = 'approval';
        const choice = action === 'deny' ? 'deny' : payload.decision || 'once';
        if (action === 'approve' && !['once', 'session', 'always'].includes(choice))
          throw new Error('Invalid choice');
        if (Array.isArray(control.choices) && !control.choices.includes(choice))
          throw new Error('Choice unavailable');
        body.choice = choice;
      }
    }
    const result = await this.json('/v1/runs/' + encodeURIComponent(this.runId) + '/' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (result.run_id != null && result.run_id !== this.runId)
      throw new Error('Hermes response identity mismatch');
    return {
      id: this.runId,
      status: String(result.status || (result.accepted ? 'accepted' : 'submitted')),
      events: [],
    };
  }
  close() {
    this.closed = true;
    if (this.stream) this.stream.controller.abort();
  }
}
module.exports = { Adapter };
