import { beforeEach, describe, expect, test, vi } from 'vitest';

import { AuthRefreshFailureKind, AuthSessionStatus } from '../../shared/auth/constants';
import type { TEST_PLAN_MODELS } from '../../shared/config/server';
import { ApiFormat } from '../../shared/providers/constants';
import { AuthSessionRequestError } from './authSessionManager';
import { requestServerModelCatalog } from './serverModelCatalog';

const configured = vi.hoisted(() => [] as Array<typeof TEST_PLAN_MODELS[number]>);
vi.mock('../../shared/config/server', async importOriginal => ({
  ...await importOriginal<typeof import('../../shared/config/server')>(),
  TEST_PLAN_MODELS: configured,
}));

const load = (response: Response | Error, allowTestModels = true) => requestServerModelCatalog({
  request: async () => {
    if (response instanceof Error) throw response;
    return response;
  },
  captureAuthStateSnapshot: () => 42,
  allowTestModels,
});

describe('test plan models', () => {
  beforeEach(() => {
    configured.splice(0, configured.length, { modelId: ' manual ' });
  });

  test('prefers a live catalog and preserves an explicit empty list', async () => {
    for (const data of [[{ modelId: 'live' }], []]) {
      const body = { code: 0, data };
      expect(await load(Response.json(body))).toEqual({
        data: body, fromTestConfig: false, responseAuthState: 42,
      });
    }
  });

  test.each([404, 405, 503])('uses configured models for HTTP %s', async status => {
    configured.push({ modelId: 'other', modelName: 'Other', apiFormat: ApiFormat.Anthropic, supportsImage: true });
    const result = await load(new Response(null, { status }));
    expect(result.fromTestConfig).toBe(true);
    expect(result.data.data).toEqual([
      { modelId: 'manual', modelName: 'manual', provider: 'novamaas', apiFormat: ApiFormat.OpenAI },
      { modelId: 'other', modelName: 'Other', provider: 'novamaas', apiFormat: ApiFormat.Anthropic, supportsImage: true },
    ]);
  });

  test('handles HTML from a missing route and transport failures', async () => {
    expect((await load(new Response('<html>'))).fromTestConfig).toBe(true);
    const error = new AuthSessionRequestError(AuthSessionStatus.TemporarilyUnavailable, 'offline', {
      failureKind: AuthRefreshFailureKind.Network, originalError: new Error('offline'),
    });
    expect((await load(error)).fromTestConfig).toBe(true);
  });

  test('propagates failure when disabled, empty or blank', async () => {
    const missing = () => new Response(null, { status: 404 });
    await expect(load(missing(), false)).rejects.toThrow('404');
    configured.length = 0;
    await expect(load(missing())).rejects.toThrow('404');
    configured.push({ modelId: '  ' });
    await expect(load(missing())).rejects.toThrow('404');
  });

  test('does not mask authentication, account or authorization failures', async () => {
    for (const status of [401, 403]) {
      await expect(load(new Response(null, { status }))).rejects.toThrow(String(status));
    }
    const error = new AuthSessionRequestError(AuthSessionStatus.TemporarilyUnavailable, 'account changed', {
      failureKind: AuthRefreshFailureKind.ContextChanged,
    });
    await expect(load(error)).rejects.toBe(error);
    const denied = { code: 41602, message: 'denied' };
    expect((await load(Response.json(denied))).data).toEqual(denied);
  });
});
