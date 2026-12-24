import { MediaProtocol, MediaTaskStatus } from './constants';

type AuthFetch = (url: string, init?: RequestInit) => Promise<Response>;

type Kind = 'image' | 'video';
type Params = Record<string, unknown>;
type Model = { modelId: string; modelName: string; outputType: Kind; billingUnit?: string; unitPriceYuan?: number };
type Generation = { model: string; prompt: string; mediaType: Kind; params: Params; imageOperation?: string;
  usageContext?: { sessionId?: string; turnId?: string; traceparent?: string } };

export const agentBase = '/api/agent/v1';
const states: Record<string, string> = {
  queued: MediaTaskStatus.Pending, in_progress: MediaTaskStatus.Processing,
  completed: MediaTaskStatus.Succeeded, failed: MediaTaskStatus.Failed, cancelled: MediaTaskStatus.Cancelled,
};

export function agentTaskPath(id: string, fallback: string): string {
  if (/^img_task_[\w-]+$/.test(id)) return agentBase + '/images/tasks/' + id;
  if (/^task_[\w-]+$/.test(id)) return agentBase + '/videos/' + id;
  return fallback;
}

export function isAgentContent(raw: string, server: string): boolean {
  try {
    const url = new URL(raw);
    return url.origin === new URL(server).origin && !url.username && !url.password
      && /^\/api\/agent\/v1\/(?:images\/tasks|videos)\/[\w-]+\/content$/.test(url.pathname);
  } catch { return false; }
}

function imageFile(raw: string): Blob {
  const match = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/s.exec(raw);
  if (!match) throw new Error('Image editing requires a normalized image attachment');
  return new Blob([Uint8Array.from(atob(match[2]), value => value.charCodeAt(0))], { type: match[1] });
}

function videoBody(req: Generation) {
  const p = req.params;
  const media: Params[] = [];
  const add = (value: unknown, role: string, type: string) => {
    if (!value) return;
    const ref = typeof value === 'string' ? { url: value } : value as Params;
    const url = ref.url ?? ref.dataUrl ?? ref.source;
    if (typeof url !== 'string') throw new Error('Invalid video reference');
    const itemRole = String(ref.role ?? role);
    if (!media.some(m => m.url === url && m.role === itemRole)) media.push({ type, role: itemRole, url });
  };
  add(p.firstFrame, 'first_frame', 'image');
  add(p.lastFrame, 'last_frame', 'image');
  for (const [key, role, type] of [['images', 'reference_image', 'image'], ['referenceImages', 'reference_image', 'image'],
    ['videos', 'reference_video', 'video'], ['media', 'reference_image', 'image']]) {
    const refs = p[key];
    const roles = type === 'video' ? p.videoRoles : p.imageRoles;
    if (Array.isArray(refs)) refs.forEach((v, i) => {
      const kind = String(v?.type ?? type).replace(/^reference_/, '');
      add(v, Array.isArray(roles) && roles[i] || (kind !== type ? 'reference_' + kind : role), kind);
    });
  }
  const parameters = { aspect_ratio: p.aspectRatio, resolution: p.resolution, seed: p.seed, audio: p.audio,
    watermark: p.watermark, return_last_frame: p.returnLastFrame, camera_fixed: p.cameraFixed, count: p.count,
    media: media.length ? media : undefined, provider_options: p.providerOptions };
  return { model: req.model, prompt: req.prompt, size: p.size,
    seconds: p.durationSeconds == null ? undefined : String(p.durationSeconds), metadata: { parameters } };
}

export function agentGeneration(req: Generation, options: RequestInit) {
  const headers = new Headers(options.headers);
  headers.set('Content-Type', 'application/json');
  const usage = req.usageContext;
  if (usage?.sessionId) headers.set('X-Lobster-Session-Id', usage.sessionId);
  if (usage?.turnId) headers.set('X-Lobster-Turn-Id', usage.turnId);
  if (usage?.traceparent) headers.set('traceparent', usage.traceparent);
  if (req.mediaType === 'video') return { path: agentBase + '/videos', options: { ...options, headers, body: JSON.stringify(videoBody(req)) } };
  const p = req.params;
  if (p.n != null && p.count != null && p.n !== p.count) throw new Error('Conflicting image counts');
  if (p.outputFormat && p.output_format && p.outputFormat !== p.output_format) throw new Error('Conflicting output formats');
  const parameters = { operation: req.imageOperation, aspect_ratio: p.aspectRatio, image_roles: p.imageRoles,
    image_size: p.imageSize, layer_decomposition: p.layer_decomposition, layer_decomposition_options: p.layer_decomposition_options,
    temperature: p.temperature, seed: p.seed, provider_options: p.providerOptions };
  const body = { model: req.model, prompt: req.prompt, n: p.n ?? p.count ?? 1, size: p.size, quality: p.quality,
    output_format: p.output_format ?? p.outputFormat, background: p.background, metadata: { parameters } };
  const sources = Array.isArray(p.images) && p.images.length ? p.images : p.referenceImages;
  if (Array.isArray(sources) && sources.length) {
    const form = new FormData();
    for (const [k, v] of Object.entries(body)) {
      if (v != null) form.set(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
    }
    sources.forEach((source, i) => {
      const field = Array.isArray(p.imageRoles) && p.imageRoles[i] === 'mask' ? 'mask' : 'image';
      const file = imageFile(source);
      form.append(field, file, field + i + '.' + file.type.split('/')[1]);
    });
    headers.delete('Content-Type');
    return { path: agentBase + '/images/edits', options: { ...options, body: form, headers } };
  }
  return { path: agentBase + '/images/generations', options: { ...options, headers, body: JSON.stringify(body) } };
}

export async function fetchAgentMedia(fetch: AuthFetch, server: string, url: string, options: RequestInit = {}): Promise<Response> {
  if (!url.startsWith(server + '/')) throw new Error('Media server changed');
  const path = url.slice(server.length);
  if (path === '/api/media/default-policy') {
    // MaaS does not assign a default paid model. Preserve explicit per-account choices.
    return Response.json({ code: 0, data: { schemaVersion: 1, policyVersion: 'agent-v1', eligible: true, ttlSeconds: 60, defaults: {} } });
  }
  const models = path.match(/^\/api\/media\/(images|videos)\/models$/);
  if (models) {
    const kind = models[1] === 'images' ? 'image' : 'video';
    const response = await fetch(server + agentBase + '/models?type=' + kind, options);
    if (!response.ok) return response;
    const body = await response.json() as { code: number; data?: Model[] };
    return Response.json({ ...body, data: body.data?.filter(m => m.outputType === kind).map(m => ({
      ...m, displayName: m.modelName, mediaType: kind, protocolVersions: [MediaProtocol.Durable],
      pricing: { unitPriceYuan: m.unitPriceYuan, billingUnit: m.billingUnit },
      pricingDescription: m.unitPriceYuan == null ? undefined : '¥' + m.unitPriceYuan + '/' + m.billingUnit,
    })) });
  }
  let target = path;
  if (path === '/api/media/v2/tasks' && typeof options.body === 'string') {
    const req = JSON.parse(options.body) as Generation & { agentV1?: boolean };
    if (!req.agentV1) return fetch(url, options);
    const generation = agentGeneration(req, options);
    target = generation.path;
    options = generation.options;
  } else {
    const task = path.match(/^\/api\/media\/(?:v2|images|videos)\/tasks\/([\w-]+)(\/cancel)?$/);
    if (!task) return fetch(url, options);
    target = agentTaskPath(task[1], '');
    if (!target) return fetch(url, options);
    target += task[2] ?? '';
  }
  const response = await fetch(server + target, options);
  const data = await response.json() as { id?: string; model?: string; status?: string; progress?: number; created_at?: number;
    completed_at?: number; error?: { code?: string; message?: string }; message?: string; metadata?: {
      results?: Array<{ content_path: string }>; warnings?: string[]; billing_status?: string;
    } };
  if (!response.ok || !data.id) {
    const pending = data.error?.code === 'submission_in_progress';
    return Response.json({ code: response.status, message: data.error?.message ?? data.message ?? 'Task unavailable' },
      { status: pending ? 503 : response.status });
  }
  const resultUrls = (data.metadata?.results ?? []).map(result => {
    const raw = new URL(result.content_path, server).href;
    if (!isAgentContent(raw, server)) throw new Error('Invalid media origin');
    return raw;
  });
  const mediaType = target.startsWith(agentBase + '/images/') ? 'image' : 'video';
  return Response.json({ code: 0, data: { taskId: String(data.id), model: data.model, mediaType, type: mediaType,
    status: states[data.status ?? 'queued'] ?? MediaTaskStatus.Processing, progress: data.progress,
    protocolVersion: MediaProtocol.Durable, resultUrls, metadata: data.metadata, warnings: data.metadata?.warnings,
    billingStatus: data.metadata?.billing_status, errorCode: data.error?.code, errorMessage: data.error?.message,
    createdAt: data.created_at && new Date(data.created_at * 1000).toISOString(),
    completedAt: data.completed_at && new Date(data.completed_at * 1000).toISOString(),
  } });
}
