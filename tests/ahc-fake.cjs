'use strict';
const http = require('node:http');
async function createFake() {
  const calls = [],
    events = [],
    state = {
      active: 'op-1',
      canSteer: true,
      task: 'task-1',
      generation: 1,
      tools: ['get_task', 'get_turn', 'get_session_events', 'start_task', 'continue_task'],
    };
  state.continuation = { state: 'local' };
  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : null;
    calls.push({ url: req.url, headers: req.headers, body });
    res.setHeader('Content-Type', 'application/json');
    let value;
    if (req.url === '/mcp') {
      const { id, method, params } = body;
      if (method === 'tools/list') value = { tools: state.tools.map((name) => ({ name })) };
      else if (params.name === 'get_task')
        value = {
          structuredContent: {
            task_id: state.task,
            generation: state.generation,
            recent_operations: [],
            continuation: state.continuation,
          },
        };
      else if (params.name === 'get_session_events') {
        const after = params.arguments.after || 0,
          limit = params.arguments.limit || 25,
          page = events.filter((e) => e.sequence > after).slice(0, limit);
        value = {
          structuredContent: {
            task_id: state.task,
            generation: state.generation,
            active_operation_id: state.active,
            can_steer: state.canSteer,
            high_watermark: events.length,
            next_cursor: page.at(-1)?.sequence || after,
            events: page,
          },
        };
      } else if (params.name === 'get_turn')
        value = {
          structuredContent: {
            operation_id: params.arguments.operation_id,
            status: 'terminal',
            accepted: true,
            output_text: 'Final answer',
          },
        };
      else
        value = {
          structuredContent: {
            operation_id: 'new-operation',
            ...(params.name === 'start_task' ? { task_id: state.task } : {}),
          },
        };
      res.end(JSON.stringify({ jsonrpc: '2.0', id, result: value }));
      return;
    }
    if (req.url.startsWith('/session/')) {
      res.end(JSON.stringify({ state: body.outcome || 'accepted' }));
      return;
    }
    res.statusCode = 404;
    res.end('{}');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
    calls,
    events,
    state,
    add(operation_id, kind, data) {
      events.push({ sequence: events.length + 1, operation_id, kind, data });
    },
  };
}
module.exports = { createFake };
