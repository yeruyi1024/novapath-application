import { MediaType } from '@shared/media/defaultPolicy';
import { afterEach, expect, test, vi } from 'vitest';

import { closeMediaDialog, confirmMedia, generateMedia, media, mediaDialog, mediaIntent, selectMedia, videoOptions } from './media';

vi.mock('../services/i18n', () => ({ i18nService: { t: (key: string) => key } }));

const model = 'example-model';
const prompt = '画一只蓝色的小鸟';
const image = { model, prompt, mediaType: MediaType.Image, params: { n: 1 } };
const current = () => true;
const task = (status: string, id = 'img_task_example') => ({ status: 200, data: { status, id, model } });
function bridge() {
  const postMessage = vi.fn();
  vi.stubGlobal('window', { webkit: { messageHandlers: { nova: { postMessage } } } });
  return postMessage;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  selectMedia(null);
});

test('routes explicit creation prompts only and preserves normal chat when a model is saved', () => {
  expect(mediaIntent('42+8', { mode: MediaType.Video, videoModelId: model })).toBeUndefined();
  expect(mediaIntent(prompt)).toBe(MediaType.Image);
  expect(mediaIntent('请生成一段海边的视频')).toBe(MediaType.Video);
  expect(mediaIntent('/image lake')).toBe(MediaType.Image);
  expect(mediaIntent('/video beach')).toBe(MediaType.Video);
});

test('stopping before confirmation removes the modal and discards a late click', async () => {
  const listener = vi.fn();
  const unsubscribe = mediaDialog.subscribe(listener);
  const pending = confirmMedia(MediaType.Image, prompt);
  closeMediaDialog();
  listener.mock.calls[0][0].resolve(image);
  unsubscribe();
  expect(await pending).toBeUndefined();
  expect(listener).toHaveBeenLastCalledWith(undefined);
});

test('separates the two desktop model preferences by account', async () => {
  const storage = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key), setItem: (key: string, value: string) => storage.set(key, value) });
  selectMedia('a');
  const result = await media.setPreference('a', MediaType.Video, { mode: 'selected', modelId: model, modelName: 'Demo' });
  expect(result.state?.selection.videoModelId).toBe(model);
  expect(result.state?.selection.imageModelId).toBeUndefined();
  selectMedia('b');
  expect((await media.getPreferences('a')).success).toBe(false);
  expect((await media.getPreferences('b')).state?.selection.videoModelId).toBeUndefined();
});

test('submits a single billed task, polls and stores the downloaded file', async () => {
  vi.useFakeTimers();
  const post = bridge().mockResolvedValueOnce(task('queued')).mockResolvedValueOnce(task('completed'))
    .mockResolvedValueOnce({ status: 200, data: '/Workspace/Blue 1.png' });
  const progress = vi.fn();
  const result = generateMedia(image, current, progress);
  await vi.waitFor(() => expect(progress).toHaveBeenCalled());
  await vi.advanceTimersByTimeAsync(3100);
  expect(await result).toContain('file:///Workspace/Blue%201.png');
  expect(post.mock.calls.map(([call]) => call.payload.path)).toEqual([
    '/api/agent/v1/images/generations', '/api/agent/v1/images/tasks/img_task_example',
    '/api/agent/v1/images/tasks/img_task_example/content',
  ]);
  expect(post.mock.calls[0][0].payload.key).toMatch(/^[\da-f-]{36}$/);
});

test('sends the exact duration, size and silent video option, without re-submitting failures', async () => {
  const post = bridge().mockResolvedValueOnce(task('failed', 'task_short'));
  await expect(generateMedia({ model, prompt: 'sea', mediaType: MediaType.Video,
    params: { durationSeconds: 4, resolution: '480p', audio: false } }, current, vi.fn())).rejects.toThrow();
  expect(post).toHaveBeenCalledTimes(1);
  const payload = post.mock.calls[0][0].payload;
  expect(payload.path).toBe('/api/agent/v1/videos');
  expect(JSON.parse(atob(payload.body))).toMatchObject({ seconds: '4', metadata: { parameters: { resolution: '480p', audio: false } } });
});

test('edits submit multipart data and cancelled jobs never submit', async () => {
  const post = bridge().mockResolvedValueOnce(task('failed'));
  await generateMedia(image, () => false, vi.fn());
  expect(post).not.toHaveBeenCalled();
  await expect(generateMedia({ ...image, params: { images: ['data:image/png;base64,iVBORw0KGgo='] } }, current, vi.fn())).rejects.toThrow();
  expect(post.mock.calls[0][0].payload).toMatchObject({
    path: '/api/agent/v1/images/edits', contentType: expect.stringMatching(/^multipart\/form-data; boundary=/),
  });
});

test('the low tier sends one silent two-second video at its native resolution', async () => {
  const post = bridge().mockResolvedValueOnce(task('completed', 'task_demo'))
    .mockResolvedValueOnce({ status: 200, data: '/Workspace/output.mp4' });
  const tier = 'happywan-480p';
  const receipt = await generateMedia({ model: tier, mediaType: MediaType.Video, prompt: 'blue ball',
    params: videoOptions(tier, '', '', '') }, current, vi.fn());
  expect(receipt).toContain('output.mp4');
  const body = JSON.parse(atob(post.mock.calls[0][0].payload.body));
  expect(body).toEqual({ model: tier, prompt: 'blue ball', size: '832x480', seconds: '2', metadata: { parameters: { audio: false } } });
  expect(post.mock.calls[1][0].payload.path).toBe('/api/agent/v1/videos/task_demo/content');
});
