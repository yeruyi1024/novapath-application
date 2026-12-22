import serviceSettings from '../../shared/config/services.json';
export const OPEN_SOURCE_LICENSE_URL = `${serviceSettings.integrationOrigins.opensource_org}/license/mit`;
export const DSH_ENGINE_NAME = 'DeepSeek Harness';
export const DSH_OPEN_SOURCE_REPO_URL = `${serviceSettings.integrationOrigins.github_com}/deepseek-ai/deepseek-harness`;

// Enterprise manifests can set `ui.openSource: "hide"` to drop the About page's
// repository/license rows, star prompt, and engine acknowledgement.
export const OPEN_SOURCE_ENTERPRISE_UI_KEY = 'openSource';
