import serviceSettings from '../config/services.json';
import { type DecisionModelConfigView, DecisionModelProvider } from './constants';

const HTTP_PROTOCOLS = new Set(['http:', 'https:']);

export const TYPESAFE_SYSTEM_ONE_URL = `${serviceSettings.integrationOrigins.api_typesafe_ai}/v1/systemone`;
export const OPENROUTER_DECISIONS_URL = `${serviceSettings.providerUrls.openrouter_ai}/api/alpha/decisions`;
export const OPENROUTER_DECISIONS_ENDPOINT_PATH = '/api/alpha/decisions';
const OPENROUTER_MODELS_BASE_URL = `${serviceSettings.providerUrls.openrouter_ai}/api/v1`;

export function resolveDecisionModelEndpoint(
  config: Pick<DecisionModelConfigView, 'provider' | 'endpoint'>,
): string {
  if (config.provider === DecisionModelProvider.TypeSafe) return TYPESAFE_SYSTEM_ONE_URL;
  if (config.provider === DecisionModelProvider.OpenRouter) return OPENROUTER_DECISIONS_URL;
  return config.endpoint.trim();
}

/** Model listings conventionally live beside the System One request endpoint. */
export function resolveDecisionModelDiscoveryBaseUrl(
  config: Pick<DecisionModelConfigView, 'provider' | 'endpoint'>,
): string {
  if (config.provider === DecisionModelProvider.OpenRouter) return OPENROUTER_MODELS_BASE_URL;
  const url = new URL(resolveDecisionModelEndpoint(config));
  url.pathname = url.pathname.replace(/\/+$/, '').replace(/\/(?:systemone|decisions)$/i, '');
  url.search = '';
  url.hash = '';
  return url.toString().replace(/\/+$/, '');
}

export function isValidDecisionEndpoint(endpoint: string): boolean {
  try {
    const url = new URL(endpoint);
    return HTTP_PROTOCOLS.has(url.protocol) && !url.username && !url.password;
  } catch {
    return false;
  }
}

/** Whether the endpoint needed by the currently selected provider is valid. */
export function isActiveDecisionEndpointValid(
  candidate: Pick<DecisionModelConfigView, 'provider' | 'endpoint'>,
): boolean {
  return candidate.provider !== DecisionModelProvider.Compatible
    || isValidDecisionEndpoint(candidate.endpoint.trim());
}

export function canSaveDecisionModelEndpoint(
  candidate: Pick<DecisionModelConfigView, 'enabled' | 'provider' | 'endpoint'>,
  savedEndpoint: string,
): boolean {
  const endpoint = candidate.endpoint.trim();
  const usesEndpoint = candidate.enabled && candidate.provider === DecisionModelProvider.Compatible;
  // Allow disabling or leaving a legacy configuration with an invalid stored URL.
  if (!usesEndpoint && (!endpoint || endpoint === savedEndpoint)) return true;
  return isValidDecisionEndpoint(endpoint);
}
