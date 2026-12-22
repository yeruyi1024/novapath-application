'use strict';

// Environment variable names shared by the channel build entry points,
// electron-builder-config.cjs, and NSIS compile-time guards.

const BuildEnv = {
  ChannelBuild: 'NOVAPATH_CHANNEL_BUILD',
  Keyfrom: 'KEYFROM',
  SilentOnDoubleClick: 'NOVAPATH_SILENT_ON_DOUBLE_CLICK',
  ReuseWebPackage: 'NOVAPATH_REUSE_NSIS_WEB_PACKAGE',
  WebInstaller: 'NOVAPATH_WEB_INSTALLER',
  WebPkgUrl: 'NOVAPATH_WEB_PKG_URL',
  WebPkgBaseUrl: 'NOVAPATH_WEB_PKG_BASE_URL',
};

// Every variable a channel build must control itself; the build entry points
// scrub these from the inherited shell environment so leftovers from earlier
// commands can never leak into a build.
const CHANNEL_SCOPED_ENV_VARS = Object.values(BuildEnv);

// Shared by the outer release wrapper and nested build processes. Unlike
// channel flags, the isolated output directory must survive channel scoping.
const PackagingEnv = { OutputDir: 'NOVAPATH_BUILD_OUTPUT_DIR' };

module.exports = {
  BuildEnv,
  CHANNEL_SCOPED_ENV_VARS,
  PackagingEnv,
};
