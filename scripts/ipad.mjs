import { execFileSync } from 'node:child_process';
import { existsSync, cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { build } from 'vite';

const output = resolve('dist-ipad');
const simulator = process.argv[2] === 'simulator';
const sdk = simulator ? 'iphonesimulator' : 'iphoneos';
const root = resolve(output, sdk);
const app = resolve(root, 'Payload/NovaPath.app');
const run = (...args) => execFileSync('xcrun', args, { stdio: 'inherit' });
const query = (...args) => execFileSync('xcrun', args, { encoding: 'utf8' }).trim();
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const id = 'com.novapath.desktop.ipad';
const environment = simulator ? 'development' : 'production';
const configPath = resolve('src/shared/config/services.json');
const config = read(configPath);
const services = config.environments[environment];
if (!simulator && [services.apiBaseUrl, services.loginUrl].some(url => new URL(url).protocol !== 'https:')) {
  throw Error('Production login and API require HTTPS');
}
console.log('iPad', environment, services.apiBaseUrl);
rmSync(root, { recursive: true, force: true });
mkdirSync(app, { recursive: true });
await build({
  configFile: false,
  root: resolve('src/renderer/ipad'),
  publicDir: resolve('public'),
  base: './',
  plugins: [react(), {
    name: 'ipad-services',
    enforce: 'pre',
    load(path) {
      if (path !== configPath) return null;
      // Keep renderer URL helpers aligned with the native client, even after a settings import.
      return JSON.stringify({
        ...config,
        environments: { production: services, development: services },
        desktopFeatures: { ...config.desktopFeatures, imageGeneration: false, videoGeneration: false },
      });
    },
  }],
  worker: { format: 'es' },
  resolve: { alias: { '@shared': resolve('src/shared'), '@': resolve('src/renderer') } },
  define: { __IPAD_VERSION__: JSON.stringify(read('package.json').version), __VERSION__: JSON.stringify(read('node_modules/katex/package.json').version) },
  build: { emptyOutDir: true, outDir: resolve(app, 'Web'), target: 'safari17', reportCompressedSize: false },
  logLevel: 'warn',
});


const target = 'arm64-apple-ios17.0' + (simulator ? '-simulator' : '');
const metadata = {
  CFBundleIdentifier: id, CFBundleName: 'NovaPath', CFBundleDisplayName: 'NovaPath',
  CFBundleExecutable: 'NovaPath', CFBundlePackageType: 'APPL',
  CFBundleShortVersionString: read('package.json').version, CFBundleVersion: '1',
  CFBundleInfoDictionaryVersion: '6.0', MinimumOSVersion: '17.0',
  CFBundleSupportedPlatforms: [simulator ? 'iPhoneSimulator' : 'iPhoneOS'],
  UIDeviceFamily: [2], LSRequiresIPhoneOS: true, UILaunchScreen: {},
  UIApplicationSceneManifest: { UIApplicationSupportsMultipleScenes: false },
  UISupportedInterfaceOrientations: ['Portrait', 'PortraitUpsideDown', 'LandscapeLeft', 'LandscapeRight']
    .map(value => 'UIInterfaceOrientation' + value),
  NovaAPI: services.apiBaseUrl, NovaLogin: services.loginUrl, NovaEnvironment: environment,
  ...(simulator && {
    NSLocalNetworkUsageDescription: 'NovaPath connects to your local development server.',
    NSAppTransportSecurity: { NSAllowsLocalNetworking: true },
  }),
};
const assets = resolve(root, 'Assets.xcassets');
cpSync('apps/ios/Novapath/Assets.xcassets/AppIcon.appiconset', resolve(assets, 'AppIcon.appiconset'), { recursive: true });
writeFileSync(resolve(assets, 'Contents.json'), JSON.stringify({ info: { version: 1, author: 'xcode' } }));
const partial = resolve(root, 'icons.plist');
run('actool', assets, '--compile', app, '--app-icon', 'AppIcon', '--platform', sdk,
  '--target-device', 'ipad', '--minimum-deployment-target', '17.0', '--output-partial-info-plist', partial);
const plist = resolve(app, 'Info.plist');
writeFileSync(plist, JSON.stringify({ ...metadata, ...JSON.parse(query('plutil', '-convert', 'json', '-o', '-', partial)) }));
run('plutil', '-convert', 'binary1', plist);
const linker = [];
if (simulator) {
  const entitlements = resolve(root, 'simulator.plist');
  writeFileSync(entitlements, JSON.stringify({
    'application-identifier': 'SIMULATOR.' + id,
    'keychain-access-groups': ['SIMULATOR.' + id],
  }));
  run('plutil', '-convert', 'xml1', entitlements);
  linker.push('-Xlinker', '-sectcreate', '-Xlinker', '__TEXT', '-Xlinker', '__entitlements', '-Xlinker', entitlements);
}
run('--sdk', sdk, 'swiftc', ...linker, '-parse-as-library', '-target', target, '-sdk', query('--sdk', sdk, '--show-sdk-path'),
  ...(simulator ? ['-D', 'DEBUG'] : ['-O']), 'platform/ipad/App.swift', 'platform/ipad/WorkspaceFiles.swift', '-o', resolve(app, 'NovaPath'));
if (simulator) {
  const devices = Object.values(JSON.parse(query('simctl', 'list', 'devices', 'available', '-j')).devices)
    .flat().filter(device => device.name.startsWith('iPad'));
  const device = process.env.IPAD_UDID ? devices.find(item => item.udid === process.env.IPAD_UDID)
    : devices.find(item => item.state === 'Booted') ?? devices[0];
  if (!device) throw Error('No iPad simulator found. Install an iOS runtime in Xcode.');
  execFileSync('codesign', ['--force', '--sign', '-', app]);
  if (device.state !== 'Booted') run('simctl', 'bootstatus', device.udid, '-b');
  const developer = execFileSync('xcode-select', ['-p'], { encoding: 'utf8' }).trim();
  const hub = resolve(developer, '../Applications/DeviceHub.app');
  if (existsSync(hub)) execFileSync('open', [hub]);
  else execFileSync('open', ['-a', 'Simulator', '--args', '-CurrentDeviceUDID', device.udid]);
  run('simctl', 'install', device.udid, app);
  run('simctl', 'launch', '--terminate-running-process', device.udid, id);
} else {
  const archive = resolve(output, 'NovaPath-unsigned.ipa');
  rmSync(archive, { force: true });
  execFileSync('ditto', ['-c', '-k', '--keepParent', resolve(root, 'Payload'), archive]);
  console.log(archive);
}
