import { CoworkSessionStatusValue } from '@shared/cowork/constants';
import { CoworkSteerStatus } from '@shared/cowork/steer';
import { OpenClawProviderId } from '@shared/providers/constants';
import { expect, test, vi } from 'vitest';

import { CoworkQueuedFollowUpCoordinator } from '../services/coworkQueuedFollowUpCoordinator';
import type { AppDispatch, RootState } from '../store';
import coworkReducer, { addPendingSteer, setCurrentSession, updateSessionStatus } from '../store/slices/coworkSlice';
import type { CoworkSession } from '../types/cowork';
import { sessions, switchAccount } from './chat';
import { chatDelta } from './native';

test('drains two queued iPad prompts after a slow stream and persists each turn once', async () => {
  let rows: CoworkSession[] = [];
  let release = () => {};
  let requests = 0;
  const postMessage = async ({ action, payload }: { action: string; payload: unknown }) => {
    if (action === 'load') return [];
    if (action === 'save') { rows = structuredClone(payload as CoworkSession[]); return true; }
    if (action !== 'chat') throw new Error(action);
    requests += 1;
    if (requests === 1) {
      const { streamId } = payload as { streamId: string };
      chatDelta.emit({ streamId, delta: '4' });
      await new Promise<void>(resolve => { release = resolve; });
      return '42';
    }
    return requests === 2 ? '50' : '56';
  };
  vi.stubGlobal('window', { webkit: { messageHandlers: { nova: { postMessage } } } });
  let cowork = coworkReducer(undefined, { type: 'init' });
  const auth = { ownerAccountKey: 'personal:1', accountGeneration: 1, isLoggedIn: true };
  const dispatch = ((action: Parameters<typeof coworkReducer>[1]) => {
    cowork = coworkReducer(cowork, action);
    return action;
  }) as AppDispatch;
  const coordinator = new CoworkQueuedFollowUpCoordinator({
    dispatch, getState: () => ({ auth, cowork }) as RootState,
    continueSession: async options => (await sessions.continueSession(options)).success,
    submitSteer: vi.fn(), log: vi.fn(),
  });
  const offStatus = sessions.onStreamSessionStatus(event => {
    dispatch(updateSessionStatus(event));
    coordinator.handleSessionRunning(event.sessionId, true);
  });
  const offComplete = sessions.onStreamComplete(({ sessionId }) => {
    dispatch(updateSessionStatus({ sessionId, status: CoworkSessionStatusValue.Completed }));
    coordinator.handleSessionCompleted(sessionId);
  });
  try {
    await switchAccount(true);
    const { session } = await sessions.startSession({ prompt: '17+25', modelOverride: OpenClawProviderId.NovapathServer + '/test' });
    const sessionId = session!.id;
    dispatch(setCurrentSession(session!));
    await vi.waitFor(() => expect(requests).toBe(1));
    for (const text of ['42+8', '50+6']) {
      dispatch(addPendingSteer({ ...auth, id: crypto.randomUUID(), sessionId, text, status: CoworkSteerStatus.Pending,
        createdAt: Date.now(), updatedAt: Date.now() }));
    }
    expect(cowork.pendingSteers[sessionId]).toHaveLength(2);
    release();
    await vi.waitFor(() => expect(rows[0].messages).toHaveLength(6));
    expect(rows[0].messages.map(message => message.content)).toEqual(['17+25', '42', '42+8', '50', '50+6', '56']);
    expect(cowork.pendingSteers[sessionId]).toBeUndefined();
    expect(requests).toBe(3);
  } finally {
    release();
    offComplete();
    offStatus();
    await switchAccount(false);
    vi.unstubAllGlobals();
  }
});
