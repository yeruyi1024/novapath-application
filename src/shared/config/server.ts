import services from './services.json';

// 域名、功能开关及中文说明统一在 services.json 中维护。
export const REMOTE_SKILL_IDS = new Set<string>(services.remoteSkillIds);
export const SERVER_CONFIG = services.environments;
export const OTHER_REMOTE_SERVICES = services.otherRemoteServices === true;
// 朗读入口跟随服务访问策略，允许单独放行语音合成接口。
export const READ_ALOUD_ENABLED = OTHER_REMOTE_SERVICES || services.apiPaths.POST.includes('/api/desktop-tools/tts');
export const SERVICE_URLS = services.services;
export const PROVIDER_URLS = services.providerUrls;
export const CDN_HOSTS = services.cdnHosts;
export const LEGACY_REMOTE_ORIGINS = services.legacyRemoteOrigins;

export const TEST_PLAN_MODELS: readonly {
  modelId: string;
  modelName?: string;
  provider?: string;
  apiFormat?: 'openai' | 'anthropic';
  supportsImage?: boolean;
  supportsThinking?: boolean;
  supportsToolCalling?: boolean;
  contextWindow?: number;
  maxTokens?: number;
}[] = services.testPlanModels.map(model => ({
  ...model,
  apiFormat: model.apiFormat === 'anthropic' ? 'anthropic' : 'openai',
}));

// 未打包开发时，LOBSTER_SERVER_BASE_URL 可在主进程覆盖 API 地址，
// 仅支持带端口的本机回环地址，不会改变浏览器登录页。
export const getServerConfig = (testMode: boolean, isDevelopment: boolean) =>
  isDevelopment || testMode ? SERVER_CONFIG.development : SERVER_CONFIG.production;

// 从独立服务地址拼接具体页面和配置路径。门户地址与登录页地址独立。
export const SERVICE_TERMS_URL = `${SERVICE_URLS.staticPages}/novapath_service.html`;
export const getWebsiteUrl = (testMode: boolean) =>
  testMode ? SERVICE_URLS.testWebsite : SERVICE_URLS.website;
export const getPortalBaseUrl = (testMode: boolean) => `${getWebsiteUrl(testMode)}/portal#`;
export const getCatalogUrl = (testMode: boolean, resource: string) =>
  `${SERVICE_URLS.catalogs}/${testMode ? 'test' : 'prod'}/${resource}`;
