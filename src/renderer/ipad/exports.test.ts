import { CoreSkillId as Id } from '@shared/skills/constants';
import { strFromU8, unzipSync } from 'fflate';
import { afterEach, expect, test, vi } from 'vitest';
import { read } from 'xlsx';

import { createExport } from './exports';
import { deliver, processImage } from './skillDelivery';
import { readSkill, selectSkills, skills } from './skills';

vi.mock('../services/i18n', () => ({ i18nService: { t: (key: string) => key } }));

afterEach(() => {
  selectSkills();
  vi.unstubAllGlobals();
});

test('loads the desktop default order with only supported builtins enabled', async () => {
  vi.stubGlobal('localStorage', { getItem: () => null });
  selectSkills('owner');
  const catalog = (await skills.list()).skills;
  expect(catalog.map(row => row.id)).toEqual([
    Id.Docx, Id.Xlsx, Id.Pptx, Id.Pdf, Id.ImageProcessing, Id.FrontendDesign, Id.SkillCreator,
  ]);
  expect(catalog.every(row => row.enabled && row.isBuiltIn && !row.canDisable)).toBe(true);
  expect((await skills.delete(Id.Pdf)).success).toBe(false);
});

test('writes real Word and presentation packages with title and content', async () => {
  const content = '# 年报\n## 第一部分\n- A & B < C\n## 第二部分\n- 业绩';
  const word = await createExport(Id.Docx, content);
  const wordXml = strFromU8(unzipSync(word!.bytes!)['word/document.xml']);
  expect(wordXml).toContain('年报');
  expect(wordXml).toContain('A &amp; B &lt; C');
  const ppt = await createExport(Id.Pptx, content);
  const deck = unzipSync(ppt!.bytes!);
  expect(strFromU8(deck['ppt/slides/slide1.xml'])).toContain('年报');
  expect(strFromU8(deck['ppt/slides/slide3.xml'])).toContain('业绩');
});

test('merges an explicit cover with the deck title and retains its subtitle', async () => {
  const ppt = await createExport(Id.Pptx, '# 蓝桥项目汇报\n## 封面\n- 蓝桥项目汇报\n- 进展与计划\n## 进展\n- 12单\n## 计划\n- 18单');
  const deck = unzipSync(ppt!.bytes!);
  const cover = strFromU8(deck['ppt/slides/slide1.xml']);
  expect(cover.match(/蓝桥项目汇报/g)).toHaveLength(1);
  expect(cover).toContain('进展与计划');
  expect(strFromU8(deck['ppt/slides/slide3.xml'])).toContain('18单');
  expect(deck['ppt/slides/slide4.xml']).toBeUndefined();
});

test('writes an Excel worksheet with numeric cells and literal untrusted formulas', async () => {
  const book = await createExport(Id.Xlsx, '# Sheet\n|地区|金额|备注|\n|---|---|---|\n|北京|42|=1+1|');
  const sheet = read(book!.bytes!).Sheets.Sheet1;
  expect(sheet.B2.v).toEqual(42);
  expect(sheet.C2.v).toEqual('=1+1');
  expect(sheet.C2.f).toBeUndefined();
  await expect(createExport(Id.Xlsx, '# Sheet\n|only header|')).rejects.toThrow();
});

test('checks generated skill files before saving, and leaves clarifying questions alone', async () => {
  const skill = await createExport(Id.SkillCreator, '---\nname: quick\ndescription: useful\n---\nWrite a summary.');
  expect(readSkill(skill!.bytes!, false).name).toBe('quick');
  expect(await createExport(Id.SkillCreator, 'Which topic?')).toBeUndefined();
  await expect(createExport(Id.SkillCreator, '---\nname: bad\n---\nNo description')).rejects.toThrow();
});

test('only saves completed, explicitly selected exports and never sends images to chat', async () => {
  const postMessage = vi.fn(async () => '/Workspace/sample (2).pdf');
  vi.stubGlobal('window', { webkit: { messageHandlers: { nova: { postMessage } } } });
  const answer = '# Title\nText';
  expect(await deliver([], answer, () => true)).toBe(answer);
  expect(await deliver([Id.Pdf], answer, () => false)).toBe(answer);
  expect(postMessage).not.toHaveBeenCalled();
  expect(await deliver([Id.Pdf], answer, () => true)).toContain('file:///Workspace/sample%20%282%29.pdf');
  expect(postMessage).toHaveBeenCalledWith({ action: 'saveExport', payload: { stem: 'Title', extension: 'pdf', text: answer } });
  await processImage('请抠图');
  expect(postMessage).toHaveBeenLastCalledWith({ action: 'processImage', payload: { cutout: true } });
  await processImage('增强画质');
  expect(postMessage).toHaveBeenLastCalledWith({ action: 'processImage', payload: { cutout: false } });
});

test('completes a selected Word turn through the iPad bridge and links the saved path once', async () => {
  const { sessions, switchAccount } = await import('./chat');
  const { OpenClawProviderId } = await import('@shared/providers/constants');
  vi.stubGlobal('localStorage', { getItem: () => null });
  const calls: { action: string; payload: unknown }[] = [];
  const postMessage = async (call: { action: string; payload: unknown }) => {
    calls.push(call);
    if (call.action === 'load') return [];
    if (call.action === 'chat') return { text: '# Title\nBody' };
    if (call.action === 'saveExport') return '/Workspace/Title.docx';
    return true;
  };
  vi.stubGlobal('window', { webkit: { messageHandlers: { nova: { postMessage } } } });
  selectSkills('demo');
  await switchAccount(true);
  const complete = vi.fn();
  const unsubscribe = sessions.onStreamComplete(complete);
  try {
    const result = await sessions.startSession({ prompt: 'test', runtimeSkillIds: [Id.Docx],
      modelOverride: OpenClawProviderId.NovapathServer + '/sample' });
    await vi.waitFor(() => expect(complete).toHaveBeenCalledTimes(1));
    const saved = calls.filter(call => call.action === 'saveExport');
    expect(saved).toHaveLength(1);
    expect(saved[0].payload).toMatchObject({ stem: 'Title', extension: 'docx', base64: expect.stringMatching(/^UEs/) });
    const { session } = await sessions.getSession(result.session!.id);
    expect(session!.messages[1].content).toContain('[Title.docx](file:///Workspace/Title.docx)');
  } finally {
    unsubscribe();
    await switchAccount(false);
  }
});

test('exports a standalone interactive page and returns the saved file as the preview target', async () => {
  const html = '<!DOCTYPE html><html><head><title>蓝桥/计数</title></head><body><button onclick="this.textContent++">12</button></body></html>';
  const reply = '页面如下\n```html\n' + html + '\n```\n请点击按钮。';
  const postMessage = vi.fn(async () => '/Workspace/蓝桥 计数 2.html');
  vi.stubGlobal('window', { webkit: { messageHandlers: { nova: { postMessage } } } });
  const result = await deliver([Id.FrontendDesign], reply, () => true);
  expect(postMessage).toHaveBeenCalledWith({ action: 'saveExport', payload: {
    stem: '蓝桥 计数', extension: 'html', text: html,
  } });
  expect(decodeURIComponent(result)).toBe('[蓝桥 计数 2.html](file:///Workspace/蓝桥 计数 2.html)');
  expect((await createExport(Id.FrontendDesign, html))?.text).toBe(html);
});

test('does not save incomplete pages, clarifications, cancelled turns or unrelated code', async () => {
  const postMessage = vi.fn();
  vi.stubGlobal('window', { webkit: { messageHandlers: { nova: { postMessage } } } });
  for (const answer of ['Which page?', '<html><body>incomplete', '```js\nalert(1)\n```']) {
    expect(await deliver([Id.FrontendDesign], answer, () => true)).toContain(answer);
  }
  const page = '<html><body>Ready</body></html>';
  expect(await deliver([Id.FrontendDesign], page, () => false)).toBe(page);
  expect(await deliver([], page, () => true)).toBe(page);
  expect(postMessage).not.toHaveBeenCalled();
});
