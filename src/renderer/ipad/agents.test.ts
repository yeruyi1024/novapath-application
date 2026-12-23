import { AgentId } from '@shared/agent/constants';
import { OpenClawProviderId } from '@shared/providers/constants';
import { describe, expect, test, vi } from 'vitest';

import { createAgentStore } from './agents';
import { completionBody, createSession } from './chat';

function setup() {
  const data = new Map<string, string>();
  const remove = vi.fn(async (_id: string) => true);
  const store = createAgentStore({
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
    removeItem: key => data.delete(key),
  }, remove);
  store.select({ userId: 1 });
  return { store, api: store.api, remove };
}

describe('iPad local agents', () => {
  test('isolates profiles and uses the selected instructions and model for new tasks', async () => {
    const { api, store } = setup();
    const model = OpenClawProviderId.NovapathServer + '/test';
    const agent = await api.create({ name: 'Editor', systemPrompt: 'draft', model });
    const id = agent!.id;
    await api.update(id, { systemPrompt: 'edit', pinned: true });
    store.select();
    expect(await api.get(id)).toBeNull();
    store.select({ userId: 2 });
    expect(await api.list()).toHaveLength(1);
    store.select({ userId: 1 });
    expect(await api.get(id)).toMatchObject({ name: 'Editor', pinned: true });
    const options = store.forSession({ agentId: id, prompt: 'test', systemPrompt: 'context' });
    expect(completionBody(createSession(options))).toEqual({
      model: 'test', stream: true, messages: [{ role: 'system', content: 'edit\n\ncontext' }],
    });
    expect(store.forSession({ prompt: 'test' }).systemPrompt).toBe('');
  });

  test('reorders agents and protects main and active tasks from deletion', async () => {
    const { api, remove } = setup();
    const a = await api.create({ name: 'A' });
    const b = await api.create({ name: 'B' });
    const ids = [b!.id, a!.id];
    expect((await api.reorder(ids)).map(row => row.id)).toEqual([...ids, AgentId.Main]);
    expect(await api.delete(AgentId.Main)).toBe(false);
    expect(remove).not.toHaveBeenCalled();
    remove.mockResolvedValueOnce(false);
    expect(await api.delete(a!.id)).toBe(false);
    expect(await api.get(a!.id)).toBeTruthy();
    expect(await api.delete(a!.id)).toBe(true);
    expect(await api.get(a!.id)).toBeNull();
    expect(await api.get(b!.id)).toBeTruthy();
  });
});
