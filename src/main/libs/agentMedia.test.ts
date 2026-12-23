import { describe, expect, test, vi } from 'vitest';
import { agentGeneration, fetchAgentMedia, isAgentContent } from './agentMedia';

const server = 'http://127.0.0.1:3000';
describe('Agent multimedia', () => {
  test('keeps images asynchronous, preserves the idempotency key and adapts the receipt', async () => {
    const fetch = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({ id: 'img_task_one', status: 'queued' }, { status: 202 }));
    const response = await fetchAgentMedia(fetch, server, server + '/api/media/v2/tasks', {
      method: 'POST', headers: { 'Idempotency-Key': 'one' }, body: JSON.stringify({
        agentV1: true, mediaType: 'image', prompt: 'boat', model: 'demo', params: { n: 2 },
      }),
    });
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe(server + '/api/agent/v1/images/generations');
    expect(new Headers(init?.headers).get('Idempotency-Key')).toBe('one');
    expect(JSON.parse(String(init?.body))).toMatchObject({ model: 'demo', n: 2 });
    expect(await response.json()).toMatchObject({ data: { taskId: 'img_task_one', status: 'pending' } });
  });
  test('keeps explicit false and zero and maps reference roles and seconds', () => {
    const req = agentGeneration({ model: 'm', mediaType: 'video', prompt: 'lake',
      params: { durationSeconds: 4, seed: 0, audio: false, firstFrame: 'https://example.org/1.png' } }, {});
    expect(req.path).toBe('/api/agent/v1/videos');
    expect(JSON.parse(String(req.options.body))).toMatchObject({ seconds: '4',
      metadata: { parameters: { seed: 0, audio: false, media: [{ role: 'first_frame' }] } } });
  });
  test('converts image aliases and rejects inconsistent billing quantities', () => {
    const image = { model: 'demo', prompt: 'lake', mediaType: 'image' as const };
    const req = agentGeneration({ ...image, params: { count: 2, outputFormat: 'webp' } }, {});
    expect(JSON.parse(String(req.options.body))).toMatchObject({ n: 2, output_format: 'webp' });
    expect(() => agentGeneration({ ...image, params: { count: 2, n: 1 } }, {})).toThrow('Conflicting image counts');
  });
  test('edits use multipart with a separate mask and no manual boundary', () => {
    const file = 'data:image/png;base64,iVBORw0KGgo=';
    const req = agentGeneration({ model: 'm', mediaType: 'image', prompt: 'edit',
      params: { images: [file, file], imageRoles: ['image', 'mask'] } }, { headers: { 'Content-Type': 'application/json' } });
    expect(req.path).toBe('/api/agent/v1/images/edits');
    expect(req.options.headers.has('Content-Type')).toBe(false);
    expect((req.options.body as FormData).get('mask')).toBeTruthy();
  });
  test('does not attach authorization to third party results', async () => {
    const fetch = async () => Response.json({ id: 'task_x', status: 'completed',
      metadata: { results: [{ content_path: 'https://evil.example/api/agent/v1/videos/task_x/content' }] } });
    await expect(fetchAgentMedia(fetch, server, server + '/api/media/v2/tasks/task_x')).rejects.toThrow('Invalid media origin');
    expect(isAgentContent(server + '/api/agent/v1/videos/task_x/content', server)).toBe(true);
    expect(isAgentContent(server + '/api/agent/v1/videos/task_x/cancel', server)).toBe(false);
  });
  test('unsupported cancellation remains a failure', async () => {
    const fetch = async () => Response.json({ error: { code: 'cancel_not_supported', message: 'continues' } }, { status: 409 });
    const res = await fetchAgentMedia(fetch, server, server + '/api/media/v2/tasks/task_x/cancel', { method: 'POST' });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ message: 'continues' });
  });
});
