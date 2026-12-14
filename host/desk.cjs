'use strict';
const fs = require('node:fs'),
  path = require('node:path');
const { actions, identity, requireValid, name } = require('./contract.cjs');
const { transport } = require('./transport.cjs');
const { Demo } = require('./demo.cjs');
const { Session } = require('./session.cjs');
const agents = ['ahc', 'hermes'];
function clampRect(rect, areas) {
  const overlap = (a) =>
    Math.max(0, Math.min(rect.x + rect.width, a.x + a.width) - Math.max(rect.x, a.x)) *
    Math.max(0, Math.min(rect.y + rect.height, a.y + a.height) - Math.max(rect.y, a.y));
  const a = areas.reduce((best, r) => (overlap(r) > overlap(best) ? r : best));
  const fit = (v, start, space, extent) =>
    Math.round(Math.max(start, Math.min(v, start + space - extent)));
  return {
    ...rect,
    x: fit(rect.x, a.x, a.width, rect.width),
    y: fit(rect.y, a.y, a.height, rect.height),
  };
}
function database(folder, crypto) {
  const file = path.join(folder, 'connections.dat');
  let value = {};
  if (fs.existsSync(file)) value = JSON.parse(crypto.decryptString(fs.readFileSync(file)));
  return {
    get: () => structuredClone(value),
    set(next) {
      requireValid(crypto.isEncryptionAvailable());
      const bytes = crypto.encryptString(JSON.stringify(next));
      fs.writeFileSync(file + '.new', bytes, { flush: true });
      fs.renameSync(file + '.new', file);
      value = structuredClone(next);
    },
  };
}
function build(agent, entry, store, notify, send) {
  requireValid(agents.includes(agent));
  if (!entry || entry.mode === 'demo') {
    const cfg = {
      origin: 'demo',
      profile: 'offline',
      label: '離線示範',
      task: 'demo',
      generation: 1,
      sessionKey: 'demo',
      goal: 'demo',
      allow: actions,
    };
    return new Session(agent, cfg, new Demo(agent, cfg), { notify });
  }
  requireValid(entry.mode === 'remote');
  const { origin, profile, task, readToken, operatorToken, write } = entry;
  requireValid(name(task) && name(profile) && name(origin));
  const cfg = {
    origin,
    profile,
    task,
    sessionKey: task,
    generation: agent === 'ahc' ? Number(entry.generation) : 1,
    path: agent === 'ahc' ? entry.path : '/mcp',
    goal: entry.goal,
    operator: !!operatorToken,
    label: profile + ' / ' + task,
    allow: write === true ? actions : [],
  };
  if (agent === 'hermes') cfg.runId = entry.runId || undefined;
  if (agent === 'ahc') {
    if (entry.channel !== undefined) cfg.channel = entry.channel;
    if (entry.routeDigest !== undefined && entry.routeDigest !== '') {
      requireValid(typeof entry.routeDigest === 'string' && /^[0-9a-f]{64}$/.test(entry.routeDigest));
      cfg.routeDigest = entry.routeDigest;
    }
  }
  // Keep unresolved receipts under the existing task key even when a pin changes.
  const key = identity(agent, cfg);
  const record = store.get().records?.[key] || {};
  const adapterConfig = agent === 'hermes' ? { ...cfg, runId: record.id || cfg.runId } : cfg;
  const req = transport(agent, cfg, { read: readToken, operator: operatorToken }, send);
  const Adapter = (agent === 'ahc' ? require('./ahc.cjs') : require('./hermes.cjs')).Adapter;
  const save = (record) => {
    const db = store.get();
    db.records = { ...db.records, [key]: record };
    store.set(db);
  };
  return new Session(agent, cfg, new Adapter(req, adapterConfig), { save, record, notify });
}
module.exports = { agents, clampRect, database, build };
