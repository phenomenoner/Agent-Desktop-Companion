const { test } = require('node:test'),
  assert = require('node:assert/strict');
const { build } = require('../host/desk.cjs');
const { Adapter } = require('../host/ahc.cjs');
const { randomUUID } = require('node:crypto');
const store = () => ({
  value: {},
  get() {
    return structuredClone(this.value);
  },
  set(d) {
    this.value = structuredClone(d);
  },
});
const entry = (f, t) => ({
  mode: 'remote',
  origin: f.url,
  task: t,
  generation: 1,
  goal: 'test',
  readToken: 'read-fixture',
  operatorToken: 'operator-test',
  write: true,
  profile: 'default',
  path: '/mcp',
});
const cmd = (s, action, text = '', control) => ({
  action,
  binding: s.binding,
  id: s.view().id,
  text,
  key: control?.key,
});
test('recent pending, cursor gap, truncation, recovery and unresolved effects', async () => {
  const a = new Adapter(null, { task: 't', generation: 1 });
  a.tools = new Set();
  let step = 0;
  const tuple = { task_id: 't', generation: 1 };
  a.cursor = 8;
  a.call = async (name, args) => {
    if (name === 'get_task') return { ...tuple, recent_operations: [{ operation_id: 'op' }] };
    if (name === 'get_session_events') {
      if (args.after === 8) throw Error('Obtain a fresh task snapshot.');
      return { ...tuple, events: [], high_watermark: 0, next_cursor: 0 };
    }
    return {
      operation_id: 'op',
      status: step ? 'terminal' : 'pending',
      accepted: !!step,
      output_truncated: true,
      output_text: 'bounded',
    };
  };
  await assert.rejects(a.snapshot(), /fresh/);
  assert.equal(a.cursor, 0);
  a.tools = new Set();
  assert.equal((await a.snapshot()).events[0].kind, 'pending');
  step++;
  const e = (await a.snapshot()).events[0];
  assert.equal(e.kind, 'done');
  assert.match(e.text, /完整/);
  assert.equal(
    a.normalize({
      sequence: 9,
      operation_id: 'op',
      kind: 'turn.terminal',
      data: { accepted: false, unresolved_effects: true },
    }).kind,
    'unknown'
  );
});
test('operator and task separation through full client; stale, expired and legitimate controls', async (t) => {
  const fake = await require('./ahc-fake.cjs').createFake();
  t.after(() => fake.close());
  const s = build('ahc', entry(fake, 'task-1'), store());
  const data = {
    prompt_id: 'c'.repeat(64),
    summary: 'One test only',
    expires_at: Date.now() / 1000 + 40,
  };
  fake.add('op-1', 'approval.pending', data);
  await s.refresh();
  const original = s.view().controls[0];
  assert(original);
  fake.add('op-1', 'approval.answered', data);
  assert.equal(await s.act(cmd(s, 'approve', '', original)), false);
  assert.equal(s.view().controls.length, 0);
  fake.add('op-1', 'approval.pending', { ...data, prompt_id: 'e'.repeat(64) });
  await s.refresh();
  const allowed = cmd(s, 'deny', '', s.view().controls[0]);
  assert.equal(await s.act(allowed), true);
  assert.equal(await s.act(allowed), false);
  const decisions = fake.calls.filter((c) => c.url === '/session/decision');
  assert.equal(decisions.length, 1);
  assert.equal(decisions[0].headers.authorization, 'Bearer operator-test');
  assert(
    fake.calls
      .filter((c) => c.url === '/mcp')
      .every((c) => c.headers.authorization === 'Bearer read-fixture')
  );
  assert(!JSON.stringify(s.view()).includes('operator-test'));
  fake.state.generation = 2;
  await s.refresh();
  assert(!s.online);
  assert(!s.view().capabilities.length);
});
test('Hermes receipt survives restart and stop is not completion', async (t) => {
  const f = await require('./hermes-fake.cjs').createFake();
  const c = entry(f, 'session-1'),
    records = store();
  const s = build('hermes', c, records);
  t.after(async () => {
    s.close();
    await f.close();
  });
  await s.refresh();
  assert(await s.act(cmd(s, 'start', 'one')));
  const r = build('hermes', c, records);
  t.after(() => r.close());
  try {
    await r.refresh();
    assert.equal(r.view().id, 'run-1');
    assert.equal(s.binding, r.binding);
    assert(await r.act(cmd(r, 'steer', 'change')));
    assert(await r.act(cmd(r, 'stop')));
    assert.notEqual(r.view().state, 'done');
    assert.notEqual(r.view().state, 'idle');
    f.state.status = 'cancelled';
    await r.refresh();
    assert.equal(r.view().state, 'idle');
    assert.equal(f.calls.filter((x) => x.method === 'POST' && x.url === '/v1/runs').length, 1);
    assert(!JSON.stringify(records.value).includes('one'));
  } finally {
    r.close();
  }
});
test('no privilege after swapping server protocols, POST runs never invoked', async (t) => {
  const f = await require('./hermes-fake.cjs').createFake();
  t.after(() => f.close());
  const s = build('ahc', entry(f, 'task-1'), store());
  await s.refresh();
  assert(!s.online);
  assert(!(await s.act(cmd(s, 'start', 'no'))));
  assert.equal(f.calls.filter((x) => x.url === '/v1/runs').length, 0);
});
