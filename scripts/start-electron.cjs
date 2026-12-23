// macOS reads the Dock name from the host bundle before app.setName() runs.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

function macHost() {
  const { productName } = require('../package.json');
  const { appId } = require('../electron-builder.json');
  const electron = require('electron');
  const source = path.resolve(path.dirname(electron), '../..');
  const version = require('electron/package.json').version;
  const cache = path.resolve(__dirname, '../node_modules/.cache', `novapath-electron-${version}-${process.arch}`);
  const host = path.join(cache, `${productName}.app`);
  // Keep the executable name so Electron still recognizes an unpackaged app.
  const executable = path.join(host, path.relative(source, electron));
  if (fs.existsSync(executable)) return executable;

  fs.mkdirSync(cache, { recursive: true });
  const staging = fs.mkdtempSync(path.join(cache, 'prepare-'));
  try {
    const bundle = path.join(staging, path.basename(host));
    fs.cpSync(source, bundle, { recursive: true, verbatimSymlinks: true, mode: fs.constants.COPYFILE_FICLONE });
    const plist = path.join(bundle, 'Contents/Info.plist');
    for (const key of ['CFBundleName', 'CFBundleDisplayName']) {
      execFileSync('/usr/bin/plutil', ['-replace', key, '-string', productName, plist]);
    }
    execFileSync('/usr/bin/plutil', ['-replace', 'CFBundleIdentifier', '-string', `${appId}.dev`, plist]);
    execFileSync('/usr/bin/codesign', ['--force', '--sign', '-', bundle]);
    fs.renameSync(bundle, host);
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
  return executable;
}

if (process.platform === 'darwin') {
  const host = macHost();
  process.execve(host, [host, ...process.argv.slice(2)], process.env);
} else {
  require('electron/cli.js');
}
