import type { CoworkMessageVersionSwitchRequest } from '@shared/cowork/messageEdit';

import type { CoworkContextUsage, CoworkMessage, CoworkSession } from '../types/cowork';

// The visible suffix lives only in session.messages. The other slots hold inactive branches.
interface VersionGroup {
  activeId: string;
  branches: (CoworkMessage[] | null)[];
}
export type LocalSession = CoworkSession & { awaitingSkillDetails?: boolean; usage?: CoworkContextUsage; versions?: VersionGroup[] };

function archive(session: LocalSession, index: number) {
  const head = session.messages[index];
  const versions = session.versions ?? [];
  const group = versions.find(entry => entry.activeId === head.id);
  const branches = group ? [...group.branches] : [null];
  const current = branches.indexOf(null);
  branches[current] = session.messages.slice(index);
  return { branches, others: versions.filter(entry => entry !== group) };
}

export function prepareEdit(session: LocalSession, index: number, id: string) {
  const { branches, others } = archive(session, index);
  branches.push(null);
  const versions = [...others, { activeId: id, branches }];
  const messageVersion = { index: branches.length, count: branches.length };
  return { base: { ...session, messages: session.messages.slice(0, index), versions }, messageVersion };
}

export function selectVersion(session: LocalSession, index: number, target: CoworkMessageVersionSwitchRequest['targetIndex']) {
  const { branches, others } = archive(session, index);
  const selected = branches[target - 1];
  if (!selected || !Number.isInteger(target)) return;
  const [head, ...rest] = selected;
  const messageVersion = { index: target, count: branches.length };
  const next = { ...head, metadata: { ...head.metadata, messageVersion } };
  branches[target - 1] = null;
  const versions = [...others, { activeId: head.id, branches }];
  const messages = [...session.messages.slice(0, index), next, ...rest];
  return { versions, messages, totalMessages: messages.length };
}
