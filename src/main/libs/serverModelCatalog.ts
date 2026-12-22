import { AuthRefreshFailureKind } from '../../shared/auth/constants';
import { TEST_PLAN_MODELS } from '../../shared/config/server';
import type { ModelPresetId } from '../../shared/modelPresets/constants';
import { ApiFormat } from '../../shared/providers/constants';
import { AuthSessionRequestError } from './authSessionManager';
import type { ServerModelMetadataInput } from './claudeSettings';

export type AvailableServerModel = ServerModelMetadataInput & {
  modelId: string;
  presetId?: ModelPresetId;
  modelName: string;
  provider: string;
  apiFormat: string;
  costMultiplier?: number;
  description?: string;
  moreModel?: boolean;
  accessible?: boolean;
  restrictionHint?: string;
};

interface CatalogResponse {
  code: number;
  message?: string;
  data?: AvailableServerModel[];
}

export async function requestServerModelCatalog<T>(options: {
  request: () => Promise<Response>;
  captureAuthStateSnapshot: () => T;
  allowTestModels: boolean;
}) {
  const fallback = (error: unknown, responseAuthState: T) => {
    if (!options.allowTestModels) throw error;
    const models = TEST_PLAN_MODELS.flatMap(model => {
      const modelId = model.modelId.trim();
      if (!modelId) return [];
      return [{
        ...model,
        modelId,
        modelName: model.modelName?.trim() || modelId,
        provider: model.provider?.trim() || 'novamaas',
        apiFormat: model.apiFormat ?? ApiFormat.OpenAI,
      }];
    });
    if (!models.length) throw error;
    console.warn('[Auth:getModels] Catalog unavailable, using configured test models:', models.length);
    const data: CatalogResponse = { code: 0, data: models };
    return { data, responseAuthState, fromTestConfig: true };
  };

  let response: Response;
  try {
    response = await options.request();
  } catch (error) {
    // Only a failed transport qualifies. A failed token refresh or account change must propagate.
    if (!(error instanceof AuthSessionRequestError)
      || error.failureKind !== AuthRefreshFailureKind.Network || !error.originalError) throw error;
    return fallback(error, options.captureAuthStateSnapshot());
  }

  const responseAuthState = options.captureAuthStateSnapshot();
  if (!response.ok) {
    const error = new Error(`Server model request failed with HTTP ${response.status}.`);
    if (response.status === 404 || response.status === 405 || response.status >= 500) {
      return fallback(error, responseAuthState);
    }
    throw error;
  }

  let data: CatalogResponse;
  try {
    data = await response.json();
  } catch (error) {
    // A missing route can return the web app's HTML with HTTP 200.
    return fallback(error, responseAuthState);
  }
  if (typeof data?.code !== 'number' || (data.code === 0 && !Array.isArray(data.data))) {
    return fallback(new Error('Server model response is invalid.'), responseAuthState);
  }
  // Preserve business errors, account checks and authoritative empty catalogs.
  return { data, responseAuthState, fromTestConfig: false };
}
