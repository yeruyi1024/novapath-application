import { AgentId } from '@shared/agent/constants';
import { CoworkForkMode, CoworkSessionStatusValue as Status, CoworkSubmissionReceiptState, desktopRequestId } from '@shared/cowork/constants';
import { buildIncreasedForkTitle } from '@shared/cowork/forkTitle';
import type { CoworkMessageEditRequest, CoworkMessageVersionInfo, CoworkMessageVersionSwitchRequest } from '@shared/cowork/messageEdit';
import { COWORK_RAIL_TOOLTIP_PREVIEW_MAX_LENGTH, getCoworkRailPreview } from '@shared/cowork/rail';
import { buildSearchSnippet } from '@shared/cowork/searchSnippet';
import { buildSelectedTextPromptSection, normalizeCoworkSelectedTextSnippets } from '@shared/cowork/selectedText';
import type { CoworkSessionFilterQuery, CoworkSessionListOptions } from '@shared/cowork/sessionFilter';
import { DshDeliveryOutcome } from '@shared/dshEngine/hostConstants';
import { MediaType } from '@shared/media/defaultPolicy';
import { OpenClawProviderId } from '@shared/providers/constants';
import { CoreSkillId } from '@shared/skills/constants';

import type { OpenClawSessionPatch } from '../../common/openclawSession';
import type { CoworkContextUsage, CoworkContinueOptions, CoworkMessage, CoworkSession, CoworkStartOptions } from '../types/cowork';
import { closeMediaDialog, confirmMedia, generateMedia, mediaIntent } from './media';
import { channel, chatDelta, request } from './native';
import { deliver, processImage } from './skillDelivery';
import { selectedSkills } from './skills';
import { recordTurn } from './telemetry';
import { type LocalSession, prepareEdit, selectVersion } from './versions';

const Role = { User: 'user', Assistant: 'assistant', System: 'system' } as const;
// Keep generated source for subsequent revisions without rendering the code instead of the file card.
type LocalMessage = CoworkMessage & { pageSource?: string };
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
  const messages = session.messages.filter(message => message.type === Role.User || (message.type === Role.Assistant && !message.metadata?.isThinking))
    .map(({ type, content, metadata, pageSource }: LocalMessage) => {
      if (type === Role.Assistant && pageSource) return { role: type, content: pageSource };
      const section = type === Role.User && buildSelectedTextPromptSection(metadata?.selectedTextSnippets);
      return { role: type, content: section ? section + '\n\n' + content : content };
    });
  return {
    model: session.modelOverride.slice(modelPrefix.length), stream: true,
    messages: session.systemPrompt ? [{ role: Role.System, content: session.systemPrompt }, ...messages] : messages,
  };
}

export function list(history: CoworkSession[], query: CoworkSessionListOptions & CoworkSessionFilterQuery = {}) {
  const { offset = 0, limit = history.length } = query;
  const rows = history.filter(item => (!query.agentId || item.agentId === query.agentId)
    && (!query.searchQuery || item.title.toLowerCase().includes(query.searchQuery.toLowerCase()))
    && (!query.statuses || query.statuses.includes(item.status))
    && (!query.sessionIds || query.sessionIds.includes(item.id))
    && (query.showScheduled !== false || !item.scheduledTaskId || item.pinned)
    && (!query.pinnedOnly || item.pinned)
    && (!query.updatedSince || item.updatedAt >= query.updatedSince));
  rows.sort((a, b) => (query.pinnedFirst || query.pinnedOnly ? (b.pinOrder ?? 0) - (a.pinOrder ?? 0) : 0)
    || b.updatedAt - a.updatedAt);
  return { success: true, sessions: rows.slice(offset, offset + limit), hasMore: offset + limit < rows.length };
}

const usageChanged = channel<{ usage: CoworkContextUsage }>();
const changed = channel<undefined>();
const message = channel<{ sessionId: string; message: CoworkMessage }>();
const messageUpdate = channel<{ sessionId: string; messageId: string; content: string; metadata: { isStreaming: boolean } }>();
const accepted = channel<{ sessionId: string; requestId: string }>();
const complete = channel<{ sessionId: string; claudeSessionId: null }>();
const failed = channel<{ sessionId: string; error: string }>();
const status = channel<{ sessionId: string; status: CoworkSession['status'] }>();
let history: LocalSession[] = [];
let active: string | undefined;
let generation = 0;
let cancelled = false;

export async function switchAccount(authenticated: boolean) {
  closeMediaDialog();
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
export async function removeAgentTasks(id: string) {
  if (active || id === AgentId.Main) return false;
  const remaining = history.filter(session => session.agentId !== id);
  if (remaining.length !== history.length) {
    await persist(remaining);
    changed.emit(undefined);
  }
  return true;
}

async function update(sessionId: string, patch: Partial<LocalSession>) {
  const current = find(sessionId);
  if (!current || active) return { success: false };
  const session = { ...current, ...patch };
  await persist(history.map(item => item === current ? session : item));
  return { success: true, session, pinOrder: session.pinOrder };
}

async function run(session: LocalSession, version: number, selection?: CoworkStartOptions['mediaSelection']) {
  const sessionId = session.id;
  const body = completionBody(session);
  const instructions = selectedSkills(session.activeSkillIds ?? []);
  if (body && instructions && body.messages.length) {
    const last = body.messages[body.messages.length - 1];
    last.content = instructions + '\n\n' + last.content;
  }
  const input = session.messages[session.messages.length - 1];
  const prompt = input.content;
  const images = input.metadata?.imageAttachments?.map(file => 'data:' + file.mimeType + ';base64,' + file.base64Data);
  const intent = !session.scheduledTaskId && !session.activeSkillIds.length && mediaIntent(prompt, selection);
  const streamId = crypto.randomUUID();
  const started = performance.now();
  let firstMs: number | undefined;
  let reply: LocalMessage | undefined;
  const publish = (content: string, isStreaming: boolean, thinking = false, pageSource?: string) => {
    const metadata = { isStreaming, ...(thinking && { isThinking: true }) };
    const first = !reply;
    const id = reply?.id ?? (thinking ? crypto.randomUUID() : streamId);
    reply = { id, type: Role.Assistant, content, timestamp: reply?.timestamp ?? Date.now(), metadata, ...(pageSource && { pageSource }) };
    const messages = [...(first ? session.messages : session.messages.slice(0, -1)), reply];
    session = { ...session, messages, totalMessages: messages.length };
    history = history.map(item => item.id === sessionId ? session : item);
    if (first) message.emit({ sessionId, message: reply });
    else messageUpdate.emit({ sessionId, messageId: id, content, metadata });
  };
  const finishThinking = () => {
    if (reply?.metadata?.isThinking) {
      publish(reply.content, false, true);
      reply = undefined;
    }
  };
  const unsubscribe = chatDelta.subscribe(event => {
    if (version !== generation || cancelled || event.streamId !== streamId) return;
    const reasoning = typeof event.reasoning === 'string' ? event.reasoning : '';
    if (!event.delta && !reasoning) return;
    firstMs ??= performance.now() - started;
    if (reasoning && (!reply || reply.metadata?.isThinking)) {
      publish((reply?.content ?? '') + reasoning, true, true);
    }
    if (event.delta) {
      finishThinking();
      publish((reply?.content ?? '') + event.delta, true);
    }
  });
  try {
    if (!body || version !== generation || cancelled) return;
    if (session.activeSkillIds.includes(CoreSkillId.ImageProcessing)) {
      const response = await processImage(session.messages[session.messages.length - 1].content);
      if (version === generation && !cancelled) publish(response, false);
      return;
    }
    if (intent) {
      const { i18nService } = await import('../services/i18n');
      const current = () => version === generation && !cancelled;
      if (!current()) return;
      const job = await confirmMedia(intent, prompt, selection, images?.[0]);
      if (!job || !current()) {
        if (version === generation) publish(i18nService.t('ipadMediaStopped'), false);
        return;
      }
      const label = i18nService.t(intent === MediaType.Video ? 'mediaGeneratingVideo' : 'mediaGeneratingImage');
      publish(label, true);
      let receipt = '';
      try {
        const files = await generateMedia(job, current, task => {
          receipt = String(task.taskId);
          publish(label + (task.progress ? ' ' + task.progress + '%' : ''), true);
        });
        if (version === generation) publish(files || i18nService.t('ipadMediaStopped'), false);
      } catch (error) {
        if (version === generation) {
          if (!cancelled) session = { ...session, status: Status.Error };
          const reason = error instanceof Error ? error.message.slice(0, 250) : '';
          publish([i18nService.t('ipadMediaError'), receipt, reason].filter(Boolean).join('\n\n'), false);
        }
      }
      return;
    }
    const messages = images?.length ? body.messages.map((entry, index) => index !== body.messages.length - 1 ? entry : {
      role: entry.role,
      content: [{ type: 'text', text: entry.content }, ...images.map(url => ({ type: 'image_url', image_url: { url } }))],
    }) : body.messages;
    const result = await request('chat', { ...body, messages, streamId });
    if (version !== generation || cancelled) return;
    const elapsed = performance.now() - started;
    finishThinking();
    const answer = typeof result === 'string' ? result : result.text;
    const output = await deliver(session.activeSkillIds, answer, () => version === generation && !cancelled);
    if (version !== generation || cancelled) return;
    session = { ...session, awaitingSkillDetails: session.activeSkillIds.includes(CoreSkillId.SkillCreator)
      && !answer.includes('---') };
    const page = session.activeSkillIds.includes(CoreSkillId.FrontendDesign) && !output.includes(answer);
    publish(output, false, false, page ? answer : undefined);
    const usage = recordTurn(sessionId, session.usage, elapsed, firstMs ?? elapsed,
      typeof result === 'string' ? undefined : result.usage);
    session = { ...session, usage };
    usageChanged.emit({ usage });
  } catch {
    session = { ...session, status: Status.Error };
  } finally {
    unsubscribe();
    if (version === generation) {
      if (reply?.metadata?.isStreaming) publish(reply.content, false, reply.metadata.isThinking);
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

async function submit(current: CoworkSession | undefined, options: CoworkContinueOptions | (CoworkStartOptions & { submissionId?: string }), messageVersion?: CoworkMessageVersionInfo, original?: CoworkSession) {
  const account = generation;
  const { i18nService } = await import('../services/i18n');
  if (account !== generation) return { success: false, error: i18nService.t('accountSessionChanged') };
  if ('sessionId' in options && current && find(options.sessionId) !== (original ?? current)) {
    return { success: false, error: i18nService.t('coworkEditChanged') };
  }
  if (active) return { success: false, error: i18nService.t('coworkSessionStillRunning') };
  if (!current || !completionBody(current)) return { success: false, error: i18nService.t('coworkErrorModelNotFound') };
  const explicit = options.runtimeSkillIds ?? options.activeSkillIds ?? [];
  const skillIds = !explicit.length && !messageVersion && (current as LocalSession).awaitingSkillDetails
    ? [CoreSkillId.SkillCreator] : explicit;
  if (skillIds.includes(CoreSkillId.ImageProcessing) && skillIds.length > 1) {
    return { success: false, error: i18nService.t('ipadImageOnly') };
  }
  const images = options.imageAttachments ?? [];
  if (images.length > 1 && mediaIntent(options.prompt, options.mediaSelection)) {
    return { success: false, error: i18nService.t('ipadSingleReference') };
  }
  if (images.some(file => !/^image\/(png|jpeg|webp)$/.test(file.mimeType)) || options.stagedAttachments?.length
    || (options.mediaReferences?.length && !images.length)
    || options.kitIds?.length || selectedSkills(skillIds) === null) {
    return { success: false, error: i18nService.t('ipadUnsupportedTool') };
  }
  const snippets = normalizeCoworkSelectedTextSnippets(options.selectedTextSnippets);
  if (!snippets.success) return { success: false, error: i18nService.t('coworkSelectedTextInvalid') };
  const retry = 'retryMessageId' in options ? options.retryMessageId : undefined;
  const last = current.messages[current.messages.length - 1];
  if (retry && (last?.id !== retry || last.type !== Role.User || last.metadata?.dshDelivery !== DshDeliveryOutcome.Unsent)) {
    return { success: false, error: i18nService.t('coworkQuestionSubmitFailed') };
  }
  const id = retry ?? options.submissionId ?? crypto.randomUUID();
  const requestId = desktopRequestId(id);
  const user: CoworkMessage = retry && last ? { ...last, metadata: { ...last.metadata, dshDelivery: null } } : {
    id, type: Role.User, content: options.prompt, timestamp: Date.now(), metadata: { requestId, ...(images.length && { imageAttachments: images }), skillIds: options.activeSkillIds, ...(messageVersion && { messageVersion }), ...(snippets.snippets.length && { selectedTextSnippets: snippets.snippets }) },
  };
  const messages = [...(retry ? current.messages.slice(0, -1) : current.messages), user];
  const session = { ...current, awaitingSkillDetails: false, activeSkillIds: skillIds, status: Status.Running, messages, updatedAt: Date.now(), totalMessages: messages.length };
  const sessionId = session.id;
  active = sessionId;
  cancelled = false;
  try {
    await persist([session, ...history.filter(item => item.id !== sessionId)]);
  } catch {
    active = undefined;
    return { success: false, error: i18nService.t('ipadSaveError') };
  }
  if ('sessionId' in options && !messageVersion) {
    status.emit({ sessionId, status: Status.Running });
    message.emit({ sessionId, message: user });
    accepted.emit({ sessionId, requestId });
  }
  // Let the desktop service replace its optimistic session before delivering events.
  const version = generation;
  setTimeout(() => {
    void run(session, version, options.mediaSelection).catch(() => {
      window.dispatchEvent(new CustomEvent('app:showToast', { detail: i18nService.t('ipadSaveError') }));
    });
  }, 0);
  return { success: true, session };
}

async function deleteSessions(ids: string[]) {
  const selected = new Set(ids);
  if (active || !selected.size || ids.some(id => !find(id))) return { success: false };
  await persist(history.filter(session => !selected.has(session.id)));
  return { success: true };
}

function editable(sessionId: string, messageId: string) {
  const session = find(sessionId);
  if (!session || active) return;
  const index = session.messages.findIndex(item => item.id === messageId && item.type === Role.User);
  const original = session.messages[index];
  if (!original || original.metadata?.imageAttachments?.length) return;
  return { session, index, original };
}

export const chatBusy = () => Boolean(active);
export const startScheduled = (taskId: string, options: CoworkStartOptions) =>
  submit({ ...createSession(options), scheduledTaskId: taskId }, options);
export async function removeScheduled(taskId: string) {
  const ids = history.filter(row => row.scheduledTaskId === taskId && !row.pinned
    && !history.some(child => child.parentSessionId === row.id)).map(row => row.id);
  if (!ids.length) return true;
  const result = await deleteSessions(ids);
  if (result.success) changed.emit(undefined);
  return result.success;
}

export const sessions = {
  // Native saves are atomic, so no intermediate rewind operation needs recovery.
  getMessageEdit: async (sessionId: string) => ({ success: Boolean(find(sessionId)) }),
  recoverMessageEdit: async () => ({ success: false }),
  checkMessageEdit: async ({ sessionId, messageId }: Pick<CoworkMessageEditRequest, 'sessionId' | 'messageId'>) => {
    const { i18nService } = await import('../services/i18n');
    return editable(sessionId, messageId) ? { success: true }
      : { success: false, error: i18nService.t(active ? 'coworkEditBusy' : 'coworkEditUnsupported') };
  },
  editMessage: async ({ sessionId, messageId, prompt }: CoworkMessageEditRequest) => {
    const { i18nService } = await import('../services/i18n');
    const source = editable(sessionId, messageId);
    if (!source) return { success: false, error: i18nService.t(active ? 'coworkEditBusy' : 'coworkEditChanged') };
    if (!prompt.trim()) return { success: false, error: i18nService.t('coworkEditEmpty') };
    const submissionId = crypto.randomUUID();
    const { base, messageVersion } = prepareEdit(source.session, source.index, submissionId);
    return submit(base, { sessionId, submissionId, prompt,
      activeSkillIds: source.original.metadata?.skillIds, selectedTextSnippets: source.original.metadata?.selectedTextSnippets }, messageVersion, source.session);
  },
  switchMessageVersion: async ({ sessionId, messageId, targetIndex }: CoworkMessageVersionSwitchRequest) => {
    const source = editable(sessionId, messageId);
    const next = source && selectVersion(source.session, source.index, targetIndex);
    if (!source || !next) return { success: false };
    const result = await update(sessionId, { ...next, awaitingSkillDetails: false, updatedAt: Date.now(), status: Status.Completed });
    return { success: result.success, messageId: next.messages[source.index].id };
  },
  getSessionMessageRailIndex: async (sessionId: string) => {
    const session = find(sessionId);
    const items = session?.messages.flatMap((item, messageOffset) => {
      if ((item.type !== Role.User && item.type !== Role.Assistant) || item.metadata?.isThinking || !item.content.trim()) return [];
      return [{ messageId: item.id, type: item.type, sequence: null, messageOffset, timestamp: item.timestamp,
        preview: getCoworkRailPreview(item.content.slice(0, 2000), item.content.slice(0, 50), COWORK_RAIL_TOOLTIP_PREVIEW_MAX_LENGTH),
        contentLen: item.content.length }];
    });
    return { success: Boolean(session), items };
  },
  getContextUsage: async (sessionId: string) => ({ success: Boolean(find(sessionId)), usage: find(sessionId)?.usage ?? null }),
  onStreamContextUsage: usageChanged.subscribe,
  onStreamMessageUpdate: messageUpdate.subscribe,
  onStreamSubmissionAccepted: accepted.subscribe,
  getSubmissionReceipt: async (sessionId: string, submissionId: string) => {
    const message = find(sessionId)?.messages.find(item => item.type === Role.User && item.id === submissionId);
    return { state: message ? CoworkSubmissionReceiptState.Accepted : CoworkSubmissionReceiptState.Missing, message };
  },
  forkSession: async ({ sessionId, forkedFromMessageId, title }: Parameters<Window['electron']['cowork']['forkSession']>[0]) => {
    const parent = find(sessionId);
    if (!parent || active) return { success: false };
    const end = forkedFromMessageId
      ? parent.messages.findIndex(item => item.id === forkedFromMessageId) + 1 : parent.messages.length;
    if (!end) return { success: false };
    const now = Date.now();
    const session: CoworkSession = {
      ...createSession({ prompt: '', agentId: parent.agentId, systemPrompt: parent.systemPrompt,
        modelOverride: parent.modelOverride, title: title?.trim() || buildIncreasedForkTitle(parent.title, new Set(history.map(s => s.title))) }),
      parentSessionId: parent.id, parentSessionTitle: parent.title, parentSessionAgentId: parent.agentId,
      forkedFromMessageId, forkedAt: now, forkMode: CoworkForkMode.Conversation, status: Status.Completed,
      messages: parent.messages.slice(0, end).map(item => ({
        ...item, id: crypto.randomUUID(), metadata: item.metadata && { ...item.metadata, messageVersion: undefined },
      })), totalMessages: end,
    };
    await persist([session, ...history]);
    return { success: true, session };
  },
  listSessions: async (query: CoworkSessionListOptions) => list(history, query),
  listFilteredSessions: async (query: CoworkSessionFilterQuery) => list(history, query),
  searchSessionContent: async ({ query, limit = 100, agentId }: { query: string; limit?: number; agentId?: string }) => {
    const results = list(history, { agentId }).sessions.flatMap(session => {
      const hits = session.messages.filter(item => (item.type === Role.User || (item.type === Role.Assistant && !item.metadata?.isThinking))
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
      messages: rows.flatMap((item, index) => item.type === Role.User || (item.type === Role.Assistant && !item.metadata?.isThinking)
        ? [{ ...item, type: item.type, absoluteMessageIndex: index + offset }] : []) };
  },
  getSession: async (id: string) => ({ success: Boolean(find(id)), session: find(id) }),
  startSession: (options: CoworkStartOptions) => submit(createSession(options), options),
  continueSession: (options: CoworkContinueOptions) => submit(find(options.sessionId), options),
  stopSession: async (id: string) => {
    if (active !== id) return { success: false };
    cancelled = true;
    closeMediaDialog();
    await request('stop');
    return { success: true };
  },
  renameSession: ({ sessionId, title }: { sessionId: string; title: string }) => update(sessionId, { title }),
  setSessionPinned: ({ sessionId, pinned }: { sessionId: string; pinned: boolean }) =>
    update(sessionId, { pinned, pinOrder: pinned ? Date.now() : null }),
  deleteSession: (id: string) => deleteSessions([id]),
  deleteSessions,
  remoteManaged: async () => ({ success: true, remoteManaged: false }),
  listSubagentSessions: async () => ({ success: true, runs: [] }),
  onStreamMessage: message.subscribe, onStreamComplete: complete.subscribe,
  onStreamError: failed.subscribe, onStreamSessionStatus: status.subscribe, onSessionsChanged: changed.subscribe,
};

export function patch({ sessionId, patch }: { sessionId: string; patch: OpenClawSessionPatch }) {
  if (!patch.model?.startsWith(modelPrefix)) return Promise.resolve({ success: false });
  return update(sessionId, { modelOverride: patch.model });
}
