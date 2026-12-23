import { CoworkSessionStatusValue } from '@shared/cowork/constants';
import { OpenClawProviderId } from '@shared/providers/constants';
import { afterEach, expect, test, vi } from 'vitest';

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
    await sessions.continueSession({ sessionId, prompt: 'Second' });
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
    await sessions.deleteSession(sessionId);
    expect(rows).toHaveLength(0);
  } finally {
    unsubscribe();
  }
});
