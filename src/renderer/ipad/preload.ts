import './layout.css';

import { AgentId, AgentSource } from '@shared/agent/constants';
import { AppUpdateStatus } from '@shared/appUpdate/constants';
import { AuthLoginFailureReason } from '@shared/auth/constants';
import { ApiFormat } from '@shared/providers/constants';

import type { Agent, UpdateAgentRequest } from '../types/agent';
import { createAccessController } from './access';
import { patch, sessions, switchAccount } from './chat';
import { channel, expired, request } from './native';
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
  access.expire();
  void switchAccount(false);
});

const callback = channel<{ code: string }>();
const disabled = { get: async () => ({ enabled: false }), set: unavailable };
const signedOut = async () => ({ loggedIn: false });
const ui = Object.fromEntries([
  'desktopCompanion', 'model', 'im', 'remoteDevices', 'browserWebAccess', 'coworkMemory',
  'email', 'plugins', 'experimental', 'shortcuts',
].map(tab => [`settings.${tab}`, 'hide']));

const agentKey = 'ipad.mainAgent';
let agent: Agent = {
  id: AgentId.Main, source: AgentSource.Custom, name: 'NovaPath', enabled: true, isDefault: true,
  workingDirectory: '', skillIds: [], subagentAllowAgentIds: [], model: '', icon: '', description: '',
  systemPrompt: '', identity: '', thinkingLevel: '', pinned: false, presetId: '', createdAt: Date.now(), updatedAt: Date.now(),
};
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
  agents: {
    list: async () => [agent],
    update: async (id: string, changes: UpdateAgentRequest) => {
      if (id !== agent.id || changes.workingDirectory || changes.skillIds?.length) return null;
      agent = { ...agent, ...changes, updatedAt: Date.now() };
      await store.set(agentKey, agent);
      return agent;
    },
  },
  auth: {
    getAccessState: access.read,
    onAccessStateChanged: access.onChange,
    onSessionChanged: access.onSessionChanged,
    onCallback: callback.subscribe, onQuotaChanged: subscribe, onLifecycleEvent: subscribe,
    getPendingCallback: async () => null,
    getUser: async () => {
      const result = await request('restore');
      const authenticated = Boolean(result.success && result.user);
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
      await switchAccount(authenticated);
      access.setAuthenticated(authenticated);
      return result;
    },
    cancelLogin: async () => ({ success: await request('cancelLogin') }),
    logout: async () => {
      await request('stop');
      await request('logout');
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
    ...sessions, getConfig: unavailable,
    onStreamMessageUpdate: subscribe, onStreamPermission: subscribe, onStreamPermissionDismiss: subscribe,
  },
  shell: { openExternal: async (url: string) => ({ success: await request('open', url) }) },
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
async function boot() {
  const saved = await store.get(agentKey).catch(() => null);
  if (saved?.id === AgentId.Main) agent = saved;
  await import('../main');
}
void boot();
