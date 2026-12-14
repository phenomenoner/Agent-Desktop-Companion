'use strict';
const { requireValid, name } = require('./contract.cjs');
const local = new Set(['127.0.0.1', '[::1]', 'localhost']);
function transport(agent, config, keys, send = fetch) {
  const root = new URL(config.origin);
  requireValid(
    root.origin === config.origin &&
      !root.username &&
      !root.password &&
      (root.protocol === 'https:' || (root.protocol === 'http:' && local.has(root.hostname)))
  );
  requireValid(
    name(keys.read) && (!keys.operator || (name(keys.operator) && keys.read !== keys.operator))
  );
  const endpoint = config.path || '/mcp';
  requireValid(/^\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+$/.test(endpoint));
  requireValid(/^[a-z0-9_-]+$/i.test(config.profile));
  return async (path, options = {}) => {
    const { operator = false, method = 'GET', body, headers, signal } = options;
    const url = new URL(path, root);
    requireValid(
      path[0] === '/' &&
        url.origin === root.origin &&
        path === url.pathname &&
        !url.username &&
        !url.password
    );
    if (agent === 'ahc') {
      requireValid(
        method === 'POST' &&
          (operator
            ? ['/session/steer', '/session/decision', '/session/stop'].includes(path)
            : path === endpoint)
      );
    } else {
      const prefix = config.profile === 'default' ? '' : '/p/' + config.profile;
      requireValid(!operator && path.startsWith(prefix + '/v1/'));
      const sub = path.slice(prefix.length);
      requireValid(
        method === 'GET'
          ? /^\/v1\/(capabilities|runs\/[a-z0-9_-]+(\/events)?)$/i.test(sub)
          : method === 'POST' && /^\/v1\/runs(\/[a-z0-9_-]+\/(steer|stop|approval|clarify))?$/i.test(sub)
      );
    }
    const key = operator ? keys.operator : keys.read;
    requireValid(name(key));
    const head = new Headers(headers);
    head.set('authorization', 'Bearer ' + key);
    const timeout = AbortSignal.timeout(path.endsWith('/events') ? 90000 : 12000);
    const response = await send(url, {
      method,
      body,
      headers: head,
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      redirect: 'error',
      credentials: 'omit',
      cache: 'no-store',
    });
    if ([401, 403].includes(response.status)) throw Error('ACCESS');
    if (response.status === 409) throw Error('CONFLICT');
    return response;
  };
}
module.exports = { transport };
