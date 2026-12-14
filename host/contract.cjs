'use strict';
const { createHash } = require('node:crypto');
const actions = ['start', 'continue', 'steer', 'stop', 'approve', 'deny', 'clarify'];
const kinds = [
  'pending',
  'working',
  'tool',
  'question',
  'approval',
  'done',
  'failed',
  'stopped',
  'unknown',
  'resolved',
];
const terminal = new Set(['done', 'failed', 'stopped']);
function requireValid(ok) {
  if (!ok) throw new Error('invalid contract');
}
const name = (x) =>
  typeof x === 'string' && x.trim() !== '' && x.length <= 512 && !/[\x00-\x1f\x7f]/.test(x);
function identity(agent, c) {
  requireValid(['ahc', 'hermes'].includes(agent));
  const tuple = [agent, c.origin, c.profile, agent === 'ahc' ? c.task : c.sessionKey, c.generation];
  requireValid(tuple.slice(0, 4).every(name) && Number.isSafeInteger(c.generation) && c.generation > 0);
  if (agent === 'ahc') {
    requireValid(name(c.goal));
    tuple.push(c.goal, c.path || '/mcp');
  } else tuple.push(c.runId || '');
  if (c.channel) {
    const route = ['agentId', 'platform', 'accountId', 'channelId', 'userId', 'sessionKey'].map(
      (k) => c.channel[k]
    );
    requireValid(route.every(name));
    tuple.push(...route);
  }
  return createHash('sha256').update(JSON.stringify(tuple)).digest('hex');
}
function event(e) {
  requireValid(e && name(e.id) && name(e.key) && kinds.includes(e.kind) && typeof e.text === 'string');
  return { ...e, text: e.text.slice(0, 8200) };
}
function snapshot(s, agent, c) {
  requireValid(
    s &&
      s.task === (agent === 'ahc' ? c.task : c.sessionKey) &&
      s.generation === c.generation &&
      Array.isArray(s.capabilities) &&
      Array.isArray(s.events)
  );
  return {
    ...s,
    events: s.events.map(event),
    capabilities: s.capabilities.filter((v) => actions.includes(v)),
  };
}
function command(v, expected, offered) {
  requireValid(v && v.binding === expected && actions.includes(v.action) && offered.includes(v.action));
  if (!['start', 'continue'].includes(v.action)) requireValid(name(v.id));
  if (!['stop', 'approve', 'deny'].includes(v.action))
    requireValid(typeof v.text === 'string' && v.text.trim() && v.text.length <= 6000);
  if (['approve', 'deny', 'clarify'].includes(v.action)) requireValid(name(v.key));
}
module.exports = { actions, kinds, terminal, requireValid, name, identity, event, snapshot, command };
