'use strict';
const http = require('node:http');
async function createFake() {
  const calls = [],
    streams = new Set();
  const state = {
    status: 'running',
    run_id: 'run-1',
    session_id: 'session-1',
    pending_controls: [],
    output: '',
  };
  const features = {
    run_status: true,
    run_events_sse: true,
    run_stop: true,
    run_steer: true,
    run_approval_response: true,
    run_clarify: true,
  };
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    calls.push({
      method: req.method,
      url: req.url,
      headers: req.headers,
      body: body ? JSON.parse(body) : null,
    });
    const path = req.url.replace(/^\/p\/[^/]+/, '');
    const json = (v, status = 200) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(v));
    };
    if (path === '/v1/capabilities')
      return json({ features, endpoints: { runs: { method: 'POST', path: '/v1/runs' } } });
    if (path === '/v1/runs' && req.method === 'POST') {
      state.session_id = JSON.parse(body).session_id;
      if (state.dropReceipt) {
        res.destroy();
        return;
      }
      return json({ run_id: state.run_id, status: 'started' }, 202);
    }
    if (path === '/v1/runs/run-1' && req.method === 'GET') return json(state);
    if (path === '/v1/runs/run-1/events') {
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(': open\n\n');
      streams.add(res);
      req.on('close', () => streams.delete(res));
      return;
    }
    if (path.startsWith('/v1/runs/run-1/') && req.method === 'POST')
      return json({ run_id: 'run-1', status: 'accepted', accepted: true });
    json({ error: 'not found' }, 404);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    calls,
    state,
    features,
    emit(raw) {
      for (const s of streams) s.write(raw);
    },
    get subscribers() {
      return streams.size;
    },
    disconnect() {
      for (const s of streams) s.end();
    },
    async close() {
      for (const s of streams) s.destroy();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
module.exports = { createFake };
