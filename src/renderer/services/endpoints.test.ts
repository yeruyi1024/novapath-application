import { afterEach, expect, test, vi } from 'vitest';

import { SERVER_CONFIG } from '../../shared/config/server';
import { configService } from './config';
import {
  getClientBannerTargetUrl,
  getEnterpriseBillingUrl,
  getEnterpriseMemberProfileUrl,
  getEnterpriseOverviewUrl,
  getEnterpriseRechargeUrl,
  getEnterpriseUsageUrl,
  getPortalCreditsDetailUrl,
  getPortalCreditsResetActivityUrl,
  getPortalInvitationUrl,
  getPortalLoginUrl,
  getPortalPricingUrl,
  getPortalProfileUrl,
  getPortalRechargeUrl,
  getPortalSubscriptionTrialUrl,
  getPortalTurnUsageUrl,
  MobileAppEntryKind,
  PortalPricingKeyfrom,
  resolveMobileAppEntry,
} from './endpoints';

const mockTestMode = (testMode: boolean) => {
  vi.spyOn(configService, 'getConfig').mockReturnValue({
    app: { testMode },
  } as ReturnType<typeof configService.getConfig>);
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

test('the dev server uses the development login even with test mode disabled', () => {
  vi.stubEnv('DEV', true);
  mockTestMode(false);
  expect(getPortalLoginUrl()).toBe(SERVER_CONFIG.development.loginUrl);
  expect(getPortalProfileUrl()).toBe(SERVER_CONFIG.development.usageOverviewUrl);
});

test('a built renderer follows the configured test mode for login', () => {
  vi.stubEnv('DEV', false);
  mockTestMode(false);
  expect(getPortalLoginUrl()).toBe(SERVER_CONFIG.production.loginUrl);
  mockTestMode(true);
  expect(getPortalLoginUrl()).toBe(SERVER_CONFIG.development.loginUrl);
});

test('opens the account usage log in the login environment and bounds the displayed time range', () => {
  vi.stubEnv('DEV', false);
  mockTestMode(false);
  expect(getPortalTurnUsageUrl(1000, 2000)).toBe(
    SERVER_CONFIG.production.usageDetailsUrl + '?startTime=1000&endTime=2000',
  );
  vi.stubEnv('DEV', true);
  expect(getPortalTurnUsageUrl(undefined, 2000)).toBe(SERVER_CONFIG.development.usageDetailsUrl);
  expect(getPortalTurnUsageUrl(3000, 2000)).toBe(SERVER_CONFIG.development.usageDetailsUrl);
});

test('portal account urls use production base when test mode is disabled', () => {
  vi.stubEnv('DEV', false);
  mockTestMode(false);

  expect(getPortalProfileUrl()).toBe(SERVER_CONFIG.production.usageOverviewUrl);
  expect(getPortalCreditsDetailUrl()).toBe(SERVER_CONFIG.production.usageDetailsUrl);
  expect(getPortalRechargeUrl()).toBe(SERVER_CONFIG.production.rechargeUrl);
  expect(getPortalInvitationUrl()).toBe('https://ai.shilijia.xyz/portal#/invitation');
  expect(getPortalCreditsResetActivityUrl()).toBe('https://ai.shilijia.xyz/portal#/profile?activity=credits_reset');
  expect(getPortalCreditsResetActivityUrl('credits_final_reward_2026_07')).toBe(
    'https://ai.shilijia.xyz/portal#/profile?activity=credits_reset&campaignCode=credits_final_reward_2026_07',
  );
});

test('portal account urls use test base when test mode is enabled', () => {
  vi.stubEnv('DEV', false);
  mockTestMode(true);

  expect(getPortalProfileUrl()).toBe(SERVER_CONFIG.development.usageOverviewUrl);
  expect(getPortalCreditsDetailUrl()).toBe(SERVER_CONFIG.development.usageDetailsUrl);
  expect(getPortalRechargeUrl()).toBe(SERVER_CONFIG.development.rechargeUrl);
  expect(getPortalInvitationUrl()).toBe('https://ai.shilijia.xyz/portal#/invitation');
  expect(getPortalCreditsResetActivityUrl()).toBe('https://ai.shilijia.xyz/portal#/profile?activity=credits_reset');
});

test('portal pricing url can include html share keyfrom', () => {
  mockTestMode(false);

  expect(getPortalPricingUrl(PortalPricingKeyfrom.HtmlShare)).toBe(
    'https://ai.shilijia.xyz/portal#/pricing?keyfrom=html_share',
  );
});

test('portal pricing url can carry a publishing attribution trace', () => {
  mockTestMode(false);

  expect(getPortalPricingUrl(
    PortalPricingKeyfrom.SiteDeployment,
    { traceId: 'attempt-123' },
  )).toBe(
    'https://ai.shilijia.xyz/portal#/pricing?keyfrom=site_deployment&trace_id=attempt-123',
  );
});

test('enterprise console urls use the selected enterprise context', () => {
  mockTestMode(false);

  expect(getEnterpriseMemberProfileUrl(1001)).toBe(
    'https://ai.shilijia.xyz/portal#/enterprise/profile/1001',
  );
  expect(getEnterpriseOverviewUrl(1001)).toBe(
    'https://ai.shilijia.xyz/portal#/enterprise/console/1001/overview',
  );
  expect(getEnterpriseUsageUrl(1001)).toBe(
    'https://ai.shilijia.xyz/portal#/enterprise/console/1001/usage',
  );
  expect(getEnterpriseBillingUrl(1001)).toBe(
    'https://ai.shilijia.xyz/portal#/enterprise/console/1001/billing',
  );
  expect(getEnterpriseRechargeUrl(1001)).toBe(
    'https://ai.shilijia.xyz/portal#/enterprise/console/1001/recharge',
  );
});


test('trial popup targets the penny slide and opens checkout in both environments', () => {
  for (const testMode of [false, true]) {
    mockTestMode(testMode);
    const url = new URL(getPortalSubscriptionTrialUrl('trial/2026', { checkout: true }));
    expect(url.hostname).toBe(testMode ? 'ai.shilijia.xyz' : 'ai.shilijia.xyz');
    const route = new URL(url.hash.slice(1), url.origin);
    expect(route.searchParams.get('banner')).toBe('penny');
    expect(route.searchParams.get('trialCampaign')).toBe('trial/2026');
    expect(route.searchParams.get('trialCheckout')).toBe('1');
    expect(getPortalSubscriptionTrialUrl('trial/2026')).not.toContain('trialCheckout');
    expect(route.searchParams.get('tab')).toBe('subscription');
  }
});

test('penny sidebar links retain attribution and select the subscription banner', () => {
  expect(getClientBannerTargetUrl(
    'https://ai.shilijia.xyz/portal#/pricing?tab=boost&keyfrom=sidebar',
    '限时 ¥0.01 解锁 1000 积分',
  )).toBe('https://ai.shilijia.xyz/portal#/pricing?tab=subscription&keyfrom=sidebar&banner=penny');
  expect(getClientBannerTargetUrl(
    'https://ai.shilijia.xyz/portal?trialCampaign=fall&from=client',
    '体验活动',
  )).toBe('https://ai.shilijia.xyz/portal?trialCampaign=fall&from=client&banner=penny&tab=subscription');
});

test('unrelated banners keep their configured destinations', () => {
  for (const url of [
    'https://ai.shilijia.xyz/portal#/invitation',
    'https://example.com/?trialCampaign=fall',
    'https://ai.shilijia.xyz/portal#/?tab=boost',
  ]) expect(getClientBannerTargetUrl(url, '充值加赠')).toBe(url);
});

test('mobile QR entry uses the app landing page only when a valid https url is configured', () => {
  const officialSite = { kind: MobileAppEntryKind.OfficialSite, url: 'https://ai.shilijia.xyz/' };
  expect(resolveMobileAppEntry('')).toEqual(officialSite);
  expect(resolveMobileAppEntry('   ')).toEqual(officialSite);
  expect(resolveMobileAppEntry('not a url')).toEqual(officialSite);
  expect(resolveMobileAppEntry('http://ai.shilijia.xyz/app')).toEqual(officialSite);
  expect(resolveMobileAppEntry(' https://ai.shilijia.xyz/app ')).toEqual({
    kind: MobileAppEntryKind.AppDownload,
    url: 'https://ai.shilijia.xyz/app',
  });
});
