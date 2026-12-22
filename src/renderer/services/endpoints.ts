import { getCatalogUrl, getPortalBaseUrl, getServerConfig, getWebsiteUrl, SERVICE_URLS } from '../../shared/config/server';
import { configService } from './config';

export const isTestModeEnabled = () => {
  return configService.getConfig().app?.testMode === true;
};

export const MobileAppEntryKind = {
  OfficialSite: 'official_site',
  AppDownload: 'app_download',
} as const;

export interface MobileAppEntry {
  kind: typeof MobileAppEntryKind[keyof typeof MobileAppEntryKind];
  url: string;
}

// Public mobile entry stays independent of the desktop API/test environment.
const MOBILE_OFFICIAL_SITE_URL = `${SERVICE_URLS.website}/`;

/**
 * H5 landing page encoded in the "Connect your phone" QR code. The page opens
 * the mobile app when it is installed and otherwise routes to the matching app
 * store.
 */
const MOBILE_APP_LANDING_URL = `${SERVICE_URLS.staticPages}/m-download.html`;

export const resolveMobileAppEntry = (landingUrl: string): Readonly<MobileAppEntry> => {
  const candidate = landingUrl.trim();
  if (candidate) {
    try {
      if (new URL(candidate).protocol === 'https:') {
        return Object.freeze({ kind: MobileAppEntryKind.AppDownload, url: candidate });
      }
    } catch {
      // Malformed URLs fall back to the official site below.
    }
  }
  return Object.freeze({ kind: MobileAppEntryKind.OfficialSite, url: MOBILE_OFFICIAL_SITE_URL });
};

const MOBILE_APP_ENTRY = resolveMobileAppEntry(MOBILE_APP_LANDING_URL);

export const getMobileAppEntry = (): Readonly<MobileAppEntry> => MOBILE_APP_ENTRY;

const getPortalBase = () => getPortalBaseUrl(isTestModeEnabled());

export const PortalPricingKeyfrom = {
  HtmlShare: 'html_share',
  SiteDeployment: 'site_deployment',
} as const;

export type PortalPricingKeyfrom =
  (typeof PortalPricingKeyfrom)[keyof typeof PortalPricingKeyfrom];

export interface PortalPricingUrlOptions {
  traceId?: string;
  offerToken?: string;
  tab?: 'subscription' | 'boost';
}

export const getPortalLoginUrl = () => getServerConfig(isTestModeEnabled(), import.meta.env.DEV).loginUrl;
export const getPortalPricingUrl = (
  keyfrom?: PortalPricingKeyfrom,
  options: PortalPricingUrlOptions = {},
) => {
  const query = new URLSearchParams();
  if (keyfrom) query.set('keyfrom', keyfrom);
  if (options.traceId) query.set('trace_id', options.traceId);
  if (options.offerToken) query.set('offerToken', options.offerToken);
  if (options.tab) query.set('tab', options.tab);
  const queryString = query.toString();
  const suffix = queryString ? `?${queryString}` : '';
  return `${getPortalBase()}/pricing${suffix}`;
};
const PENNY_BANNER_TARGET = 'penny';
export const getPortalSubscriptionTrialUrl = (campaignCode?: string, options: { checkout?: boolean } = {}) => {
  const query = new URLSearchParams({ tab: 'subscription', banner: PENNY_BANNER_TARGET });
  if (campaignCode) query.set('trialCampaign', campaignCode);
  if (options.checkout) query.set('trialCheckout', '1');
  return `${getPortalBase()}/pricing?${query}`;
};

// Sidebar banners have no campaign type field. Preserve configured destinations and
// attribution, adding the slide target only to Portal links for the penny offer.
export const getClientBannerTargetUrl = (linkUrl: string, description: string): string => {
  const describesTrial = /(?:^|[^\d])0\.01(?:[^\d]|$)/.test(description);
  if (!linkUrl) return describesTrial ? getPortalSubscriptionTrialUrl() : getPortalInvitationUrl();
  try {
    const url = new URL(linkUrl);
    if (url.origin !== getWebsiteUrl(true) && url.origin !== getWebsiteUrl(false)) return linkUrl;
    const hashRoute = url.hash.startsWith('#/');
    const route = new URL(hashRoute ? url.hash.slice(1) : url.pathname + url.search, url.origin);
    const isPricing = hashRoute
      ? ['/', '/pricing'].includes(route.pathname)
      : ['/', '/pricing', '/portal', '/portal/'].includes(route.pathname);
    if (!isPricing || !(describesTrial || route.searchParams.has('trialCampaign') || route.searchParams.get('banner') === PENNY_BANNER_TARGET)) return linkUrl;
    route.searchParams.set('banner', PENNY_BANNER_TARGET);
    route.searchParams.set('tab', 'subscription');
    if (hashRoute) url.hash = route.pathname + route.search;
    else url.search = route.search;
    return url.toString();
  } catch {
    return linkUrl;
  }
};

export const getPortalProfileUrl = () => getServerConfig(isTestModeEnabled(), import.meta.env.DEV).usageOverviewUrl;
export const getPortalTurnUsageUrl = (startedAt: number | undefined, updatedAt: number) => {
  const url = new URL(getPortalCreditsDetailUrl());
  // The usage log page filters by time, not by client trace ID.
  if (startedAt !== undefined && startedAt > 0 && Number.isFinite(updatedAt) && updatedAt >= startedAt) {
    url.searchParams.set('startTime', String(Math.floor(startedAt)));
    url.searchParams.set('endTime', String(Math.ceil(updatedAt)));
  }
  return url.toString();
};
export const getPortalCreditsDetailUrl = () => getServerConfig(isTestModeEnabled(), import.meta.env.DEV).usageDetailsUrl;
export const getPortalRechargeUrl = () => getServerConfig(isTestModeEnabled(), import.meta.env.DEV).rechargeUrl;
export const getPortalInvitationUrl = () => `${getPortalBase()}/invitation`;
export const getPortalCreditsResetActivityUrl = (campaignCode?: string) => (
  `${getPortalBase()}/profile?activity=credits_reset${campaignCode ? `&campaignCode=${encodeURIComponent(campaignCode)}` : ''}`
);

export const getEnterpriseMemberProfileUrl = (enterpriseId: number) => (
  `${getPortalBase()}/enterprise/profile/${encodeURIComponent(String(enterpriseId))}`
);

const getEnterpriseConsoleBaseUrl = (enterpriseId: number) => (
  `${getPortalBase()}/enterprise/console/${encodeURIComponent(String(enterpriseId))}`
);

export const getEnterpriseOverviewUrl = (enterpriseId: number) => (
  `${getEnterpriseConsoleBaseUrl(enterpriseId)}/overview`
);

export const getEnterpriseUsageUrl = (enterpriseId: number) => (
  `${getEnterpriseConsoleBaseUrl(enterpriseId)}/usage`
);

export const getEnterpriseBillingUrl = (enterpriseId: number) => (
  `${getEnterpriseConsoleBaseUrl(enterpriseId)}/billing`
);

export const getEnterpriseRechargeUrl = (enterpriseId: number) => (
  `${getEnterpriseConsoleBaseUrl(enterpriseId)}/recharge`
);

export const getUpdateCheckUrl = () => getCatalogUrl(isTestModeEnabled(), 'update');
export const getManualUpdateCheckUrl = () => getCatalogUrl(isTestModeEnabled(), 'update-manual');
export const getSkillStoreUrl = () => getCatalogUrl(isTestModeEnabled(), 'skill-store');
export const getKitStoreUrl = () => getCatalogUrl(isTestModeEnabled(), 'kit-store');
export const getFallbackDownloadUrl = () => `${getWebsiteUrl(isTestModeEnabled())}/#/download-list`;
