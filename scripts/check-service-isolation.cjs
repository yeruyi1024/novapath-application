// Run with the project Electron binary. No user profile, cloud credentials or external DNS.
const { app, session, net, BrowserWindow } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const https = require('node:https');
const os = require('node:os');
const policy = require('../src/shared/config/service-policy.cjs');
const services = require('../src/shared/config/services.json');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'novapath-check-'));
app.setPath('userData', profile);
app.setPath('sessionData', profile);
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
app.commandLine.appendSwitch('no-proxy-server');
app.disableHardwareAcceleration();
app.dock?.hide();
const attempts = [];
const sent = [];
const mock = http.createServer((req, res) => {
  if (req.url === '/api/user/profile?redirect=1') {
    res.writeHead(302, { Location: services.services.catalogs + '/prod/expert-store' });
    res.end();
    return;
  }
  sent.push(req.url);
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify({code:0}));
});
const options = {};
assert.equal(services.desktopFeatures.imageGeneration, false);
assert.equal(services.desktopFeatures.videoGeneration, false);
policy.installElectron(require('electron'), options, (host, blocked) => attempts.push({host, blocked}));
const timeout = setTimeout(() => app.exit(2), 30000);
async function run() {
  await app.whenReady();
  await new Promise((resolve, reject) => mock.once('error', reject).listen(0, '127.0.0.1', resolve));
  options.apiOrigin = 'http://127.0.0.1:' + mock.address().port;
  const window = new BrowserWindow({ show: false, webPreferences: { partition: 'novapath-policy-test' } });
  await window.loadURL('data:text/html,<body>offline</body>');
  const remote = [
    services.services.catalogs + '/prod/expert-store',
    services.services.catalogs + '/prod/skill-store',
    services.services.catalogs + '/prod/mcp-marketplace',
    services.services.catalogs + '/prod/kit-store',
    ...Object.values(services.services),
    ...Object.values(services.integrationOrigins),
    ...services.disabledDomains.map(host => 'https://cdn.' + host + '/v1/models'),
    ...Object.values(services.cdnHosts).map(host => 'https://' + host + '/resource.zip'),
    ...Object.values(services.legacyRemoteOrigins).flat().map(origin => origin + '/api/auth/exchange'),
  ];
  for (const url of [...remote, options.apiOrigin + '/api/remote/v1/capabilities', options.apiOrigin + '/api/client-banners/active']) {
    assert.equal(policy.allowed(url, 'GET', options), false, url);
    await assert.rejects(net.fetch(url), /ERR_BLOCKED_BY_CLIENT/);
  }
  await assert.rejects(window.webContents.session.fetch(remote[0]), /ERR_BLOCKED_BY_CLIENT/);
  await assert.rejects(net.fetch(options.apiOrigin + '/api/user/profile?redirect=1'), /ERR_BLOCKED_BY_CLIENT/);
  for (const [method, routes] of Object.entries(services.apiPaths)) {
    for (const route of routes) {
      const response = await session.defaultSession.fetch(options.apiOrigin + route.replace(':id', 'a'.repeat(32)), {method});
      assert.equal(response.status, 200);
      await response.text();
    }
  }
  assert.equal(sent.length, Object.values(services.apiPaths).flat().length);
  assert.equal(attempts.filter(x => x.blocked).length, remote.length + 4);
  assert(attempts.every(x => x.blocked || x.host === '127.0.0.1'));
  require('../src/shared/config/node-policy.cjs');
  await assert.rejects(fetch(remote[0]), /Remote service disabled/);
  await assert.rejects(new Promise((resolve, reject) => https.get(remote[0], resolve).on('error', reject)), /Remote service disabled/);
  const chromiumCancelled = attempts.filter(x => x.blocked).length;
  const externalAllowed = attempts.filter(x => !x.blocked && x.host !== '127.0.0.1').length;
  console.log(JSON.stringify({ chromiumCancelled, nodeRejected: 2, mockRequests: sent.length, externalAllowed }));
  window.destroy();
}
run().then(() => 0, error => { console.error(error); return 1; }).then(code => {
  clearTimeout(timeout);
  mock.close();
  app.exit(code);
});
app.on('quit', () => fs.rmSync(profile, { recursive: true, force: true }));
