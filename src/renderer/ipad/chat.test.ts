import { OpenClawProviderId } from '@shared/providers/constants';
import { describe, expect, test } from 'vitest';

import { completionBody, createSession, list } from './chat';

describe('iPad adapters for desktop sessions', () => {
  test('keeps system and conversation context and removes tool events', () => {
    const session = createSession({ prompt: 'a', modelOverride: OpenClawProviderId.NovapathServer + '/org/model', systemPrompt: 'guide' });
    session.messages.push(
      { type: 'user', content: 'hello', id: 'a', timestamp: 1 },
      { type: 'tool_result', content: 'private', id: 'b', timestamp: 2 },
      { type: 'assistant', content: 'hi', id: 'c', timestamp: 3 },
    );
    expect(completionBody(session)).toEqual({
      model: 'org/model', stream: true,
      messages: [{ role: 'system', content: 'guide' }, { role: 'user', content: 'hello' }, { role: 'assistant', content: 'hi' }],
    });
  });

  test('uses the original page for revisions while leaving the visible file card intact', () => {
    const session = createSession({ prompt: 'page', modelOverride: OpenClawProviderId.NovapathServer + '/sample' });
    const card = '[Page.html](file:///Workspace/Page.html)';
    const pageSource = '<html><body>12</body></html>';
    const reply = { type: 'assistant' as const, content: card, pageSource, id: 'page', timestamp: 1 };
    session.messages.push(reply, { type: 'user', content: 'change to 13', id: 'edit', timestamp: 2 });
    expect(completionBody(session)?.messages[0].content).toBe(pageSource);
    expect(session.messages[0].content).toBe(card);
  });

  test('never routes custom model requests through the subscription', () => {
    expect(completionBody(createSession({ prompt: 'a', modelOverride: 'custom/model' }))).toBeNull();
  });

  test('filters by agent and search before pagination', () => {
    const rows = ['one', 'two', 'three'].map(prompt => createSession({ prompt }));
    rows[0].agentId = 'other';
    expect(list(rows, { agentId: rows[1].agentId, searchQuery: 'T', limit: 1 }).hasMore).toBe(true);
    expect(list(rows, { agentId: rows[1].agentId, searchQuery: 'one' }).sessions).toHaveLength(0);
  });
});
