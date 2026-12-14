'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Adapter } = require('../host/ahc.cjs');
const { createFake } = require('./ahc-fake.cjs');
async function setup(t, operator = true) {
  const fake = await createFake();
  t.after(() => fake.close());
  const request = (path, options = {}) => {
    const { operator: op, ...rest } = options;
    return fetch(fake.url + path, {
      ...rest,
      headers: { ...rest.headers, Authorization: `Bearer ${op ? 'operator' : 'model'}` },
    });
  };
  return {
    fake,
    adapter: new Adapter(request, {
      path: '/mcp',
      operator,
      task: 'task-1',
      generation: 1,
      goal: 'goal',
    }),
  };
}
test('discovers real tool names, paginates and returns final output only once', async (t) => {
  const { fake, adapter } = await setup(t);
  for (let i = 0; i < 101; i++) fake.add('op-1', 'assistant.progress', { text: `step ${i}` });
  fake.add('op-1', 'turn.terminal', { accepted: true, text: 'Final answer' });
  const result = await adapter.snapshot();
  assert.equal(result.events.length, 102);
  assert.equal(result.events.at(-1).text, 'Final answer');
  assert.equal(result.events.at(-1).kind, 'done');
  assert.equal((await adapter.snapshot()).events.length, 0);
  assert.deepEqual(
    fake.calls
      .filter((c) => c.body?.params?.name === 'get_session_events')
      .map((c) => c.body.params.arguments.after),
    [0, 100, 102]
  );
});
test('uses exact operator decisions and steering request, enforcing control identity', async (t) => {
  const { fake, adapter } = await setup(t);
  const prompt = 'a'.repeat(64);
  fake.add('op-1', 'approval.pending', {
    prompt_id: prompt,
    state: 'pending',
    summary: 'Allow?',
    expires_at: Date.now() / 1000 + 60,
  });
  const snap = await adapter.snapshot();
  assert.ok(snap.capabilities.includes('approve'));
  const control = snap.events[0].control;
  await assert.rejects(adapter.act('approve', { id: 'op-1', control: { ...control, kind: 'changed' } }));
  await adapter.act('approve', { id: 'op-1', control });
  assert.deepEqual(fake.calls.at(-1).body, {
    operation_id: 'op-1',
    prompt_id: prompt,
    outcome: 'approve-once',
  });
  assert.equal(fake.calls.at(-1).headers.authorization, 'Bearer operator');
  await adapter.act('steer', {
    id: 'op-1',
    text: 'go',
    operationId: '01234567-89ab-cdef-0123-456789abcdef',
  });
  assert.deepEqual(fake.calls.at(-1).body, {
    operation_id: 'op-1',
    request_id: '0123456789abcdef0123456789abcdef',
    text: 'go',
  });
});
test('never offers missing tools or operator actions and detects mismatched binding', async (t) => {
  const { fake, adapter } = await setup(t, false);
  fake.state.tools = fake.state.tools.filter((x) => !['start_task', 'continue_task'].includes(x));
  assert.deepEqual((await adapter.snapshot()).capabilities, []);
  await assert.rejects(adapter.act('stop', { id: 'op-1' }));
  fake.state.generation = 2;
  await assert.rejects(adapter.snapshot(), /binding mismatch/);
});
test('writes use MCP receipts and stop acknowledges request, not completion', async (t) => {
  const { fake, adapter } = await setup(t);
  await adapter.snapshot();
  assert.deepEqual(await adapter.act('continue', { text: 'continue', operationId: 'test-id-123' }), {
    id: 'new-operation',
    status: 'pending',
    events: [],
  });
  assert.deepEqual(fake.calls.at(-1).body.params.arguments, {
    instruction: 'continue',
    request_id: 'test-id-123',
  });
  assert.equal((await adapter.act('stop', { id: 'op-1' })).status, 'accepted');
  assert.deepEqual(fake.calls.at(-1).body, { operation_id: 'op-1' });
});
test('a desktop continuation needs explicit server confirmation, including direct adapter calls', async (t) => {
  const { fake, adapter } = await setup(t);
  for (const grant of [
    undefined,
    { state: 'route_required' },
    { state: 'bound', binding: 'a'.repeat(64) },
  ]) {
    fake.state.continuation = grant;
    assert.ok(!(await adapter.snapshot()).capabilities.includes('continue'));
    await assert.rejects(adapter.act('continue', { text: 'stale' }), /unverified/);
  }
  assert.ok(!fake.calls.some((c) => c.body?.params?.name === 'continue_task'));
});
test('a pinned channel cannot silently fall back to a local or sibling conversation', async (t) => {
  const { fake, adapter } = await setup(t);
  adapter.config.routeDigest = '1'.repeat(64);
  for (const grant of [
    { state: 'local' },
    { state: 'bound', route_digest: '2'.repeat(64), binding: 'b'.repeat(64) },
  ]) {
    fake.state.continuation = grant;
    assert.ok(!(await adapter.snapshot()).capabilities.includes('continue'));
    await assert.rejects(adapter.act('continue', { text: 'stale' }), /unverified/);
  }
  assert.ok(!fake.calls.some((c) => c.body?.params?.name === 'continue_task'));
});
test('configured route survives setup and rejects the wrong chat before reading its timeline', async (t) => {
  const { build } = require('../host/desk.cjs');
  const { fake } = await setup(t);
  const route = 'a'.repeat(64);
  const entry = {
    mode: 'remote',
    origin: fake.url,
    path: '/mcp',
    task: 'task-1',
    generation: '1',
    goal: 'goal',
    profile: 'main',
    routeDigest: route,
    readToken: 'fixture',
    operatorToken: 'operator',
    write: true,
  };
  let value = {};
  const store = {
    get: () => structuredClone(value),
    set: (s) => {
      value = s;
    },
  };
  for (const invalid of [null, [], route + '0', ' ', route.toUpperCase()]) {
    assert.throws(() => build('ahc', { ...entry, routeDigest: invalid }, store), /invalid contract/);
  }
  const s = build('ahc', entry, store);
  fake.state.continuation = { state: 'bound', route_digest: 'b'.repeat(64), binding: 'f'.repeat(64) };
  await s.refresh();
  assert.deepEqual(s.view().capabilities, []);
  assert.match(s.view().issue, /聊天室/);
  assert.ok(!fake.calls.some((c) => c.body?.params?.name === 'get_session_events'));
  fake.state.continuation.route_digest = route;
  await s.refresh();
  assert.equal(s.view().issue, '');
  assert.deepEqual(s.view().capabilities, []);
  await assert.rejects(s.adapter.act('stop', { id: 'op-1' }), /continuation only/);
  await assert.rejects(s.adapter.act('start', { text: 'unrelated' }), /continuation only/);
  fake.state.active = null;
  await s.refresh();
  assert.deepEqual(s.view().capabilities, ['continue']);
  const old = s.view().binding;
  fake.state.continuation.route_digest = 'b'.repeat(64);
  assert.equal(await s.act({ action: 'continue', binding: old, id: '', text: 'wrong chat' }), false);
  assert.equal(s.view().uncertain, false);
  assert.ok(
    !fake.calls.some((c) => c.body?.params?.name === 'continue_task' || c.url.startsWith('/session/'))
  );
  s.save({ pending: { action: 'continue', operationId: 'unknown' } });
  const next = build('ahc', { ...entry, routeDigest: 'b'.repeat(64) }, store);
  await next.refresh();
  assert.equal(next.view().uncertain, true);
  assert.deepEqual(next.view().capabilities, []);
});
test('a reset between composing and submitting fences the draft before any write', async (t) => {
  const { Session } = require('../host/session.cjs');
  const { fake, adapter } = await setup(t);
  fake.state.active = null;
  fake.add('op-1', 'turn.terminal', { accepted: true, text: 'done' });
  const route = '9'.repeat(64);
  fake.state.continuation = { state: 'bound', route_digest: route, binding: 'a'.repeat(64) };
  const s = new Session(
    'ahc',
    { ...adapter.config, origin: fake.url, profile: 'main', allow: ['continue'] },
    adapter
  );
  await s.refresh();
  const draft = { action: 'continue', binding: s.binding, id: s.view().id, text: 'previous' };
  assert.deepEqual(s.view().capabilities, ['continue']);
  fake.state.continuation.binding = 'b'.repeat(64);
  assert.equal(await s.act(draft), false);
  assert.notEqual(draft.binding, s.binding);
  assert.ok(!fake.calls.some((c) => c.body?.params?.name === 'continue_task'));
  assert.equal(await s.act({ ...draft, binding: s.binding, text: 'new context' }), true);
  const calls = fake.calls.filter((c) => c.body?.params?.name === 'continue_task');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.params.arguments.conversation_binding, 'b'.repeat(64));
  assert.equal(calls[0].body.params.arguments.instruction, 'new context');
});
