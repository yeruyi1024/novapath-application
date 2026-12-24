import { unzipSync } from 'fflate';
import { JSON_SCHEMA, load } from 'js-yaml';

import type { Skill } from '../types/skill';
import { builtins, exportIds, guidance } from './builtins';
import { channel } from './native';

const limit = 96 * 1024;
const descriptor = /^(?:[^/]+\/)?SKILL\.md$/i;

export function readSkill(bytes: Uint8Array, zip: boolean, id: string = crypto.randomUUID()): Skill {
  if (bytes.length > 4 * 1024 * 1024) throw new RangeError();
  if (zip) {
    let matches = 0;
    const entries = unzipSync(bytes, { filter: file => {
      if (!descriptor.test(file.name)) return false;
      if (++matches > 1 || file.originalSize > limit) throw new RangeError();
      return true;
    } });
    bytes = Object.values(entries)[0];
  }
  if (!bytes || bytes.length > limit) throw new RangeError();
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/\r\n/g, '\n');
  const parts = /^---\n([\s\S]+?)\n---\s*\n([\s\S]+)$/.exec(text);
  if (!parts || !parts[2].trim()) throw new Error('Invalid skill');
  const meta = load(parts[1], { schema: JSON_SCHEMA }) as Record<string, unknown>;
  if (typeof meta.name !== 'string' || !meta.name.trim() || meta.name.length > 100
    || typeof meta.description !== 'string' || !meta.description.trim() || meta['allowed-tools']) throw new Error('Invalid skill');
  return { id, name: meta.name.trim(), description: meta.description.trim(),
    prompt: parts[2].trim(), enabled: true, updatedAt: Date.now(), isOfficial: false,
    isBuiltIn: false, skillPath: '', userInvocable: true, modelInvocable: false };
}

const catalog = builtins(readSkill);
const changed = channel<void>();
let key = '';
let rows: Skill[] = [];

export function selectSkills(owner?: string) {
  key = owner ? 'ipad.skills.' + owner : '';
  rows = key ? [...catalog, ...JSON.parse(localStorage.getItem(key) ?? '[]')] : [];
  changed.emit();
}

function save(next: Skill[]) {
  if (!key) throw new Error('No active account');
  localStorage.setItem(key, JSON.stringify(next.filter(skill => !skill.isBuiltIn)));
  rows = next;
  changed.emit();
  return { success: true, skills: rows };
}

export async function importSkill(file: File) {
  const owner = key;
  if (file.size > 4 * 1024 * 1024) throw new RangeError();
  const skill = readSkill(new Uint8Array(await file.arrayBuffer()), /\.zip$/i.test(file.name));
  if (key !== owner || rows.some(row => row.name === skill.name)) throw new Error('Cannot import skill');
  save([...rows, skill]);
}

export const skills = {
  list: async () => {
    const { i18nService } = await import('../services/i18n');
    return { success: true, skills: rows.map(row => row.isBuiltIn
      ? { ...row, description: i18nService.t('ipadSkill_' + row.id) } : row) };
  },
  onChanged: changed.subscribe,
  setEnabled: async ({ id, enabled }: { id: string; enabled: boolean }) =>
    rows.some(row => row.id === id && !row.isBuiltIn)
      ? save(rows.map(row => row.id === id ? { ...row, enabled } : row)) : { success: false },
  delete: async (id: string) => rows.some(row => row.id === id && !row.isBuiltIn)
    ? save(rows.filter(row => row.id !== id)) : { success: false },
};

export function selectedSkills(ids: string[]) {
  const selected = rows.filter(skill => skill.enabled && ids.includes(skill.id));
  if (selected.length !== new Set(ids).size) return null;
  const prompts = selected.map(skill => '[' + skill.name + ']\n' + skill.prompt);
  if (selected.some(skill => exportIds.has(skill.id))) prompts.push(guidance);
  return prompts.join('\n\n');
}
