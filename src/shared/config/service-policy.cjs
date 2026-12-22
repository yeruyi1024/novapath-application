// Shared by Electron and the embedded Node runtime. No network or storage during import.
const config = require('./services.json');
const local = new Set(['localhost', '127.0.0.1', '[::1]']);
const modelPath = /[\/:](?:chat\/completions|messages|responses|models|embeddings|api\/tags|api\/chat|generateContent|streamGenerateContent)\/?$/;
const deniedHost = host => config.disabledDomains.some(domain => host === domain || host.endsWith('.' + domain));
const originOf = raw => new URL(raw).origin;
const configured = Object.values(config.environments);
const business = new Set(configured.map(env => originOf(env.apiBaseUrl)));
const models = new Set([...Object.values(config.providerUrls), ...config.customModelOrigins].map(originOf));
const normalize = url => url.hostname.toLowerCase().replace(/\.+$/, '');

function allowed(raw, method = 'GET', options = {}) {
  if (config.otherRemoteServices === true) return true;
  try {
    const url = new URL(raw);
    if (url.username || url.password || deniedHost(normalize(url))) return false;
    if (!['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol)) return false;
    const origin = url.origin.replace(/^ws/, 'http');
    const devOverride = local.has(normalize(url)) && origin === options.apiOrigin;
    if (business.has(origin) || devOverride) {
      if (!['http:', 'https:'].includes(url.protocol)) return false;
      const paths = config.apiPaths[method.toUpperCase()];
      return Array.isArray(paths) && paths.some(path => path.endsWith('/:id')
        ? url.pathname.startsWith(path.slice(0, -3)) && /^[a-f0-9]{32}$/.test(url.pathname.slice(path.length - 3))
        : path === url.pathname);
    }
    if (local.has(normalize(url))) return true; // Vite, DSH, Office, local models and IPC
    return url.protocol === 'https:' && (models.has(origin) || options.modelOrigins?.has(origin) === true)
      && modelPath.test(url.pathname) && ['GET', 'POST', 'OPTIONS'].includes(method.toUpperCase());
  } catch {
    return false;
  }
}

function externalAllowed(raw) {
  if (config.otherRemoteServices === true) return true;
  try {
    const url = new URL(raw);
    if (url.username || url.password || deniedHost(normalize(url))) return false;
    return configured.some(env => {
      const login = new URL(env.loginUrl);
      if (login.origin === url.origin && login.pathname === url.pathname
        && login.hash.split('?')[0] === url.hash.split('?')[0]) return true;
      if (url.href === env.usageOverviewUrl || url.href === env.rechargeUrl) return true;
      const usage = new URL(env.usageDetailsUrl);
      if (url.origin !== usage.origin || url.pathname !== usage.pathname || url.hash !== usage.hash) return false;
      if (!url.search) return true;
      const params = url.searchParams;
      return params.size === 2 && ['startTime', 'endTime'].every(key => /^\d{1,15}$/.test(params.get(key)))
        && Number(params.get('startTime')) <= Number(params.get('endTime'));
    });
  } catch {
    return false;
  }
}

function installElectron({ app, shell }, options = {}, observe = () => {}) {
  if (config.otherRemoteServices === true) return;
  app.on('session-created', session => {
    session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (details, done) => {
      const cancel = !allowed(details.url, details.method, options);
      observe(new URL(details.url).hostname, cancel);
      done({ cancel });
    });
  });
  const open = shell.openExternal.bind(shell);
  shell.openExternal = async (url, ...rest) => {
    if (!externalAllowed(url)) return false;
    return open(url, ...rest);
  };
}

module.exports = { allowed, externalAllowed, installElectron };
