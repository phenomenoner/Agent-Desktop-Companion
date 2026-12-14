'use strict';
const { createHash, randomUUID } = require('node:crypto');
const { identity, snapshot, command, terminal, name, event, requireValid } = require('./contract.cjs');
const isControl = (e) => ['approval', 'question'].includes(e.kind);
const k = (e) => JSON.stringify([e.id, e.key]);
const prompt = (c) => c?.data?.prompt_id || c?.prompt_id || c?.request_id || c?.prompt;
class Session {
  constructor(
    agent,
    config,
    adapter,
    { save = () => {}, record = {}, now = Date.now, notify = () => {} } = {}
  ) {
    this.agent = agent;
    this.config = { ...config };
    this.adapter = adapter;
    this.binding = identity(agent, config);
    this.save = save;
    this.now = now;
    this.notify = notify;
    this.record = { ...record };
    this.seen = new Set();
    this.status = new Map();
    this.decisions = new Map();
    this.lines = [];
    this.ready = false;
    this.busy = false;
    this.online = false;
    this.last = 0;
    this.failures = 0;
    this.retryAt = 0;
    this.caps = [];
    this.reason = '連線中';
  }
  line(e) {
    this.lines.push(e);
    if (this.lines.length > 120) this.lines.shift();
  }
  merge(events) {
    for (const raw of events) {
      const e = event(raw),
        u = k(e);
      if (this.seen.has(u)) continue;
      this.seen.add(u);
      if (this.seen.size > 12000) this.seen.delete(this.seen.values().next().value);
      const prev = this.status.get(e.id);
      if (prev && terminal.has(prev.kind) && !terminal.has(e.kind)) continue;
      if (terminal.has(e.kind) || e.kind === 'resolved') {
        for (const [key, d] of this.decisions) {
          if (
            d.id === e.id &&
            (terminal.has(e.kind) ||
              (prompt(e.control) != null && prompt(e.control) === prompt(d.control)))
          )
            this.decisions.delete(key);
        }
      }
      if (isControl(e) && e.control) this.decisions.set(u, e);
      if (this.status.size >= 400 && !prev) {
        const old = [...this.status].find(([, s]) => terminal.has(s.kind));
        if (old) this.status.delete(old[0]);
      }
      this.status.delete(e.id);
      this.status.set(e.id, e);
      this.line({ id: e.id, key: e.key, kind: e.kind, text: e.text });
      if (this.ready && (!prev || !terminal.has(prev.kind)) && (terminal.has(e.kind) || isControl(e)))
        this.notify(this.agent, e.kind);
    }
  }
  async read() {
    const s = snapshot(await this.adapter.snapshot(), this.agent, this.config);
    if (this.record.pending && this.adapter.reconcile) {
      const recovered = this.adapter.reconcile(this.record.pending);
      requireValid(recovered && s.events.some((e) => e.id === recovered.id));
      this.save(recovered);
      this.record = recovered;
    }
    if (this.agent === 'ahc') {
      const base = identity(this.agent, this.config);
      // Drafts, voice capture, and the post-refresh action check use this binding.
      this.binding = s.conversationKey
        ? createHash('sha256')
            .update(base + '.' + s.conversationKey)
            .digest('hex')
        : base;
      this.boundConversation = !!s.conversationKey;
    }
    this.merge(s.events);
    this.caps = s.capabilities.filter((a) => this.config.allow?.includes(a));
    this.ready = this.online = true;
    this.last = this.now();
    this.reason = '';
    this.failures = 0;
    this.retryAt = 0;
    if (s.routeMismatch) this.reason = 'AHC 聊天室與設定不符或尚未綁定，已暫停更新與操作。';
    else if (s.continuationUnavailable && this.config.allow?.includes('continue'))
      this.reason = 'AHC 尚未確認續接對話，請回原通道處理。';
  }
  lost(err) {
    this.online = false;
    this.caps = [];
    this.failures++;
    this.reason =
      err.message === 'ACCESS'
        ? '授權失效，請檢查連線設定'
        : err.message === 'invalid contract'
          ? '工作身分或資料格式不符'
          : '暫時無法連線';
    this.retryAt =
      this.failures > 5
        ? Infinity
        : this.now() + 2 ** (this.failures - 1) * (1000 + Math.floor(Math.random() * 150));
  }
  async refresh(force = false) {
    if (this.busy || (!force && this.now() < this.retryAt)) return;
    this.busy = true;
    try {
      await this.read();
    } catch (e) {
      this.lost(e);
    } finally {
      this.busy = false;
    }
  }
  view() {
    const current = [...this.status.values()],
      running = current.filter((e) => !terminal.has(e.kind));
    const focus = running.at(-1) || current.at(-1);
    const controls = [...this.decisions.values()].map(({ id, key, kind, text }) => ({
      id,
      key,
      kind,
      text,
    }));
    const uncertain = !!this.record.pending;
    const state = !this.online
      ? 'offline'
      : uncertain || controls.length
        ? 'waiting'
        : !focus
          ? 'idle'
          : {
              done: 'done',
              failed: 'failed',
              stopped: 'idle',
              working: 'working',
              tool: 'working',
              pending: 'thinking',
              question: 'waiting',
              approval: 'waiting',
              unknown: 'waiting',
              resolved: 'working',
            }[focus.kind];
    const id = this.adapter?.active || focus?.id || this.record.id || '';
    const capabilities = uncertain
      ? []
      : this.caps.filter((a) => {
          if (a === 'start') return !current.length && !id;
          if (a === 'continue')
            return (!!id || this.boundConversation === true) && !running.length && !this.adapter.active;
          if (a === 'steer' || a === 'stop') return !!running.length;
          return true;
        });
    return {
      agent: this.agent,
      binding: this.binding,
      label: this.config.label || '工作階段',
      state,
      id,
      revision: this.adapter?.revision,
      active: running.length,
      controls,
      capabilities,
      lines: this.lines.slice(),
      online: this.online,
      last: this.last,
      issue: uncertain ? '送出結果待確認，已暫停寫入。請向原服務核對。' : this.reason,
      paused: this.retryAt === Infinity,
      uncertain,
      readOnly: !this.config.allow?.length,
    };
  }
  async act(v) {
    if (this.busy || !this.online || this.record.pending) return false;
    this.busy = true;
    try {
      command(v, this.binding, this.view().capabilities);
      await this.read();
      const view = this.view();
      command(v, this.binding, view.capabilities);
      const needsControl = ['approve', 'deny', 'clarify'].includes(v.action);
      const d = needsControl ? this.decisions.get(k(v)) : null;
      if (needsControl) requireValid(d && d.kind === (v.action === 'clarify' ? 'question' : 'approval'));
      else requireValid((v.id || '') === view.id);
      if (v.action === 'stop') requireValid(v.revision === view.revision);
      if (this.agent === 'ahc' && ['start', 'continue'].includes(v.action))
        requireValid(v.text.length <= 4096);
      const operationId = randomUUID();
      const pending = { operationId, id: v.id, action: v.action, key: d?.key };
      this.record.pending = pending;
      this.save({ ...this.record });
      const result = await this.adapter.act(v.action, {
        text: v.text,
        id: v.id,
        operationId,
        control: d?.control,
        revision: v.revision,
      });
      requireValid(result && name(result.id) && Array.isArray(result.events));
      if (!['start', 'continue'].includes(v.action)) requireValid(v.id === result.id);
      if (v.text) this.line({ id: result.id, key: operationId, kind: 'user', text: v.text });
      if (['start', 'continue'].includes(v.action))
        this.merge([
          {
            id: result.id,
            key: 'local:' + operationId,
            kind: 'pending',
            text: '要求已送出，等待服務回報。',
          },
        ]);
      if (d) this.decisions.delete(k(d));
      this.merge(result.events);
      const settled = { id: result.id };
      this.save(settled);
      this.record = settled;
      try {
        await this.read();
      } catch (e) {
        this.lost(e);
      }
      return true;
    } catch (err) {
      if (this.record.pending && ['ACCESS', 'CONFLICT'].includes(err.message)) {
        const next = { id: this.record.id };
        this.save(next);
        this.record = next;
      }
      if (!['invalid contract', 'CONFLICT'].includes(err.message)) this.lost(err);
      return false;
    } finally {
      this.busy = false;
    }
  }
  close() {
    this.adapter.close?.();
  }
}
module.exports = { Session };
