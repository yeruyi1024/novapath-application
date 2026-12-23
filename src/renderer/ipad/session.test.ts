import { CoworkSessionStatusValue, CoworkSubmissionReceiptState, desktopSubmissionMessageId } from '@shared/cowork/constants';
import { OpenClawProviderId } from '@shared/providers/constants';
import { afterEach, expect, test, vi } from 'vitest';

import { addMessage } from '../store/slices/coworkSlice';
import reducer, { beginFollowUp, FollowUpPhase, setFollowUpPhase } from '../store/slices/followUpSlice';
import type { CoworkSession } from '../types/cowork';
import { sessions, switchAccount } from './chat';

vi.mock('../services/i18n', () => ({ i18nService: { t: (key: string) => key } }));

afterEach(async () => {
  await switchAccount(false);
  vi.unstubAllGlobals();
});

test('drives desktop chat events, persists replies and isolates account history', async () => {
  let rows: CoworkSession[] = [];
  const prompts: unknown[] = [];
  const postMessage = async ({ action, payload }: { action: string; payload: CoworkSession[] }) => {
    switch (action) {
      case 'load': return structuredClone(rows);
      case 'save': rows = structuredClone(payload); return true;
      case 'chat': prompts.push(payload); return 'Test reply';
      default: throw new Error(action);
    }
  };
  vi.stubGlobal('window', { webkit: { messageHandlers: { nova: { postMessage } } } });
  await switchAccount(true);
  const completed = vi.fn();
  const unsubscribe = sessions.onStreamComplete(completed);
  try {
    const { session } = await sessions.startSession({ prompt: 'First', modelOverride: OpenClawProviderId.NovapathServer + '/sample' });
    expect(session?.status).toBe(CoworkSessionStatusValue.Running);
    const sessionId = session!.id;
    await vi.waitFor(() => expect(completed).toHaveBeenCalledTimes(1));
    const next = await sessions.getSession(sessionId);
    const submissionId = crypto.randomUUID();
    let state = reducer(undefined, beginFollowUp({
      sessionId, submissionId, createdAt: 1, phase: FollowUpPhase.Sending,
      draft: { text: 'Second', attachments: [], selectedTextSnippets: [], browserAnnotationBatches: [] },
    }));
    const offMessage = sessions.onStreamMessage(data => { state = reducer(state, addMessage(data)); });
    const offAccepted = sessions.onStreamSubmissionAccepted(({ requestId }) => {
      const id = desktopSubmissionMessageId(requestId);
      if (id) state = reducer(state, setFollowUpPhase({ sessionId, submissionId: id, phase: FollowUpPhase.Accepted }));
    });
    try {
      await sessions.continueSession({ sessionId, submissionId, prompt: 'Second' });
      expect(state[sessionId]).toBeUndefined();
      expect((await sessions.getSubmissionReceipt(sessionId, submissionId)).state).toBe(CoworkSubmissionReceiptState.Accepted);
    } finally {
      offMessage();
      offAccepted();
    }
    await vi.waitFor(() => expect(completed).toHaveBeenCalledTimes(2));
    expect(prompts[1]).toMatchObject({ model: 'sample', messages: [
      { role: 'user', content: 'First' }, { role: 'assistant', content: 'Test reply' },
      { role: 'user', content: 'Second' },
    ] });
    expect(next.session?.messages).toHaveLength(2);
    await switchAccount(false);
    expect((await sessions.listSessions({})).sessions).toHaveLength(0);
    await switchAccount(true);
    expect((await sessions.getSession(sessionId)).session?.messages).toHaveLength(4);
    await sessions.renameSession({ sessionId, title: 'Edited' });
    expect((await sessions.searchSessionContent({ query: 'second' })).results[0].session.title).toBe('Edited');
    await sessions.setSessionPinned({ sessionId, pinned: true });
    expect((await sessions.listFilteredSessions({ pinnedOnly: true })).sessions).toHaveLength(1);
    const firstReply = (await sessions.getSessionMessages({ sessionId, offset: 1, limit: 1 })).messages![0];
    const branch = await sessions.forkSession({ sessionId, forkedFromMessageId: firstReply.id });
    expect(branch.session?.messages).toHaveLength(2);
    expect(branch.session?.parentSessionId).toBe(sessionId);
    expect(branch.session?.messages[1].id).not.toBe(firstReply.id);
    expect((await sessions.getSessionSearchMessages({ sessionId, offset: 2 })).messages[0].absoluteMessageIndex).toBe(2);
    expect((await sessions.deleteSessions([sessionId, 'missing'])).success).toBe(false);
    expect(rows).toHaveLength(2);
    await sessions.deleteSessions([branch.session!.id, sessionId]);
    expect(rows).toHaveLength(0);
  } finally {
    unsubscribe();
  }
});

test('streams into one message, ignores stale deltas and saves the final reply once', async () => {
  const { chatDelta } = await import('./native');
  let rows: CoworkSession[] = [];
  const postMessage = async ({ action, payload }: { action: string; payload: unknown }) => {
    if (action === 'load') return rows;
    if (action === 'save') { rows = structuredClone(payload as CoworkSession[]); return true; }
    const { streamId, stream } = payload as { streamId: string; stream: boolean };
    expect(stream).toBe(true);
    chatDelta.emit({ streamId: 'stale', delta: 'ignore' });
    chatDelta.emit({ streamId, delta: '你' });
    chatDelta.emit({ streamId, delta: '好' });
    return '你好！';
  };
  vi.stubGlobal('window', { webkit: { messageHandlers: { nova: { postMessage } } } });
  await switchAccount(true);
  const updates: string[] = [];
  const offFirst = sessions.onStreamMessage(({ message }) => updates.push(message.content));
  const offUpdate = sessions.onStreamMessageUpdate(({ content }) => updates.push(content));
  try {
    await sessions.startSession({ prompt: 'hello', modelOverride: OpenClawProviderId.NovapathServer + '/sample' });
    await vi.waitFor(() => expect(rows[0]?.status).toBe(CoworkSessionStatusValue.Completed));
    expect(updates).toEqual(['你', '你好', '你好！']);
    expect(rows[0].messages).toHaveLength(2);
    expect(rows[0].messages[1]).toMatchObject({ content: '你好！', metadata: { isStreaming: false } });
  } finally {
    offFirst();
    offUpdate();
  }
});

test('stop keeps partial output, drops late data and allows another turn after an error', async () => {
  const { chatDelta } = await import('./native');
  let rows: CoworkSession[] = [];
  let stopped = false;
  let release: () => void = () => {};
  const started = vi.fn();
  const postMessage = async ({ action, payload }: { action: string; payload: unknown }) => {
    if (action === 'load') return [];
    if (action === 'save') { rows = structuredClone(payload as CoworkSession[]); return true; }
    if (action === 'stop') { stopped = true; release(); return true; }
    if (stopped) {
      if (started.mock.calls.length === 1) { started(); throw new Error('offline'); }
      return 'recovered';
    }
    const { streamId } = payload as { streamId: string };
    chatDelta.emit({ streamId, delta: 'partial' });
    started();
    await new Promise<void>(resolve => { release = resolve; });
    chatDelta.emit({ streamId, delta: 'late' });
    throw new Error('cancelled');
  };
  vi.stubGlobal('window', { webkit: { messageHandlers: { nova: { postMessage } } } });
  await switchAccount(true);
  const { session } = await sessions.startSession({ prompt: 'start', modelOverride: OpenClawProviderId.NovapathServer + '/sample' });
  const sessionId = session!.id;
  await vi.waitFor(() => expect(started).toHaveBeenCalled());
  expect((await sessions.stopSession(sessionId)).success).toBe(true);
  await vi.waitFor(() => expect(rows[0]?.status).toBe(CoworkSessionStatusValue.Completed));
  expect(rows[0].messages[1]).toMatchObject({ content: 'partial', metadata: { isStreaming: false } });
  await sessions.continueSession({ sessionId, prompt: 'fail' });
  await vi.waitFor(() => expect(rows[0]?.status).toBe(CoworkSessionStatusValue.Error));
  await sessions.continueSession({ sessionId, prompt: 'again' });
  await vi.waitFor(() => expect(rows[0]?.messages.slice(-1)[0]?.content).toBe('recovered'));
});

test('separates reasoning from answers, preserves quotes and measures the first meaningful delta', async () => {
  const { chatDelta } = await import('./native');
  let rows: CoworkSession[] = [];
  const prompts: string[] = [];
  let now = 100;
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
  const postMessage = async ({ action, payload }: { action: string; payload: unknown }) => {
    if (action === 'load') return rows;
    if (action === 'save') { rows = structuredClone(payload as CoworkSession[]); return true; }
    const { streamId } = payload as { streamId: string };
    prompts.push(JSON.stringify(payload));
    now += 50;
    chatDelta.emit({ streamId, delta: '', reasoning: 'test-marker' });
    now += 300;
    chatDelta.emit({ streamId, delta: '4', reasoning: '-suffix' });
    now += 100;
    return { text: '42', usage: { prompt_tokens: 20, completion_tokens: 10, prompt_tokens_details: { cached_tokens: 5 } } };
  };
  vi.stubGlobal('window', { webkit: { messageHandlers: { nova: { postMessage } } } });
  try {
    await switchAccount(true);
    await sessions.startSession({ prompt: 'calculate', modelOverride: OpenClawProviderId.NovapathServer + '/sample',
      selectedTextSnippets: [{ id: 'quote', text: '21 * 2', sourceMessageType: 'assistant', sourceMessageId: 'source', createdAt: 1 }] });
    await vi.waitFor(() => expect(rows[0]?.status).toBe(CoworkSessionStatusValue.Completed));
    const sessionId = rows[0].id;
    expect(prompts[0]).toContain('21 * 2');
    expect(rows[0].messages).toMatchObject([
      { content: 'calculate' },
      { content: 'test-marker-suffix', metadata: { isThinking: true, isStreaming: false } },
      { content: '42', metadata: { isStreaming: false } },
    ]);
    expect(new Set(rows[0].messages.map(m => m.id)).size).toBe(3);
    expect((await sessions.getContextUsage(sessionId)).usage).toMatchObject({
      sessionStats: { ttftMs: 50, decodeMs: 400, decodeTokens: 10 },
      tokenUsage: { uncachedInputTokens: 15, cacheReadTokens: 5, outputTokens: 10 },
    });
    expect((await sessions.searchSessionContent({ query: 'test-marker' })).results).toEqual([]);
    expect((await sessions.continueSession({ sessionId, prompt: 'calculate', retryMessageId: rows[0].messages[0].id })).success).toBe(false);
    await sessions.continueSession({ sessionId, prompt: 'next' });
    await vi.waitFor(() => expect(rows[0]?.status).toBe(CoworkSessionStatusValue.Completed));
    expect(prompts[1]).not.toContain('test-marker');
    expect(prompts[1]).toContain('21 * 2');
    expect((await sessions.getContextUsage(sessionId)).usage?.sessionStats?.turns).toBe(2);
  } finally {
    clock.mockRestore();
  }
});

test('editing preserves alternate histories across reloads and keeps inactive branches out of requests', async () => {
  let rows: CoworkSession[] = [];
  const prompts: string[] = [];
  const postMessage = async ({ action, payload }: { action: string; payload: unknown }) => {
    if (action === 'load') return structuredClone(rows);
    if (action === 'save') { rows = structuredClone(payload as CoworkSession[]); return true; }
    prompts.push(JSON.stringify(payload));
    return 'answer-' + prompts.length;
  };
  vi.stubGlobal('window', { webkit: { messageHandlers: { nova: { postMessage } } } });
  await switchAccount(true);
  const done = () => vi.waitFor(() => expect(rows[0]?.status).toBe(CoworkSessionStatusValue.Completed));
  await sessions.startSession({ prompt: 'original', modelOverride: OpenClawProviderId.NovapathServer + '/sample' });
  await done();
  const sessionId = rows[0].id;
  const messageId = rows[0].messages[0].id;
  await sessions.continueSession({ sessionId, prompt: 'follow-up' });
  await done();
  expect((await sessions.editMessage({ sessionId, messageId, prompt: 'changed' })).success).toBe(true);
  await done();
  expect(prompts[2]).not.toContain('original');
  expect(prompts[2]).not.toContain('follow-up');
  const changed = rows[0].messages[0];
  expect(changed.metadata?.messageVersion).toEqual({ index: 2, count: 2 });
  await switchAccount(false);
  await switchAccount(true);
  expect((await sessions.switchMessageVersion({ sessionId, messageId: changed.id, targetIndex: 1 })).messageId).toBe(messageId);
  expect(rows[0].messages.map(m => m.content)).toEqual(['original', 'answer-1', 'follow-up', 'answer-2']);
  expect((await sessions.getSessionMessageRailIndex(sessionId)).items).toHaveLength(4);
  expect((await sessions.switchMessageVersion({ sessionId, messageId, targetIndex: 2 })).success).toBe(true);
  expect(rows[0].messages.map(m => m.content)).toEqual(['changed', 'answer-3']);
  const branch = await sessions.forkSession({ sessionId });
  expect(branch.session?.messages[0].metadata?.messageVersion).toBeUndefined();
});
