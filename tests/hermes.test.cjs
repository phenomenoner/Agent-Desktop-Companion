'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Adapter } = require('../host/hermes.cjs');
const { createFake } = require('./hermes-fake.cjs');
const op = '123e4567-e89b-42d3-a456-426614174000';
const pause = () => new Promise((r) => setTimeout(r, 30));
async function setup(t, runId = 'run-1') {
  const fake = await createFake();
  const a = new Adapter((path, opts) => fetch(fake.url + path, opts), {
    sessionKey: 'session-1',
    profile: 'research',
    ...(runId ? { runId } : {}),
  });
  t.after(async () => {
    a.close();
    await fake.close();
  });
  return { a, fake };
}
test('start uses exact profile/session and idempotency, no automatic writes', async (t) => {
  const { a, fake } = await setup(t, null);
  const snap = await a.snapshot();
  assert.ok(snap.capabilities.includes('start'));
  assert.equal(fake.calls.filter((x) => x.method === 'POST').length, 0);
  const r = await a.act('start', { text: 'hello', operationId: op });
  assert.equal(r.id, 'run-1');
  const call = fake.calls.find((x) => x.method === 'POST');
  assert.equal(call.url, '/p/research/v1/runs');
  assert.deepEqual(call.body, { input: 'hello', session_id: 'session-1' });
  assert.equal(call.headers['idempotency-key'], op);
});
test('SSE buffers fragmented frames, deduplicates sequence, reconnects, and recovers terminal status', async (t) => {
  const { a, fake } = await setup(t);
  await a.snapshot();
  await pause();
  assert.equal(fake.subscribers, 1);
  fake.emit(
    ': keepalive\r\nid: 2\r\ndata: {"event":"tool.started",\r\ndata: "run_id":"run-1","seq":2,"tool":"terminal","preview":"ok"}\r\n\r\n'
  );
  fake.emit('id: 2\ndata: {"event":"tool.started","run_id":"run-1","seq":2}\n\n');
  fake.emit('id: 3\ndata: {"event":"run.completed","run_id":"other","seq":3}\n\n');
  await pause();
  let s = await a.snapshot();
  assert.equal(s.events.filter((x) => x.kind === 'tool').length, 1);
  assert.equal(
    s.events.some((x) => x.id === 'other'),
    false
  );
  fake.disconnect();
  await pause();
  await a.snapshot();
  await pause();
  assert.equal(fake.calls.filter((x) => x.url.endsWith('/events')).at(-1).headers['last-event-id'], '2');
  fake.state.status = 'completed';
  fake.state.output = 'done';
  s = await a.snapshot();
  assert.ok(s.events.some((x) => x.kind === 'done' && x.text === 'done'));
});
test('exact pending control and generation required; capability gates clarify', async (t) => {
  const { a, fake } = await setup(t);
  fake.state.pending_controls = [
    {
      kind: 'approval',
      prompt_id: 'p1',
      execution_generation: 4,
      choices: ['once', 'deny'],
      description: 'Allow?',
    },
  ];
  const s = await a.snapshot();
  const control = s.events.find((x) => x.control).control;
  await assert.rejects(
    a.act('approve', { id: 'run-1', operationId: op, control: { ...control, execution_generation: 3 } }),
    /Stale/
  );
  await a.act('approve', { id: 'run-1', operationId: op, control });
  let call = fake.calls.filter((x) => x.method === 'POST').at(-1);
  assert.deepEqual(call.body, { request_id: 'p1', execution_generation: 4, choice: 'once' });
  fake.features.run_clarify = false;
  await assert.rejects(
    a.act('clarify', { id: 'run-1', operationId: op, control, text: 'yes' }),
    /Unsupported/
  );
});
test('foreign session and run cannot be acted on', async (t) => {
  const { a, fake } = await setup(t);
  fake.state.session_id = 'other';
  await assert.rejects(a.snapshot(), /identity mismatch/);
  await assert.rejects(a.act('stop', { id: 'run-1', operationId: op }), /identity mismatch/);
  assert.equal(fake.calls.filter((x) => x.method === 'POST').length, 0);
});
test('removed controls produce a resolution and cannot be replayed', async (t) => {
  const { a, fake } = await setup(t);
  fake.state.pending_controls = [{ kind: 'approval', prompt_id: 'p1', execution_generation: 4 }];
  const first = await a.snapshot();
  const control = first.events.find((x) => x.control).control;
  fake.state.pending_controls = [];
  const next = await a.snapshot();
  assert.ok(next.events.some((x) => x.kind === 'resolved' && x.control.prompt_id === 'p1'));
  await assert.rejects(a.act('deny', { id: 'run-1', operationId: op, control }), /Stale/);
  assert.equal(fake.calls.filter((x) => x.method === 'POST').length, 0);
});
