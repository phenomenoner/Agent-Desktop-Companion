const test = require('node:test'),
  a = require('node:assert/strict');
const { identity, event, snapshot, command } = require('../host/contract.cjs');
const c = {
  origin: 'https://localhost',
  task: '42',
  profile: 'local',
  sessionKey: '42',
  generation: 1,
  goal: 'g',
};
test('identities and authority', () => {
  const id = identity('ahc', c);
  for (const other of [
    identity('hermes', c),
    identity('ahc', { ...c, generation: 2 }),
    identity('ahc', { ...c, profile: 'other' }),
  ])
    a.notEqual(id, other);
  const channel = {
    agentId: 'a',
    platform: 'p',
    accountId: 'b',
    channelId: 'c',
    userId: 'u',
    sessionKey: 's',
  };
  for (const k in channel) {
    a.throws(() => identity('ahc', { ...c, channel: { ...channel, [k]: null } }));
    a.notEqual(
      identity('ahc', { ...c, channel }),
      identity('ahc', { ...c, channel: { ...channel, [k]: 'z' } })
    );
  }
  for (const bad of [{}, { ...c, goal: '' }, { ...c, generation: 0 }])
    a.throws(() => identity('ahc', bad));
  const s = { task: '42', generation: 1, capabilities: ['continue', 'other'], events: [] };
  a.deepEqual(snapshot(s, 'ahc', c).capabilities, ['continue']);
  for (const bad of [{ task: '43' }, { generation: 2 }, { events: [{ kind: 'injected' }] }])
    a.throws(() => snapshot({ ...s, ...bad }, 'ahc', c));
  const send = { action: 'continue', binding: id, text: '你好' };
  command(send, id, ['continue']);
  for (const bad of [{ binding: 'wrong' }, { action: 'approve' }, { text: '' }])
    a.throws(() => command({ ...send, ...bad }, id, ['continue']));
  a.throws(() => command(send, id, []));
  a.throws(() => event({ id: '1', key: 'a', kind: 'other', text: '' }));
});
