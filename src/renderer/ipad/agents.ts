import { AgentId, AgentSource } from '@shared/agent/constants';
import { type AccountOwnerUser, resolveAccountOwnerUserId } from '@shared/auth/accountOwner';

import type { Agent, CreateAgentRequest, UpdateAgentRequest } from '../types/agent';
import type { CoworkStartOptions } from '../types/cowork';

function newAgent(id: string, input: CreateAgentRequest): Agent {
  const now = Date.now();
  return {
    id, name: input.name.trim(), source: AgentSource.Custom, enabled: true, isDefault: id === AgentId.Main,
    workingDirectory: '', skillIds: [], subagentAllowAgentIds: [], model: input.model ?? '',
    icon: input.icon ?? '', description: input.description ?? '', systemPrompt: input.systemPrompt ?? '',
    identity: input.identity ?? '', thinkingLevel: input.thinkingLevel ?? '', pinned: false,
    presetId: '', createdAt: now, updatedAt: now,
  };
}

export function createAgentStore(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>, removeTasks: (id: string) => Promise<boolean>) {
  const main = newAgent(AgentId.Main, { name: 'NovaPath' });
  let key = '';
  let rows = [main];
  const save = (next: Agent[]) => {
    if (!key) throw new Error('No active account');
    storage.setItem(key, JSON.stringify(next));
    rows = next;
  };
  const find = (id: string) => rows.find(item => item.id === id);
  return {
    select(user?: AccountOwnerUser) {
      const owner = resolveAccountOwnerUserId(user);
      key = owner ? 'ipad.agents.' + owner : '';
      rows = [main];
      if (!key) return;
      const raw = storage.getItem(key);
      if (raw) {
        const saved: Agent[] = JSON.parse(raw);
        if (Array.isArray(saved) && saved.some(item => item.id === AgentId.Main)) rows = saved;
      } else {
        const legacy = JSON.parse(storage.getItem('ipad.mainAgent') ?? 'null');
        if (legacy?.id === AgentId.Main) {
          save([legacy]);
          storage.removeItem('ipad.mainAgent');
        }
      }
    },
    forSession(options: CoworkStartOptions) {
      const agent = find(options.agentId || AgentId.Main);
      const systemPrompt = [agent?.identity, agent?.systemPrompt, options.systemPrompt].filter(Boolean).join('\n\n');
      return { ...options, systemPrompt, modelOverride: options.modelOverride || agent?.model };
    },
    api: {
      list: async () => rows,
      get: async (id: string) => find(id) ?? null,
      create: async (input: CreateAgentRequest) => {
        if (!input.name.trim() || input.workingDirectory || input.skillIds?.length) return null;
        const agent = newAgent(crypto.randomUUID(), input);
        save([...rows, agent]);
        return agent;
      },
      update: async (id: string, changes: UpdateAgentRequest) => {
        const old = find(id);
        if (!old || changes.workingDirectory || changes.skillIds?.length || changes.name?.trim() === '') return null;
        const updated = { ...old, ...changes, updatedAt: Date.now() };
        if (changes.pinned !== undefined) updated.pinOrder = changes.pinned ? updated.updatedAt : null;
        save(rows.map(item => item === old ? updated : item));
        return updated;
      },
      reorder: async (ids: string[]) => {
        const order = new Map(ids.map((id, index) => [id, index]));
        const sorted = [...rows].sort((a, b) => (order.get(a.id) ?? ids.length) - (order.get(b.id) ?? ids.length));
        save(sorted.map((item, sortOrder) => ({ ...item, sortOrder })));
        return rows;
      },
      delete: async (id: string) => {
        const owner = key;
        if (id === AgentId.Main || !find(id) || !await removeTasks(id) || key !== owner) return false;
        save(rows.filter(item => item.id !== id));
        return true;
      },
    },
  };
}
