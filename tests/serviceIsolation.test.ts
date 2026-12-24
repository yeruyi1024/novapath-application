import { createRequire } from 'node:module';

import { describe, expect, test, vi } from 'vitest';

import { ExpertStore } from '../src/main/libs/expertStore';
import { ImageCreationStore } from '../src/main/libs/imageCreationStore';
import { PptCreationStore } from '../src/main/libs/pptCreationStore';
import { isLocalServer } from '../src/main/mcp/localServer';
import services from '../src/shared/config/services.json';

vi.mock(import('../src/shared/config/server'), async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, DESKTOP_FEATURES: { ...actual.DESKTOP_FEATURES, imageGeneration: false, expertPlaza: false, pptCatalog: false } };
});

const { allowed, externalAllowed } = createRequire(import.meta.url)('../src/shared/config/service-policy.cjs');

describe('restricted desktop services', () => {
  test('only allows the selected media features and their shared task routes', () => {
    const config = createRequire(import.meta.url)('../src/shared/config/services.json');
    const flags = config.desktopFeatures;
    const previous = { ...flags };
    const api = config.environments.production.apiBaseUrl;
    try {
      for (const image of [false, true]) {
        for (const video of [false, true]) {
          flags.imageGeneration = image;
          flags.videoGeneration = video;
          expect(allowed(api + '/api/media/images/models')).toBe(image);
          expect(allowed(api + '/api/media/videos/generate', 'POST')).toBe(video);
          expect(allowed(api + '/api/media/videos/generate')).toBe(false);
          expect(allowed(api + '/api/media/v2/tasks/task-1')).toBe(image || video);
          expect(allowed(api + '/api/media/v2/tasks/a/b')).toBe(false);
          expect(allowed(config.services.catalogs + '/prod/image-creation-examples')).toBe(image);
          expect(allowed(api + '/api/client-banners/snapshot')).toBe(false);
        }
      }
    } finally { Object.assign(flags, previous); }
  });

  test('restricts both environments to declared methods and paths, including local development', () => {
    expect(services.desktopFeatures).toMatchObject({ imageGeneration: true, videoGeneration: true });
    for (const { apiBaseUrl, loginUrl } of Object.values(services.environments)) {
      expect(externalAllowed(loginUrl + '?redirect_uri=http%3A%2F%2F127.0.0.1')).toBe(true);
      expect(externalAllowed(apiBaseUrl + '/portal')).toBe(false);
      for (const [method, paths] of Object.entries(services.apiPaths)) {
        for (const path of paths) {
          const url = apiBaseUrl + path.replace(':id', 'a'.repeat(32)) + '?keyfrom=test';
          expect(allowed(url, method)).toBe(true);
          expect(allowed(url, 'DELETE')).toBe(false);
        }
      }
      for (const path of ['/api/cloud/v1', '/api/client-banners/snapshot', '/api/remote/v1/ws', '/api/feedback']) {
        expect(allowed(apiBaseUrl + path)).toBe(false);
      }
    }
  });

  test('only opens the configured overview and wallet pages in the browser', () => {
    for (const env of Object.values(services.environments)) {
      for (const url of [env.usageOverviewUrl, env.rechargeUrl]) {
        expect(externalAllowed(url)).toBe(true);
        expect(externalAllowed(url + '?next=other')).toBe(false);
        expect(externalAllowed(url + '/other')).toBe(false);
        expect(allowed(url)).toBe(false);
      }
    }
  });

  test('allows browser navigation only to configured usage pages with optional time bounds', () => {
    for (const { usageDetailsUrl } of Object.values(services.environments)) {
      expect(externalAllowed(usageDetailsUrl)).toBe(true);
      expect(externalAllowed(usageDetailsUrl + '?startTime=1000&endTime=2000')).toBe(true);
      expect(externalAllowed(usageDetailsUrl + '?startTime=2000&endTime=1000')).toBe(false);
      expect(externalAllowed(usageDetailsUrl + '?next=other')).toBe(false);
      expect(externalAllowed(usageDetailsUrl + '/other')).toBe(false);
      expect(allowed(usageDetailsUrl)).toBe(false);
    }
  });

  test('rejects old services even with model paths, subdomains and trailing dots', () => {
    for (const host of services.disabledDomains) {
      for (const prefix of ['', 'cdn.']) {
        expect(allowed('https://' + prefix + host + './v1/chat/completions', 'POST')).toBe(false);
      }
    }
    expect(allowed('https://example.invalid/v1/chat/completions', 'POST')).toBe(false);
    expect(allowed(services.providerUrls.api_deepseek_com + '/v1/chat/completions', 'POST')).toBe(true);
    expect(allowed(services.providerUrls.api_deepseek_com + '/install.zip')).toBe(false);
    expect(allowed('ws://127.0.0.1:5175/')).toBe(true);
  });

  test('never consults the network or disk catalog for disabled stores', async () => {
    const getEndpoint = vi.fn(() => { throw new Error('unexpected catalog lookup'); });
    const options = { getEndpoint, cacheDirectory: 'unused' };
    const experts = new ExpertStore(options);
    expect((await experts.getCatalog()).experts).toEqual([]);
    expect(experts.getRemoteAvatarKeys()).toBeUndefined();
    expect((await new ImageCreationStore(options).getCatalog()).enabled).toBe(false);
    expect((await new PptCreationStore(options).getCatalog()).enabled).toBe(false);
    expect(getEndpoint).not.toHaveBeenCalled();
  });

  test('allows local MCP tools and rejects package launchers and remote connectors', () => {
    for (const command of ['npx', 'npm', 'uvx', '/opt/bin/pnpm', 'C:\\tools\\npx.cmd']) {
      expect(isLocalServer({ transportType: 'stdio', command })).toBe(false);
    }
    expect(isLocalServer({ transportType: 'stdio', command: 'node' })).toBe(true);
    expect(isLocalServer({ transportType: 'stdio', command: 'node', registryId: 'remote' })).toBe(false);
    expect(isLocalServer({ transportType: 'http' })).toBe(false);
  });
});
