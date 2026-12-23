import { AgentId } from '@shared/agent/constants';
import { CoworkSessionStatusValue as Status } from '@shared/cowork/constants';
import { buildSearchSnippet } from '@shared/cowork/searchSnippet';
import type { CoworkSessionFilterQuery, CoworkSessionListOptions } from '@shared/cowork/sessionFilter';
import { OpenClawProviderId } from '@shared/providers/constants';

import type { OpenClawSessionPatch } from '../../common/openclawSession';
import type { CoworkContinueOptions, CoworkMessage, CoworkSession, CoworkStartOptions } from '../types/cowork';
import { channel, request } from './native';

const Role = { User: 'user', Assistant: 'assistant', System: 'system' } as const;
const modelPrefix = OpenClawProviderId.NovapathServer + '/';

export function createSession(options: CoworkStartOptions): CoworkSession {
  const now = Date.now();
  return {
    id: crypto.randomUUID(), title: options.title || options.prompt.slice(0, 50), status: Status.Idle,
    createdAt: now, updatedAt: now, agentId: options.agentId || AgentId.Main, pinned: false,
    claudeSessionId: null, scheduledTaskId: null, cwd: '', systemPrompt: options.systemPrompt ?? '',
    modelOverride: options.modelOverride ?? '', executionMode: 'local', activeSkillIds: [],
    messages: [], messagesOffset: 0, totalMessages: 0,
  };
}

export function completionBody(session: CoworkSession) {
  if (!session.modelOverride.startsWith(modelPrefix)) return null;
  const messages = session.messages.filter(message => message.type === Role.User || message.type === Role.Assistant)
    .map(({ type, content }) => ({ role: type, content }));
  return {
    model: session.modelOverride.slice(modelPrefix.length), stream: false,
    messages: session.systemPrompt ? [{ role: Role.System, content: session.systemPrompt }, ...messages] : messages,
  };
}

export function list(history: CoworkSession[], query: CoworkSessionListOptions & CoworkSessionFilterQuery = {}) {
  const { offset = 0, limit = history.length } = query;
  const rows = history.filter(item => (!query.agentId || item.agentId === query.agentId)
    && (!query.searchQuery || item.title.toLowerCase().includes(query.searchQuery.toLowerCase()))
    && (!query.statuses || query.statuses.includes(item.status))
    && (!query.sessionIds || query.sessionIds.includes(item.id))
    && (!query.pinnedOnly || item.pinned)
    && (!query.updatedSince || item.updatedAt >= query.updatedSince));
  rows.sort((a, b) => (query.pinnedFirst || query.pinnedOnly ? (b.pinOrder ?? 0) - (a.pinOrder ?? 0) : 0)
    || b.updatedAt - a.updatedAt);
  return { success: true, sessions: rows.slice(offset, offset + limit), hasMore: offset + limit < rows.length };
}

const changed = channel<undefined>();
const message = channel<{ sessionId: string; message: CoworkMessage }>();
const complete = channel<{ sessionId: string; claudeSessionId: null }>();
const failed = channel<{ sessionId: string; error: string }>();
const status = channel<{ sessionId: string; status: CoworkSession['status'] }>();
let history: CoworkSession[] = [];
let active: string | undefined;
let generation = 0;
let cancelled = false;

export async function switchAccount(authenticated: boolean) {
  const version = ++generation;
  history = [];
  active = undefined;
  if (authenticated) {
    const loaded = await request('load');
    if (version !== generation) return;
    history = loaded.filter(item => Array.isArray(item.messages) && item.modelOverride !== undefined)
      .map(item => item.status === Status.Running ? { ...item, status: Status.Error } : item);
  }
  changed.emit(undefined);
}

const find = (id: string) => history.find(item => item.id === id);
async function persist(next: CoworkSession[]) {
  const version = generation;
  await request('save', next);
  if (version !== generation) throw new Error('Account changed');
  history = next;
}
async function update(sessionId: string, patch: Partial<CoworkSession>) {
  const current = find(sessionId);
  if (!current || active) return { success: false };
  const session = { ...current, ...patch };
  await persist(history.map(item => item === current ? session : item));
  return { success: true, session, pinOrder: session.pinOrder };
}

async function run(session: CoworkSession, version: number) {
  const sessionId = session.id;
  const body = completionBody(session);
  try {
    if (!body || version !== generation || cancelled) return;
    const text = await request('chat', body);
    if (version !== generation || cancelled) return;
    const reply: CoworkMessage = { id: crypto.randomUUID(), type: Role.Assistant, content: text, timestamp: Date.now() };
    session = { ...session, messages: [...session.messages, reply], totalMessages: session.totalMessages + 1 };
    message.emit({ sessionId, message: reply });
  } catch {
    session = { ...session, status: Status.Error };
  } finally {
    if (version === generation) {
      const error = !cancelled && session.status === Status.Error;
      session = { ...session, updatedAt: Date.now(), status: error ? Status.Error : Status.Completed };
      history = history.map(item => item.id === sessionId ? session : item);
      active = undefined;
      if (error) {
        const { i18nService } = await import('../services/i18n');
        failed.emit({ sessionId, error: i18nService.t('coworkErrorModelServiceUnavailable') });
      } else complete.emit({ sessionId, claudeSessionId: null });
      if (version === generation) await request('save', history);
    }
  }
}

async function submit(current: CoworkSession | undefined, options: CoworkContinueOptions | (CoworkStartOptions & { submissionId?: string })) {
  const { i18nService } = await import('../services/i18n');
  if (active) return { success: false, error: i18nService.t('coworkSessionStillRunning') };
  if (!current || !completionBody(current)) return { success: false, error: i18nService.t('coworkErrorModelNotFound') };
  if (options.imageAttachments?.length || options.stagedAttachments?.length || options.mediaReferences?.length
    || options.activeSkillIds?.length || options.kitIds?.length) {
    return { success: false, error: i18nService.t('ipadUnsupportedTool') };
  }
  const user: CoworkMessage = {
    id: options.submissionId ?? crypto.randomUUID(), type: Role.User, content: options.prompt, timestamp: Date.now(),
  };
  const session = { ...current, status: Status.Running, messages: [...current.messages, user],
    updatedAt: user.timestamp, totalMessages: current.totalMessages + 1 };
  const sessionId = session.id;
  active = sessionId;
  cancelled = false;
  try {
    await persist([session, ...history.filter(item => item.id !== sessionId)]);
  } catch {
    active = undefined;
    return { success: false, error: i18nService.t('ipadSaveError') };
  }
  if ('sessionId' in options) {
    status.emit({ sessionId, status: Status.Running });
    message.emit({ sessionId, message: user });
  }
  // Let the desktop service replace its optimistic session before delivering events.
  const version = generation;
  setTimeout(() => {
    void run(session, version).catch(() => {
      window.dispatchEvent(new CustomEvent('app:showToast', { detail: i18nService.t('ipadSaveError') }));
    });
  }, 0);
  return { success: true, session };
}

export const sessions = {
  listSessions: async (query: CoworkSessionListOptions) => list(history, query),
  listFilteredSessions: async (query: CoworkSessionFilterQuery) => list(history, query),
  searchSessionContent: async ({ query, limit = 100, agentId }: { query: string; limit?: number; agentId?: string }) => {
    const results = list(history, { agentId }).sessions.flatMap(session => {
      const hits = session.messages.filter(item => (item.type === Role.User || item.type === Role.Assistant)
        && item.content.toLowerCase().includes(query.toLowerCase()));
      const hit = hits[hits.length - 1];
      if (!hit || (hit.type !== Role.User && hit.type !== Role.Assistant)) return [];
      return [{ session, match: {
        sessionId: session.id, messageId: hit.id, matchedAt: hit.timestamp,
        messageType: hit.type, matchCount: hits.length, ...buildSearchSnippet(hit.content, query),
      } }];
    });
    return { success: true, results: results.slice(0, limit) };
  },
  getSessionMessages: async ({ sessionId, offset = 0, limit }: { sessionId: string; offset?: number; limit: number }) => {
    const session = find(sessionId);
    return { success: Boolean(session), offset, total: session?.totalMessages,
      messages: session?.messages.slice(offset, offset + limit) };
  },
  getSessionSearchMessages: async ({ sessionId, offset = 0, limit = 100 }: { sessionId: string; offset?: number; limit?: number }) => {
    const session = find(sessionId);
    const rows = session?.messages.slice(offset, offset + limit) ?? [];
    return { success: Boolean(session), offset, nextOffset: offset + rows.length, total: session?.totalMessages,
      messages: rows.flatMap((item, index) => item.type === Role.User || item.type === Role.Assistant
        ? [{ ...item, type: item.type, absoluteMessageIndex: index + offset }] : []) };
  },
  getSession: async (id: string) => ({ success: Boolean(find(id)), session: find(id) }),
  startSession: (options: CoworkStartOptions) => submit(createSession(options), options),
  continueSession: (options: CoworkContinueOptions) => submit(find(options.sessionId), options),
  stopSession: async (id: string) => {
    if (active !== id) return { success: false };
    cancelled = true;
    await request('stop');
    return { success: true };
  },
  renameSession: ({ sessionId, title }: { sessionId: string; title: string }) => update(sessionId, { title }),
  setSessionPinned: ({ sessionId, pinned }: { sessionId: string; pinned: boolean }) =>
    update(sessionId, { pinned, pinOrder: pinned ? Date.now() : null }),
  deleteSession: async (id: string) => {
    if (active || !find(id)) return { success: false };
    await persist(history.filter(item => item.id !== id));
    return { success: true };
  },
  remoteManaged: async () => ({ success: true, remoteManaged: false }),
  listSubagentSessions: async () => ({ success: true, runs: [] }),
  onStreamMessage: message.subscribe, onStreamComplete: complete.subscribe,
  onStreamError: failed.subscribe, onStreamSessionStatus: status.subscribe, onSessionsChanged: changed.subscribe,
};

export function patch({ sessionId, patch }: { sessionId: string; patch: OpenClawSessionPatch }) {
  if (!patch.model?.startsWith(modelPrefix)) return Promise.resolve({ success: false });
  return update(sessionId, { modelOverride: patch.model });
}
