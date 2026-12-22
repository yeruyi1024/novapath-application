// Node transports (including the DSH child) do not pass through Electron webRequest.
const services = require('./services.json');
const { allowed } = require('./service-policy.cjs');
const http = require('node:http');

if (services.otherRemoteServices !== true) {
  // 子进程内使用 npm/pnpm 时也只允许读取本机包缓存。
  process.env.npm_config_offline = 'true';
  process.env.npm_config_audit = 'false';
  process.env.npm_config_update_notifier = 'false';
  const options = {};
  const override = process.env.LOBSTER_SERVER_BASE_URL;
  if (override && process.env.NODE_ENV === 'development') {
    try {
      const url = new URL(override);
      if (['127.0.0.1', '[::1]'].includes(url.hostname)) options.apiOrigin = url.origin;
    } catch { /* Invalid overrides are rejected by the desktop API resolver. */ }
  }

  const request = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = input?.url || String(input);
    if (!allowed(url, init?.method || input?.method || 'GET', options)) throw new Error('Remote service disabled');
    return request(input, { ...init, redirect: 'error' });
  };
  // Includes https.Agent, redirect hops and requests with agent: false.
  const addRequest = http.Agent.prototype.addRequest;
  http.Agent.prototype.addRequest = function(req, opts, ...args) {
    const hostname = opts.hostname || opts.host || 'localhost';
    const host = hostname.includes(':') && !hostname.startsWith('[') ? '[' + hostname + ']' : hostname;
    const target = (opts.protocol || this.protocol) + '//' + host + (opts.port ? ':' + opts.port : '') + (req.path || '/');
    if (!allowed(target, req.method, options)) {
      req.onSocket(null, new Error('Remote service disabled'));
      return;
    }
    return addRequest.call(this, req, opts, ...args);
  };
}
