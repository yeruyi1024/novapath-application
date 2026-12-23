import './layout.css';

import { AppUpdateStatus } from '@shared/appUpdate/constants';
import type { ListWorkspaceDirectoryRequest } from '@shared/artifactPreview/blankDocument';
import { AuthLoginFailureReason } from '@shared/auth/constants';
import { ApiFormat } from '@shared/providers/constants';

import { createAccessController } from './access';
import { createAgentStore } from './agents';
import { patch, removeAgentTasks, sessions, switchAccount } from './chat';
import { channel, chatDelta, documentActions, expired, request } from './native';
import { IPAD_PLATFORM } from './platform';

declare const __IPAD_VERSION__: string;

const subscribe = () => () => {};
const unavailable = async () => ({ success: false });
const store = {
  get: async (key: string) => JSON.parse(localStorage.getItem(key) ?? 'null'),
  set: async (key: string, value: unknown) => localStorage.setItem(key, JSON.stringify(value)),
  remove: async (key: string) => localStorage.removeItem(key),
};

const access = createAccessController(() => store.get('privacy_agreed'));
expired.subscribe(() => {
  agents.select();
  access.expire();
  void switchAccount(false);
});

window.addEventListener('nova-chat-delta', event => {
  const data = (event as CustomEvent).detail;
  if (typeof data?.streamId === 'string' && typeof data.delta === 'string') chatDelta.emit(data);
});

const callback = channel<{ code: string }>();
const disabled = { get: async () => ({ enabled: false }), set: unavailable };
const signedOut = async () => ({ loggedIn: false });
const ui = Object.fromEntries([
  'desktopCompanion', 'model', 'im', 'remoteDevices', 'browserWebAccess', 'coworkMemory',
  'email', 'plugins', 'experimental',
].map(tab => [`settings.${tab}`, 'hide']));

const agents = createAgentStore(localStorage, removeAgentTasks);
const bridge = {
  migrationV2: { getReport: async () => null }, kits: { listInstalled: async () => ({ success: true, installed: {} }) },
  platform: IPAD_PLATFORM,
  store,
  enterprise: { getConfig: async () => ({ success: true, config: { disableUpdate: true, ui } }) },
  appInfo: { getVersion: async () => __IPAD_VERSION__, relaunch: () => location.reload(), getSystemLocale: async () => navigator.language },
  appUpdate: { getState: async () => ({ status: AppUpdateStatus.Idle, info: null, progress: null }), onStateChanged: subscribe },
  window: { onStateChanged: subscribe },
  ipcRenderer: { on: subscribe },
  githubCopilot: { onTokenUpdated: subscribe },
  networkStatus: { send: () => {} },
  enterpriseAccount: { onContextInvalidated: subscribe },
  agents: agents.api,
  auth: {
    getAccessState: access.read,
    onAccessStateChanged: access.onChange,
    onSessionChanged: access.onSessionChanged,
    onCallback: callback.subscribe, onQuotaChanged: subscribe, onLifecycleEvent: subscribe,
    getPendingCallback: async () => null,
    getUser: async () => {
      const result = await request('restore');
      const authenticated = Boolean(result.success && result.user);
      agents.select(authenticated ? result.user : undefined);
      await switchAccount(authenticated);
      access.setAuthenticated(authenticated);
      return result;
    },
    login: async () => {
      const code = await request('login');
      if (!code) return { success: false, reason: AuthLoginFailureReason.Cancelled };
      callback.emit({ code });
      return { success: true };
    },
    exchange: async (code: string) => {
      const result = await request('exchange', code);
      const authenticated = Boolean(result.success && result.user);
      agents.select(authenticated ? result.user : undefined);
      await switchAccount(authenticated);
      access.setAuthenticated(authenticated);
      return result;
    },
    cancelLogin: async () => ({ success: await request('cancelLogin') }),
    logout: async () => {
      await request('stop');
      await request('logout');
      agents.select();
      access.logout();
      await switchAccount(false);
      return { success: true };
    },
    getQuota: async () => ({ success: true, quota: await request('quota') }),
    getProfileSummary: async () => ({ success: true, data: await request('summary') }),
    getPricingCatalog: async () => ({ ...await request('pricing'), success: true }),
    getModels: async () => ({
      success: true,
      models: (await request('models')).filter(row => !row.presetId && (!row.apiFormat || row.apiFormat === ApiFormat.OpenAI)),
    }),
  },
  openclaw: { session: { patch } },
  cowork: {
    ...sessions,
    startSession: (options: Parameters<typeof sessions.startSession>[0]) => sessions.startSession(agents.forSession(options)),
    getConfig: unavailable,
    onStreamPermission: subscribe, onStreamPermissionDismiss: subscribe,
  },
  artifact: {
    listWorkspaceDirectory: (options: ListWorkspaceDirectoryRequest) => request('listWorkspace', options),
  },
  dialog: { selectFile: () => request('pickDocument') },
  shell: {
    openExternal: async (url: string) => ({ success: await request('open', url) }),
    openPath: async (path: string) => {
      documentActions.emit(path);
      return { success: true };
    },
  },
  autoLaunch: disabled, quitConfirmation: disabled, preventSleep: disabled,
  openaiCodexOAuth: { status: signedOut }, xaiOAuth: { status: signedOut, onDeviceCode: subscribe },
  skills: { list: async () => ({ success: true, skills: [] }), onChanged: subscribe },
  library: { onChanged: subscribe },
  mcp: { onChanged: subscribe, onCliConnectProgress: subscribe, list: async () => ({ success: true, servers: [] }) },
  remote: { onChanged: subscribe },
  im: { onMessageReceived: subscribe, onStatusChange: subscribe },
};

if (!crypto.randomUUID) {
  Object.defineProperty(crypto, 'randomUUID', { value: () => {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
    return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
  } });
}
Object.defineProperty(window, 'electron', { value: bridge });
void import('../main');
