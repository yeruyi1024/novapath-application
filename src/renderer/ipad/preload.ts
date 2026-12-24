import './layout.css';

import { AppUpdateStatus } from '@shared/appUpdate/constants';
import type { ListWorkspaceDirectoryRequest } from '@shared/artifactPreview/blankDocument';
import { type AccountOwnerUser, createAccountOwnerKey, resolveAccountOwnerUserId } from '@shared/auth/accountOwner';
import { AuthLoginFailureReason } from '@shared/auth/constants';
import { emptyImageCreationCatalog } from '@shared/imageCreation/constants';
import { ApiFormat } from '@shared/providers/constants';

import { PayloadKind } from '../../scheduledTask/constants';
import { createAccessController } from './access';
import { createAgentStore } from './agents';
import { chatBusy, patch, removeAgentTasks, removeScheduled, sessions, startScheduled, switchAccount } from './chat';
import { importDocument, library, selectLibrary } from './library';
import { cancelTask, media, selectMedia } from './media';
import { channel, chatDelta, documentActions, expired, request } from './native';
import { IPAD_PLATFORM } from './platform';
import { createSchedules } from './schedules';
import { selectSkills, skills } from './skills';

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
  selectOwner();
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
let ready = false;
const schedules = createSchedules(localStorage, {
  busy: () => !ready || chatBusy(),
  start: async task => {
    if (task.payload.kind !== PayloadKind.AgentTurn) return {};
    const result = await startScheduled(task.id, agents.forSession({ title: task.name, agentId: task.agentId ?? undefined,
      prompt: task.payload.message, modelOverride: task.payload.model }));
    return { sessionId: result.session?.id, error: result.error };
  },
  stop: sessions.stopSession,
  remove: removeScheduled,
});
function selectOwner(user?: AccountOwnerUser) {
  const owner = resolveAccountOwnerUserId(user) ?? undefined;
  ready = false;
  agents.select(user);
  selectMedia(createAccountOwnerKey({ user }));
  selectSkills(owner);
  selectLibrary(owner);
  schedules.select(owner);
}
sessions.onStreamComplete(async ({ sessionId }) => {
  const { session } = await sessions.getSession(sessionId);
  const last = session?.messages[session.messages.length - 1];
  schedules.finish(sessionId, last?.metadata?.isThinking ? undefined : last?.content);
});
sessions.onStreamError(({ sessionId, error }) => schedules.finish(sessionId, undefined, error));
if (typeof document !== 'undefined') {
  const tick = async () => {
    if (document.hidden || (await access.read()).blocked) return;
    await schedules.tick()?.catch(() => {
      void import('../services/i18n').then(({ i18nService }) => window.dispatchEvent(
        new CustomEvent('app:showToast', { detail: i18nService.t('ipadSaveError') })));
    });
  };
  document.addEventListener('visibilitychange', tick);
  window.setInterval(tick, 5000);
}
const bridge = {
  media, imageCreation: { getCatalog: async () => emptyImageCreationCatalog() },
  scheduledTasks: schedules.api, skills, library,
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
      selectOwner(authenticated ? result.user : undefined);
      await switchAccount(authenticated);
      ready = authenticated;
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
      selectOwner(authenticated ? result.user : undefined);
      await switchAccount(authenticated);
      ready = authenticated;
      access.setAuthenticated(authenticated);
      return result;
    },
    cancelLogin: async () => ({ success: await request('cancelLogin') }),
    logout: async () => {
      ready = false;
      await request('stop');
      await request('logout');
      selectOwner();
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
    ...sessions, cancelMediaTask: cancelTask,
    startSession: (options: Parameters<typeof sessions.startSession>[0]) => sessions.startSession(agents.forSession(options)),
    getConfig: unavailable,
    onStreamPermission: subscribe, onStreamPermissionDismiss: subscribe,
  },
  artifact: {
    listWorkspaceDirectory: (options: ListWorkspaceDirectoryRequest) => request('listWorkspace', options),
  },
  dialog: { selectFile: importDocument },
  shell: {
    openExternal: async (url: string) => ({ success: await request('open', url) }),
    openPath: async (path: string) => {
      documentActions.emit(path);
      return { success: true };
    },
  },
  autoLaunch: disabled, quitConfirmation: disabled, preventSleep: disabled,
  openaiCodexOAuth: { status: signedOut }, xaiOAuth: { status: signedOut, onDeviceCode: subscribe },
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
