import { app } from 'electron';

import { getCatalogUrl, getPortalBaseUrl, getServerConfig, getWebsiteUrl } from '../../shared/config/server';
import { HtmlSharePublicRoute } from '../../shared/htmlShare/constants';
import type { SqliteStore } from '../sqliteStore';
import { resolveDevelopmentServerBaseUrl } from './developmentServerBaseUrl';

let cachedTestMode: boolean | null = null;
let loggedDevelopmentServerBaseUrl: string | null = null;

/**
 * Read testMode from store and cache it.
 * Call once at startup and again whenever app_config changes.
 */
export function refreshEndpointsTestMode(store: SqliteStore): void {
  const appConfig = store.get<any>('app_config');
  cachedTestMode = appConfig?.app?.testMode === true;
}

/**
 * Whether the app is in test mode.
 * Uses cached value after init; falls back to !app.isPackaged before init.
 */
export const isTestModeEnabled = (): boolean => {
  return cachedTestMode ?? !app.isPackaged;
};

/**
 * Keep the API and browser login on the same environment without changing marketplace routing.
 */
const getDesktopServer = () => getServerConfig(
  isTestModeEnabled(),
  !app.isPackaged && process.env.NODE_ENV === 'development',
);

export const getServerApiBaseUrl = (): string => {
  const defaultBaseUrl = getDesktopServer().apiBaseUrl;
  const serverBaseUrl = resolveDevelopmentServerBaseUrl({
    defaultBaseUrl,
    developmentOverride: process.env.LOBSTER_SERVER_BASE_URL,
    isDev: process.env.NODE_ENV === 'development',
    isPackaged: app.isPackaged,
  });
  if (serverBaseUrl !== defaultBaseUrl
      && loggedDevelopmentServerBaseUrl !== serverBaseUrl) {
    console.warn(
      `[Endpoints] routing all Lobster server traffic to development origin ${serverBaseUrl}`,
    );
    loggedDevelopmentServerBaseUrl = serverBaseUrl;
  }
  return serverBaseUrl;
};

export const getHtmlSharePublicBaseUrl = (): string => {
  return `${getServerApiBaseUrl()}${HtmlSharePublicRoute.Root}`;
};

export const getPortalLoginUrl = () => getDesktopServer().loginUrl;
export const getPortalTasksUrl = () => `${getPortalBaseUrl(isTestModeEnabled())}/profile/detail?tab=tasks`;

export const getUpdateCheckUrl = () => getCatalogUrl(isTestModeEnabled(), 'update');
export const getManualUpdateCheckUrl = () => getCatalogUrl(isTestModeEnabled(), 'update-manual');
export const getSkillStoreUrl = () => getCatalogUrl(isTestModeEnabled(), 'skill-store');
export const getKitStoreUrl = () => getCatalogUrl(isTestModeEnabled(), 'kit-store');
export const getMcpMarketplaceUrl = () => getCatalogUrl(isTestModeEnabled(), 'mcp-marketplace');
export const getExpertStoreUrl = () => getCatalogUrl(isTestModeEnabled(), 'expert-store');
export const getImageCreationExamplesUrl = () => getCatalogUrl(isTestModeEnabled(), 'image-creation-examples');
export const getPptCreationExamplesUrl = () => getCatalogUrl(isTestModeEnabled(), 'ppt-creation-examples');
export const getFallbackDownloadUrl = () => `${getWebsiteUrl(isTestModeEnabled())}/#/download-list`;
