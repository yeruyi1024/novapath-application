import { afterEach, describe, expect, test, vi } from 'vitest';

import { SERVER_CONFIG } from '../../shared/config/server';
import type { SqliteStore } from '../sqliteStore';

const electronState = vi.hoisted(() => ({ isPackaged: false }));

vi.mock('electron', () => ({
  app: {
    get isPackaged() {
      return electronState.isPackaged;
    },
  },
}));

import {
  getMcpMarketplaceUrl,
  getPortalLoginUrl,
  getServerApiBaseUrl,
  isTestModeEnabled,
  refreshEndpointsTestMode,
} from './endpoints';

const createMockStore = (testMode?: boolean): SqliteStore => ({
  get: () => (testMode === undefined ? undefined : { app: { testMode } }),
}) as unknown as SqliteStore;

describe('endpoints MCP marketplace URL resolution', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    electronState.isPackaged = false;
    refreshEndpointsTestMode(createMockStore(false));
  });

  test.each([undefined, false, true])('electron:dev uses the development API and login with testMode=%s', testMode => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('LOBSTER_SERVER_BASE_URL', undefined);
    electronState.isPackaged = false;
    refreshEndpointsTestMode(createMockStore(testMode));
    expect(getServerApiBaseUrl()).toBe(SERVER_CONFIG.development.apiBaseUrl);
    expect(getPortalLoginUrl()).toBe(SERVER_CONFIG.development.loginUrl);
  });

  test.each([false, true])('uses the shared API and login configuration with testMode=%s', testMode => {
    electronState.isPackaged = true;
    refreshEndpointsTestMode(createMockStore(testMode));
    const config = testMode ? SERVER_CONFIG.development : SERVER_CONFIG.production;
    expect(getServerApiBaseUrl()).toBe(config.apiBaseUrl);
    expect(getPortalLoginUrl()).toBe(config.loginUrl);
  });

  test('uses prod MCP marketplace in dev builds when testMode is false or unset', () => {
    electronState.isPackaged = false;

    refreshEndpointsTestMode(createMockStore(undefined));
    expect(isTestModeEnabled()).toBe(false);
    expect(getMcpMarketplaceUrl()).toBe(
      'https://api-overmind.shilijia.xyz/openapi/get/luna/hardware/novapath/prod/mcp-marketplace',
    );

    refreshEndpointsTestMode(createMockStore(false));
    expect(isTestModeEnabled()).toBe(false);
    expect(getMcpMarketplaceUrl()).toBe(
      'https://api-overmind.shilijia.xyz/openapi/get/luna/hardware/novapath/prod/mcp-marketplace',
    );
  });

  test('switches MCP marketplace to test when testMode is enabled, including in packaged builds', () => {
    electronState.isPackaged = true;

    refreshEndpointsTestMode(createMockStore(true));
    expect(isTestModeEnabled()).toBe(true);
    expect(getMcpMarketplaceUrl()).toBe(
      'https://api-overmind.shilijia.xyz/openapi/get/luna/hardware/novapath/test/mcp-marketplace',
    );

    refreshEndpointsTestMode(createMockStore(false));
    expect(isTestModeEnabled()).toBe(false);
    expect(getMcpMarketplaceUrl()).toBe(
      'https://api-overmind.shilijia.xyz/openapi/get/luna/hardware/novapath/prod/mcp-marketplace',
    );
  });
});
