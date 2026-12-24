import { SERVER_CONFIG } from '@shared/config/server';
import { agentTaskPath, fetchAgentMedia, isAgentContent } from '@shared/media/agentMedia';
import { MediaTaskStatus, TERMINAL_MEDIA_TASK_STATUSES } from '@shared/media/constants';
import {
  mediaPreferenceKey, type MediaSelection, MediaType, migrateMediaPreferences, parseMediaPreference, resolveMediaPreferences,
} from '@shared/media/defaultPolicy';

import type { MediaModel, MediaTaskStatus as Task } from '../types/mediaGeneration';
import { channel, request } from './native';
import { link } from './skillDelivery';

// The iPad build embeds just the selected environment in both config slots.
const server = SERVER_CONFIG.production.apiBaseUrl;
const tasks = '/api/media/v2/tasks';
const post = 'POST';
let owner: string | null = null;
export function selectMedia(value: string | null) {
  owner = value;
}

async function transport(url: string, init: RequestInit = {}) {
  if (!url.startsWith(server + '/')) throw new Error('Invalid media service');
  const payload: Record<string, string> = { path: url.slice(server.length) };
  if (init.method === post) {
    const message = new Request(url, { ...init, body: init.body ?? '{}' });
    const { base64 } = await import('./exports');
    payload.body = base64(new Uint8Array(await message.arrayBuffer()));
    payload.contentType = message.headers.get('Content-Type') ?? 'application/json';
    payload.key = message.headers.get('Idempotency-Key') ?? crypto.randomUUID();
  }
  const { status, data } = await request('media', payload);
  return Response.json(data, { status });
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetchAgentMedia(transport, server, server + path, init);
  const body = await response.json();
  if (!response.ok || body.code !== 0 || !body.data) throw new Error(body.message || 'Media unavailable');
  return body.data;
}

function preferences(key: string) {
  return migrateMediaPreferences(JSON.parse(localStorage.getItem(mediaPreferenceKey(key)) ?? 'null'), null);
}

export const media: Window['electron']['media'] = {
  async getPreferences(key) {
    if (!owner || key !== owner) return { success: false };
    const stored = preferences(key);
    return { success: true, state: { ownerAccountKey: key, preferences: stored, selection: resolveMediaPreferences(stored) } };
  },
  async setPreference(key, type, preference) {
    if (!owner || key !== owner) return { success: false };
    const stored = preferences(key);
    stored[type] = parseMediaPreference(preference);
    stored.revision++;
    localStorage.setItem(mediaPreferenceKey(key), JSON.stringify(stored));
    return media.getPreferences(key);
  },
  async getModels(type) {
    try {
      const models = await api<MediaModel[]>('/api/media/' + type + 's/models');
      return { success: true, models };
    } catch { return { success: false }; }
  },
  async getTaskStatus(id) {
    if (!agentTaskPath(String(id), '')) return { success: false };
    try { return { success: true, task: await api<Record<string, unknown>>(tasks + '/' + id) }; }
    catch { return { success: false }; }
  },
};

export function mediaIntent(prompt: string, selection?: MediaSelection) {
  if (/^\/video\b|(?:生成|创作|制作|做|拍|文生|图生|生).{0,16}(?:视频|短片|动画)|(?:make|generate|create).*\bvideo\b/i.test(prompt)) return MediaType.Video;
  if (/^\/image\b|生图|画一|画个|帮我画|(?:生成|创作|绘制|制作|设计|文生|图生).{0,16}(?:图|海报|照片|插画|壁纸)|(?:draw|paint)\b|(?:make|generate|create).*\b(?:image|picture|photo|poster)\b/i.test(prompt)) return MediaType.Image;
  if (selection?.videoModelId && /^视频[：:]/.test(prompt)) return MediaType.Video;
  if (selection?.imageModelId && /^图片[：:]/.test(prompt)) return MediaType.Image;
}

const happySizes: Record<string, Record<string, string>> = {
  '480p': { '16:9': '832x480', '9:16': '480x832', '1:1': '624x624' },
  '720p': { '16:9': '1280x720', '9:16': '720x1280', '1:1': '960x960', '4:3': '1088x832', '3:4': '832x1088' },
  '1080p': { '16:9': '1920x1080', '9:16': '1080x1920', '1:1': '1440x1440', '4:3': '1632x1248', '3:4': '1248x1632' },
};

export function fixedVideoTier(model: string) {
  return /^happywan(?:-prime)?-(480p|720p|1080p)$/i.exec(model)?.[1].toLowerCase();
}

export function videoOptions(model: string, ratio: string, duration: string, resolution: string) {
  const tier = fixedVideoTier(model);
  const size = tier && happySizes[tier][ratio || '16:9'];
  return {
    audio: false, durationSeconds: duration ? Number(duration) : tier ? 2 : undefined,
    ...(size ? { size } : { aspectRatio: ratio || undefined, resolution: tier || resolution || undefined }),
  };
}

export type MediaJob = { model: string; mediaType: MediaType; prompt: string; params: Record<string, unknown> };
export type MediaDialog = { type: MediaType; modelId?: string; prompt: string; reference?: string; resolve: (job?: MediaJob) => void };
export const mediaDialog = channel<MediaDialog | undefined>();
let dismiss: (() => void) | undefined;
export function closeMediaDialog() { dismiss?.(); }

export function confirmMedia(type: MediaType, prompt: string, selection?: MediaSelection, reference?: string) {
  closeMediaDialog();
  return new Promise<MediaJob | undefined>(resolve => {
    const finish = (job?: MediaJob) => {
      if (dismiss !== finish) return;
      dismiss = undefined;
      mediaDialog.emit(undefined);
      resolve(job);
    };
    dismiss = finish;
    mediaDialog.emit({ type, reference, prompt: prompt.replace(/^\/(image|video)\s*/i, ''),
      modelId: type === MediaType.Video ? selection?.videoModelId : selection?.imageModelId, resolve: finish });
  });
}

export async function cancelTask(id: string) {
  if (!agentTaskPath(id, '')) return { success: false };
  try {
    const task = await api<Task>(tasks + '/' + id + '/cancel', { method: post,
      headers: { 'Content-Type': 'application/json' }, body: '{}' });
    return { success: task.status === MediaTaskStatus.Cancelled };
  } catch { return { success: false }; }
}

export async function generateMedia(job: MediaJob, current: () => boolean, progress: (task: Task) => void) {
  if (!current()) return;
  const account = owner;
  let task = await api<Task>(tasks, { method: post, headers: { 'Idempotency-Key': crypto.randomUUID() },
    body: JSON.stringify({ ...job, agentV1: true }) });
  const id = String(task.taskId);
  if (!agentTaskPath(id, '')) throw new Error('Invalid receipt');
  if (current()) progress(task);
  const deadline = Date.now() + 20 * 60_000;
  let failures = 0;
  while (!TERMINAL_MEDIA_TASK_STATUSES.has(task.status)) {
    if (!current()) {
      if (owner === account && !(await cancelTask(id)).success) throw new Error(id);
      return;
    }
    if (Date.now() >= deadline) throw new Error('Timeout');
    await new Promise(resolve => setTimeout(resolve, 3000));
    if (!current()) continue;
    try {
      task = await api<Task>(tasks + '/' + id);
      if (current()) progress(task);
      failures = 0;
    } catch (error) { if (++failures >= 3) throw error; }
  }
  if (!current()) return;
  if (task.status !== MediaTaskStatus.Succeeded) throw new Error(task.errorMessage || task.status);
  const urls = task.resultUrls.length ? task.resultUrls : [server + agentTaskPath(id, '') + '/content'];
  const files: string[] = [];
  for (const url of urls) {
    if (!current()) return;
    if (!isAgentContent(url, server)) throw new Error('Invalid result');
    const { pathname, search } = new URL(url);
    const result = await request('media', { path: pathname + search });
    if (typeof result.data !== 'string' || !result.data.startsWith('/Workspace/')) throw new Error('Invalid file');
    files.push(await link(result.data));
  }
  return files.join('\n\n');
}
