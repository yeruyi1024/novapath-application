import { CoreSkillId as Id } from '@shared/skills/constants';

import { exportIds } from './builtins';
import { request } from './native';

export async function link(path: string) {
  const { notifyWorkspaceFileAdded } = await import('../services/artifactWorkspace');
  const { notifyLibraryChange } = await import('./library');
  notifyWorkspaceFileAdded();
  notifyLibraryChange();
  const name = path.slice(path.lastIndexOf('/') + 1);
  const url = path.split('/').map(part => encodeURIComponent(part).replace(/\(/g, '%28').replace(/\)/g, '%29')).join('/');
  return '[' + name.replace(/[\[\]]/g, '') + '](file://' + url + ')';
}

export async function processImage(prompt: string) {
  const { i18nService } = await import('../services/i18n');
  const cutout = /抠图|抠出|去(?:掉|除)?背景|透明背景|提取前景|cut\s*out|remove (?:the )?background/i.test(prompt);
  if (!cutout && !/增强|清晰|锐化|优化|改善|提亮|enhance|sharpen|improve/i.test(prompt)) {
    return i18nService.t('ipadSkill_novapath-image-processing');
  }
  try {
    const path = await request('processImage', { cutout });
    return path ? await link(path) : i18nService.t('ipadImageCancelled');
  } catch {
    return i18nService.t('ipadImageFailed');
  }
}

export async function deliver(ids: string[], text: string, current: () => boolean) {
  const wanted = ids.filter(id => exportIds.has(id));
  if (!wanted.length) return text;
  const { i18nService } = await import('../services/i18n');
  const links: string[] = [];
  for (const id of wanted) {
    try {
      const { base64, createExport } = await import('./exports');
      const file = await createExport(id, text);
      if (!current()) return text;
      if (!file) {
        if (id !== Id.SkillCreator) links.push(i18nService.t('ipadNoExport'));
        continue;
      }
      const path = await request('saveExport', { stem: file.stem, extension: file.extension,
        ...(file.bytes ? { base64: base64(file.bytes) } : { text: file.text }) });
      if (!current()) return text;
      const attachment = await link(path);
      if (id === Id.FrontendDesign && wanted.length === 1) return attachment;
      links.push(attachment);
    } catch {
      links.push(i18nService.t('ipadExportFailed'));
    }
  }
  return [text, ...links].join('\n\n');
}
