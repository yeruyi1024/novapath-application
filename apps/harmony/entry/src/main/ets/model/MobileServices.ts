import config from '../../../../../../../src/shared/config/services.json';

// 只读取公开配置。关闭远程服务后，页面链接也不再指向外部站点。
const enabled = config.otherRemoteServices === true;
const disabled = 'novapath-disabled://offline';
export const mobileServices = {
  enabled,
  apiOrigin: config.environments.production.apiBaseUrl,
  allowedPaths: config.apiPaths.GET.concat(config.apiPaths.POST, config.mobileAccountPaths),
  opensource_org: enabled ? config.integrationOrigins.opensource_org : disabled,
  reportaproblem_apple_com: enabled ? config.integrationOrigins.reportaproblem_apple_com : disabled,
  support_apple_com: enabled ? config.integrationOrigins.support_apple_com : disabled,
  website: enabled ? config.services.website : disabled,
  catalogs: enabled ? config.services.catalogs : disabled,
  legalPages: enabled ? config.services.legalPages : disabled,
  analytics: enabled ? config.services.analytics : disabled,
  closureManual: enabled ? config.services.closureManual : disabled
};
