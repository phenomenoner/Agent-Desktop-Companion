'use strict';
const { test } = require('node:test'),
  a = require('node:assert/strict');
const { Demo } = require('../host/demo.cjs'),
  { Session } = require('../host/session.cjs');
const { actions, identity } = require('../host/contract.cjs'),
  { transport } = require('../host/transport.cjs');
const config = {
  origin: 'https://localhost',
  task: 'demo',
  sessionKey: 'demo',
  profile: 'default',
  generation: 1,
  goal: 'g',
  allow: actions,
};
const msg = (s, action, text = 'test') => ({ binding: s.binding, action, text, id: s.view().id });
test('deterministic 200 interleaved duplicate, delayed and late events', async () => {
  function replay() {
    const ss = ['ahc', 'hermes'].map((agent) => new Session(agent, config, null));
    let seed = 501;
    const random = () => (seed = (seed * 16807) % 2147483647);
    for (let i = 0; i < 200; i++) {
      const s = ss[random() % 2],
        e = { id: '42', key: 'k' + i, kind: i > 195 ? 'done' : 'tool', text: s.agent };
      s.merge([e, e]);
    }
    for (const s of ss) {
      s.merge([
        { id: '42', kind: 'done', key: 'final', text: s.agent },
        { id: '42', kind: 'tool', key: 'late', text: 'late' },
      ]);
      a.equal(s.view().state, 'offline');
      a.equal(s.status.get('42').kind, 'done');
      a.ok(s.lines.every((l) => l.text === s.agent));
      a.equal(new Set(s.lines.map((l) => l.key)).size, s.lines.length);
    }
    return ss.map((s) => s.lines);
  }
  a.deepEqual(replay(), replay());
});
test('constrain credentials, routes and redirect policy', async () => {
  const keys = { read: 'SECRET-a', operator: 'SECRET-b' },
    seen = [];
  const run = transport('ahc', config, keys, async (u, o) => {
    seen.push([u.origin, o.headers.get('authorization'), o.redirect]);
    return new Response('{}');
  });
  for (const path of ['//wrong.example/mcp', '/session/stop', '/mcp?q=1', '/mcp/../mcp'])
    await a.rejects(run(path, { method: 'POST' }));
  a.equal(seen.length, 0);
  await run('/mcp', { method: 'POST' });
  await run('/session/stop', { method: 'POST', operator: true });
  a.deepEqual(seen, [
    ['https://localhost', 'Bearer SECRET-a', 'error'],
    ['https://localhost', 'Bearer SECRET-b', 'error'],
  ]);
  a.throws(() => transport('ahc', { ...config, origin: 'http://wrong.example' }, keys));
  const expired = new Session('ahc', config, {
    snapshot: async () => {
      throw Error('ACCESS');
    },
  });
  await expired.refresh();
  a.equal(expired.online, false);
  a.ok(!JSON.stringify(expired.view()).includes('SECRET'));
  const ro = new Session('ahc', { ...config, allow: [] }, new Demo('ahc'));
  await ro.refresh();
  a.equal(await ro.act(msg(ro, 'start')), false);
});
test('two agents, stale pending decision and one-shot approval', async () => {
  let now = 100,
    clock = () => now;
  const [x, y] = ['ahc', 'hermes'].map(
    (agent) => new Session(agent, config, new Demo(agent, config, clock), { now: clock })
  );
  await Promise.all([x.refresh(), y.refresh()]);
  a.equal(await x.act(msg(y, 'start')), false);
  a.deepEqual(await Promise.all([x.act(msg(x, 'start', '甲')), y.act(msg(y, 'start', '乙'))]), [
    true,
    true,
  ]);
  for (let i = 0; i < 2; i++) {
    now += 2000;
    await x.refresh();
    await y.refresh();
  }
  const old = { ...msg(x, 'approve', ''), key: x.view().controls[0].key };
  const reply = { ...msg(y, 'clarify', '內容'), key: y.view().controls[0].key };
  a.equal(await x.act(reply), false);
  a.equal(await y.act(reply), true);
  const other = new Session('ahc', config, x.adapter);
  await other.refresh();
  a.equal(await other.act(old), true);
  a.equal(await x.act(old), false);
  a.equal(x.view().controls.length, 0);
  a.equal(x.adapter.log.filter((e) => e.kind === 'resolved').length, 1);
  now += 2000;
  await x.refresh();
  await y.refresh();
  a.equal(x.view().state, 'done');
  a.equal(y.view().state, 'done');
  a.ok(!JSON.stringify(y.view()).includes('甲'));
});
test('uncertain submission persists without replay and unrelated agent continues', async () => {
  const d = new Demo('ahc');
  let record = {},
    calls = 0;
  d.act = async () => {
    calls++;
    throw Error('lost after accept');
  };
  const x = new Session('ahc', config, d, { save: (r) => (record = r) });
  await x.refresh();
  a.equal(await x.act(msg(x, 'start')), false);
  a.ok(record.pending);
  const restart = new Session('ahc', config, d, { record });
  await restart.refresh();
  a.equal(await restart.act(msg(restart, 'start')), false);
  a.equal(calls, 1);
  d.offline = true;
  for (let i = 0; i < 6; i++) await restart.refresh(true);
  a.equal(restart.view().paused, true);
  const y = new Session('hermes', config, new Demo('hermes'));
  await y.refresh();
  a.equal(await y.act(msg(y, 'start')), true);
  a.equal(calls, 1);
  d.offline = false;
  await restart.refresh(true);
  a.equal(restart.online, true);
  a.equal(restart.view().uncertain, true);
});
test('persisted intent before transport and no duplicate terminal notifications', async () => {
  const d = new Demo('ahc');
  let n = 0;
  const x = new Session('ahc', config, d, {
    save() {
      throw Error('disk');
    },
    notify() {
      n++;
    },
  });
  await x.refresh();
  a.equal(await x.act(msg(x, 'start')), false);
  a.equal(d.log.length, 0);
  const e = { kind: 'done', text: 'ok', id: '42', key: '42' };
  x.merge([e, e, { ...e, key: '43' }]);
  a.equal(n, 1);
});
