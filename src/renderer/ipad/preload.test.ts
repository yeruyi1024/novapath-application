import { ApiFormat } from '@shared/providers/constants';
import { afterEach, expect, test, vi } from 'vitest';

import { messageCapabilities } from '../components/cowork/messageCapabilities';
import { filterVisibleSettingsTabs, SETTINGS_TAB_ORDER, SettingsTabId } from '../components/settings/settingsTabs';

vi.mock('../main', () => ({}));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

async function boot(responses: Record<string, unknown>) {
  const data = new Map<string, string>();
  const postMessage = vi.fn(async ({ action }: { action: string; payload?: unknown }) => {
    if (!(action in responses)) throw new Error(action);
    return responses[action];
  });
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key),
  });
  vi.stubGlobal('window', Object.assign(new EventTarget(), { webkit: { messageHandlers: { nova: { postMessage } } } }));
  await import('./preload');
  return { bridge: window.electron, postMessage };
}

test('real iPad preload opens conversations without requiring desktop-only subscriptions', async () => {
  const { bridge } = await boot({});
  expect(messageCapabilities(bridge)).toEqual({ edit: true, speech: false });
  const tabs = new Map(SETTINGS_TAB_ORDER.map(key => [key, { key }]));
  const { config } = await bridge.enterprise.getConfig();
  expect(filterVisibleSettingsTabs(tabs, config?.ui).map(tab => tab.key)).toEqual([
    SettingsTabId.General, SettingsTabId.Appearance, SettingsTabId.Shortcuts,
    SettingsTabId.DataPrivacy, SettingsTabId.Help, SettingsTabId.About,
  ]);
  const preferences = { language: 'en', artifactAutoPreviewEnabled: true };
  await bridge.store.set('config', preferences);
  expect(await bridge.store.get('config')).toEqual(preferences);
  await bridge.store.remove('config');
  expect(await bridge.store.get('config')).toBeNull();
});

test('account restore, login, quota, model selection and logout use isolated native responses', async () => {
  const user = { userId: 17 };
  const { bridge } = await boot({
    restore: { success: false }, login: 'test', exchange: { success: true, user }, load: [],
    quota: { balance: 7 }, summary: { displayName: 'demo' }, pricing: { plans: [] },
    models: [{ id: 'supported', apiFormat: ApiFormat.OpenAI }, { id: 'preset', presetId: 'desktop' }],
    stop: true, logout: true, cancelLogin: true,
  });
  expect((await bridge.auth.getUser()).success).toBe(false);
  const callback = vi.fn();
  const unsubscribe = bridge.auth.onCallback(callback);
  await bridge.auth.login();
  expect(callback).toHaveBeenCalledWith({ code: 'test' });
  unsubscribe();
  expect((await bridge.auth.exchange('test')).user).toEqual(user);
  expect(await bridge.auth.getQuota()).toMatchObject({ quota: { balance: 7 } });
  expect(await bridge.auth.getProfileSummary()).toMatchObject({ data: { displayName: 'demo' } });
  expect(await bridge.auth.getPricingCatalog()).toMatchObject({ plans: [] });
  expect((await bridge.auth.getModels()).models).toHaveLength(1);
  expect((await bridge.auth.logout()).success).toBe(true);
  expect((await bridge.auth.getAccessState()).blocked).toBe(true);
  expect((await bridge.auth.cancelLogin()).success).toBe(true);
});

test('workspace selection dispatches preview and external opening through the real bridge', async () => {
  const path = '/Workspace/sample.pptx';
  const { bridge, postMessage } = await boot({
    listWorkspace: { success: true, entries: [{ path }] }, pickDocument: { success: true, path },
    shareDocument: true, openDocument: true, open: true,
  });
  const { documentActions, request } = await import('./native');
  const selected = vi.fn();
  const unsubscribe = documentActions.subscribe(selected);
  expect((await bridge.artifact.listWorkspaceDirectory({})).success).toBe(true);
  expect((await bridge.dialog.selectFile()).path).toBe(path);
  await bridge.shell.openPath(path);
  expect(selected).toHaveBeenCalledWith(path);
  unsubscribe();
  expect(await request('openDocument', { path })).toBe(true);
  expect(await request('shareDocument', path)).toBe(true);
  expect(postMessage).toHaveBeenCalledWith({ action: 'shareDocument', payload: path });
  expect((await bridge.shell.openExternal('https://example.org')).success).toBe(true);
});
