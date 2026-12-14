'use strict';
const { randomUUID } = require('node:crypto');

class Adapter {
  constructor(request, config) {
    this.request = request;
    this.config = config;
    this.cursor = 0;
    this.rpcId = 0;
    this.pending = new Map();
    this.tools = null;
    this.active = null;
    this.canSteer = false;
  }
  async rpc(method, params) {
    const id = ++this.rpcId;
    const response = await this.request(this.config.path || '/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'MCP-Protocol-Version': '2025-03-26',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
    });
    if (!response.ok) throw new Error(`AHC MCP HTTP ${response.status}`);
    const value = await response.json();
    if (value.jsonrpc !== '2.0' || value.id !== id || value.error || !value.result)
      throw new Error(value.error?.message || 'Invalid AHC MCP response');
    if (value.result.isError)
      throw new Error(value.result.content?.find((x) => x.type === 'text')?.text || 'AHC tool failed');
    return value.result;
  }
  async call(name, args = {}) {
    const result = await this.rpc('tools/call', { name, arguments: args });
    if (
      !result.structuredContent ||
      typeof result.structuredContent !== 'object' ||
      Array.isArray(result.structuredContent)
    )
      throw new Error('AHC tool returned no structured content');
    return result.structuredContent;
  }
  async discover() {
    if (this.tools) return;
    const names = new Set();
    let cursor;
    const seen = new Set();
    do {
      const page = await this.rpc('tools/list', cursor ? { cursor } : {});
      if (!Array.isArray(page.tools)) throw new Error('Invalid AHC tool list');
      for (const tool of page.tools) if (typeof tool.name === 'string') names.add(tool.name);
      cursor = page.nextCursor;
      if (cursor && (typeof cursor !== 'string' || seen.has(cursor) || seen.size >= 64))
        throw new Error('Invalid AHC tool cursor');
      if (cursor) seen.add(cursor);
    } while (cursor);
    for (const name of ['get_task', 'get_session_events', 'get_turn'])
      if (!names.has(name)) throw new Error(`AHC missing ${name}`);
    this.tools = names;
  }
  verifyBinding(value) {
    if (value.task_id !== this.config.task || value.generation !== this.config.generation)
      throw new Error('AHC task binding mismatch');
  }
  normalize(event) {
    if (
      !Number.isSafeInteger(event.sequence) ||
      event.sequence < 1 ||
      typeof event.operation_id !== 'string' ||
      typeof event.kind !== 'string' ||
      !event.data ||
      typeof event.data !== 'object'
    )
      throw new Error('Invalid AHC event');
    const data = event.data,
      k = event.kind;
    let kind = 'unknown';
    if (k === 'approval.pending') kind = 'approval';
    else if (['approval.answered', 'approval.invalidated', 'approval.consumed'].includes(k))
      kind = 'resolved';
    else if (k.startsWith('tool.')) kind = 'tool';
    else if (k === 'turn.terminal')
      kind = data.accepted === true ? 'done' : data.unresolved_effects ? 'unknown' : 'failed';
    else if (k === 'turn.interrupted' || k === 'goal.stopped') kind = 'stopped';
    else if (['turn.admitted', 'continuation.admitted', 'goal.pending'].includes(k)) kind = 'pending';
    else if (['assistant.commentary', 'assistant.progress', 'goal.running', 'turn.running'].includes(k))
      kind = 'working';
    const text =
      [
        data.text,
        data.summary,
        [data.tool, data.outcome || data.status || data.disposition || data.reason, data.platform]
          .filter((x) => typeof x === 'string' && x)
          .join(' · '),
        k,
      ].find((x) => typeof x === 'string' && x) || k;
    const result = { id: event.operation_id, key: `ahc:${event.sequence}`, kind, text };
    if (['approval', 'resolved'].includes(kind) && /^[a-f0-9]{64}$/.test(data.prompt_id || ''))
      result.control = structuredClone(event);
    return result;
  }
  async snapshot() {
    this.continuation = null;
    await this.discover();
    const task = await this.call('get_task');
    this.verifyBinding(task);
    const grant = task.continuation;
    const digest = (value) => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
    const pin = this.config.routeDigest;
    const constrained = pin !== undefined || !!this.config.channel;
    const bound =
      grant?.state === 'bound' &&
      digest(grant.route_digest) &&
      digest(grant.binding) &&
      (!constrained || pin === grant.route_digest);
    if (constrained && !bound) {
      this.active = null;
      this.pending.clear();
      this.canSteer = false;
      return {
        task: task.task_id,
        generation: task.generation,
        capabilities: [],
        events: [],
        continuationUnavailable: true,
        routeMismatch: true,
      };
    }
    const events = [];
    let cursor = this.cursor;
    let active = this.active;
    let canSteer = this.canSteer;
    const pending = new Map(this.pending);
    let revision,
      exhausted = true;
    for (let i = 0; i < 32; i++) {
      let page;
      try {
        page = await this.call('get_session_events', { after: cursor, limit: 100 });
      } catch (error) {
        if (cursor && /fresh task snapshot/i.test(error.message)) {
          this.cursor = 0;
          this.pending.clear();
          this.tools = null;
        }
        throw error;
      }
      this.verifyBinding(page);
      revision = page.goal?.revision;
      if (
        !Array.isArray(page.events) ||
        !Number.isSafeInteger(page.next_cursor) ||
        !Number.isSafeInteger(page.high_watermark) ||
        page.next_cursor < cursor ||
        page.next_cursor > page.high_watermark
      )
        throw new Error('Invalid AHC event cursor');
      let last = cursor;
      for (const event of page.events) {
        if (event.sequence <= last || event.sequence > page.next_cursor)
          throw new Error('Invalid AHC event ordering');
        last = event.sequence;
        const normalized = this.normalize(event);
        events.push(normalized);
        const prompt = event.data.prompt_id;
        if (normalized.kind === 'approval' && normalized.control)
          pending.set(prompt, normalized.control);
        if (normalized.kind === 'resolved') pending.delete(prompt);
        if (event.kind === 'turn.terminal' || event.kind === 'turn.stop_requested')
          for (const [key, control] of pending)
            if (control.operation_id === event.operation_id) pending.delete(key);
      }
      if (
        (page.events.length && last !== page.next_cursor) ||
        (!page.events.length && page.next_cursor !== cursor)
      )
        throw new Error('Invalid AHC page');
      active = typeof page.active_operation_id === 'string' ? page.active_operation_id : null;
      canSteer = page.can_steer === true;
      if (page.next_cursor === cursor && cursor < page.high_watermark)
        throw new Error('AHC cursor stalled');
      cursor = page.next_cursor;
      if (cursor >= page.high_watermark) {
        exhausted = false;
        break;
      }
    }
    // A submitted operation can precede the first event. Recover it without invoking an agent.
    const recent = task.recent_operations?.[0];
    if (!exhausted && recent?.operation_id && this.lastTurn !== recent.operation_id) {
      const id = recent.operation_id;
      const row = await this.call('get_turn', { operation_id: id });
      if (row.operation_id !== id) throw Error('AHC turn mismatch');
      const done = row.accepted === true,
        truncated = row.output_truncated === true;
      const kind = done
        ? 'done'
        : row.unresolved_effects
          ? 'unknown'
          : row.status === 'pending'
            ? 'pending'
            : 'working';
      if (!events.some((e) => e.id === id) && this.previous !== id + ':' + kind) {
        events.push({
          id,
          key: 'turn:' + id + ':' + kind,
          kind,
          text: done
            ? String(row.output_text || '') + (truncated ? '…（原文較長，請至工作檢視完整結果）' : '')
            : kind === 'pending'
              ? '等待受理'
              : '正在同步回合狀態',
        });
      }
      this.previous = id + ':' + kind;
      if (done || events.some((e) => e.id === id && ['failed', 'stopped', 'done'].includes(e.kind)))
        this.lastTurn = id;
    }
    this.cursor = cursor;
    this.pending = pending;
    this.active = active;
    this.canSteer = canSteer;
    this.revision = revision;
    if (exhausted) return { task: task.task_id, generation: task.generation, capabilities: [], events };
    const capabilities = [];
    if (!constrained && this.tools.has('start_task')) capabilities.push('start');
    const local =
      grant?.state === 'local' &&
      !this.config.channel &&
      pin === undefined &&
      grant.binding === undefined &&
      grant.route_digest === undefined;
    const offered = this.tools.has('continue_task');
    if (offered && (local || bound)) {
      this.continuation = bound ? { binding: grant.binding, route: grant.route_digest } : {};
      capabilities.push('continue');
    }
    if (!constrained && this.config.operator && active) {
      capabilities.push('stop');
      if (canSteer) capabilities.push('steer');
    }
    if (
      !constrained &&
      this.config.operator &&
      [...pending.values()].some(
        (e) => e.operation_id === active && (!e.data.expires_at || e.data.expires_at * 1000 > Date.now())
      )
    )
      capabilities.push('approve', 'deny');
    return {
      task: task.task_id,
      generation: task.generation,
      capabilities,
      events,
      conversationKey: bound ? grant.route_digest + '.' + grant.binding : null,
      continuationUnavailable: offered && !this.continuation,
    };
  }
  async act(action, payload = {}) {
    if ((this.config.routeDigest !== undefined || this.config.channel) && action !== 'continue')
      throw new Error('AHC route authorizes continuation only');
    await this.discover();
    let result,
      id = payload.id;
    if (action === 'start' || action === 'continue') {
      const name = action === 'start' ? 'start_task' : 'continue_task';
      if (!this.tools.has(name)) throw new Error('AHC action unavailable');
      const args = { instruction: payload.text };
      if (action === 'continue') {
        if (!this.continuation) throw new Error('AHC conversation is unverified');
        args.request_id = payload.requestId || payload.operationId || randomUUID();
        if (this.continuation.binding) args.conversation_binding = this.continuation.binding;
      }
      result = await this.call(name, args);
      id = result.operation_id;
      if (typeof id !== 'string' || !id) throw new Error('Invalid AHC operation receipt');
      if (result.task_id && result.task_id !== this.config.task)
        throw new Error('AHC task binding mismatch');
      return { id, status: 'pending', events: [] };
    }
    if (!this.config.operator || !id || id !== this.active)
      throw new Error('AHC operator action unavailable');
    let path, body;
    if (action === 'stop') {
      path = '/session/stop';
      body = { operation_id: id };
      if (payload.revision !== undefined) {
        if (!Number.isSafeInteger(payload.revision) || payload.revision < 1)
          throw new Error('Invalid AHC goal revision');
        body.goal_revision = payload.revision;
      }
    } else if (action === 'steer' && this.canSteer) {
      path = '/session/steer';
      body = {
        operation_id: id,
        request_id: (payload.requestId || payload.operationId || randomUUID()).replaceAll('-', ''),
        text: payload.text,
      };
    } else if (action === 'approve' || action === 'deny') {
      const control = payload.control,
        prompt = control?.data?.prompt_id;
      const original = this.pending.get(prompt);
      if (
        !original ||
        JSON.stringify(original) !== JSON.stringify(control) ||
        control.operation_id !== id ||
        (control.data.expires_at && control.data.expires_at * 1000 <= Date.now())
      )
        throw new Error('AHC approval is unavailable');
      path = '/session/decision';
      body = {
        operation_id: id,
        prompt_id: prompt,
        outcome: action === 'approve' ? 'approve-once' : 'deny',
      };
    } else throw new Error('AHC action unavailable');
    const response = await this.request(path, {
      operator: true,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`AHC operator HTTP ${response.status}`);
    result = await response.json();
    if (!result || typeof result.state !== 'string') throw new Error('Invalid AHC operator receipt');
    if (action === 'approve' || action === 'deny') this.pending.delete(body.prompt_id);
    return { id, status: result.state, events: [] };
  }
}
module.exports = { Adapter };
