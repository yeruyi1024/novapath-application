import { CoreSkillId as Id } from '@shared/skills/constants';
import { strToU8 } from 'fflate';

import { readSkill } from './skills';

const Extension = { Skill: 'md', Page: 'html' } as const;
const clean = (value: string) => value.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/\x60([^\x60]+)\x60/g, '$1').trim();

export function worksheetRows(text: string) {
  const rows = text.split(/\r?\n/).filter(line => /^\s*\|.*\|\s*$/.test(line))
    .map(line => line.trim().slice(1, -1).split(/(?<!\\)\|/).map(cell => clean(cell.replace(/\\\|/g, '|'))))
    .filter(cells => !cells.every(cell => /^:?-+:?$/.test(cell)));
  if (rows.length < 2 || rows.some(row => row.length !== rows[0].length)) throw new Error('Invalid table');
  return rows.map((row, index) => row.map(cell =>
    index && /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(cell) && cell.length < 16 ? Number(cell) : cell));
}

async function workbook(text: string) {
  const { utils, write } = await import('xlsx');
  const rows = worksheetRows(text);
  const sheet = utils.aoa_to_sheet(rows);
  sheet['!cols'] = rows[0].map((_, i) => ({ wch: Math.min(60,
    rows.reduce((width, row) => Math.max(width, String(row[i]).length * 2 + 3), 12)) }));
  sheet['!autofilter'] = { ref: sheet['!ref']! };
  const book = utils.book_new();
  utils.book_append_sheet(book, sheet, 'Sheet1');
  return new Uint8Array(write(book, { bookType: 'xlsx', type: 'array' }));
}

async function word(text: string) {
  const { Document, Paragraph, TextRun, Packer } = await import('docx');
  const children = text.split(/\r?\n/).filter(line => line.trim()).map(line => {
    const heading = line.match(/^(#{1,6})\s+/)?.[1].length;
    const bullet = /^\s*[-*] /.test(line);
    const content = clean(line.replace(/^(?:#{1,6}|\s*[-*])\s+/, ''));
    return new Paragraph({
      keepNext: !!heading, spacing: { before: heading ? 240 : 0, after: 140, line: 360 },
      bullet: bullet ? { level: 0 } : undefined,
      children: [new TextRun({ text: content, bold: !!heading, size: heading === 1 ? 40 : heading ? 30 : 23,
        color: heading ? '183967' : '222B3A' })],
    });
  });
  const document = new Document({ sections: [{ children }] });
  return new Uint8Array(await Packer.toArrayBuffer(document));
}

async function slides(text: string) {
  const { default: Presentation } = await import('pptxgenjs');
  const deck = new Presentation();
  deck.layout = 'LAYOUT_WIDE';
  const parts = text.split(/^#{1,3}\s+/m).map(value => value.trim()).filter(Boolean);
  if (parts.length > 2 && !parts[0].includes('\n') && /^(封面|cover|title slide)\s*$/im.test(parts[1].split('\n')[0])) {
    const cover = parts[1].split(/\r?\n/).slice(1).map(line => line.replace(/^\s*[-*+]\s+/, ''))
      .filter(line => clean(line) !== clean(parts[0]));
    parts.splice(0, 2, [parts[0], ...cover].join('\n'));
  }
  if (parts.length < 2 || parts.length > 100) throw new Error('Invalid slide count');
  for (const [index, part] of parts.entries()) {
    const [title, ...body] = part.split(/\r?\n/).map(clean).filter(Boolean);
    const slide = deck.addSlide();
    slide.background = { color: index ? 'F8FAFD' : '163354' };
    slide.addShape(deck.ShapeType.rect, {
      x: 0.84, y: 0.7, w: 0.8, h: 0.08, fill: { color: '18A58D' }, line: { transparency: 100 },
    });
    slide.addText(title, { x: 0.8, y: index ? 0.95 : 2.05, w: 11.6, h: index ? 1.05 : 1.6,
      fontSize: index ? 32 : 42, bold: true, color: index ? '163354' : 'FFFFFF', fit: 'shrink' });
    if (body.length) slide.addText(body.join('\n'), {
      x: 0.8, y: index ? 2.3 : 4, w: 11.5, h: index ? 4.3 : 2.4, valign: 'top',
      fontSize: 21, paraSpaceAfter: 16, color: index ? '293C56' : 'E9F5F7', fit: 'shrink',
    });
    slide.addText(String(index + 1).padStart(2, '0'), {
      x: 11.55, y: 6.8, w: 1, h: 0.3, fontSize: 12, color: '728EA8', align: 'right',
    });
  }
  return new Uint8Array(await deck.write({ outputType: 'arraybuffer' }) as ArrayBuffer);
}

function fileStem(title: string, fallback: string) {
  return clean(title).replace(/[\\/:*?"<>|[\]#]|\p{Cc}/gu, ' ').replace(/^\.+/, '').trim()
    .slice(0, 60).replace(/[\uD800-\uDBFF]$/, '') || fallback;
}

function pageExport(response: string) {
  const block = response.match(/^`{3}(?:html?)?[ \t]*\r?\n([\s\S]*?)^`{3}[ \t]*\r?$/im);
  const html = (block?.[1] ?? response).trim();
  if (!/^(?:<!doctype\s+html\s*>\s*)?<html\b/i.test(html) || !/<\/html>$/i.test(html)
    || !/<body\b[^>]*>\s*[\s\S]+<\/body>/i.test(html)) return;
  const name = html.match(/<title\b[^>]*>([^<]+)<\/title>/i)?.[1] ?? '';
  return { stem: fileStem(name, 'Page'), extension: Extension.Page, text: html };
}

type ExportFile = { stem: string; extension: string } & (
  | { text: string; bytes?: never }
  | { bytes: Uint8Array; text?: never }
);

export async function createExport(id: string, response: string): Promise<ExportFile | undefined> {
  const text = response.trim().replace(/^```(?:markdown|md)?\s*\n([\s\S]*)\n```$/i, '$1').trim();
  if (text.length > 200000) throw new RangeError();
  if (id === Id.FrontendDesign) return pageExport(text);
  const title = text.match(/^#\s+(.+)$/m)?.[1];
  if (id === Id.SkillCreator) {
    if (!text.startsWith('---')) return;
    const bytes = strToU8(text);
    readSkill(bytes, false);
    return { stem: 'SKILL', extension: Extension.Skill, bytes };
  }
  if (!title && !(id === Id.Xlsx && text.includes('|'))) return;
  const stem = fileStem(title ?? 'Sheet1', id);
  if (id === Id.Pdf) return { stem, extension: id, text: clean(text) };
  if (id === Id.Docx) return { stem, extension: id, bytes: await word(text) };
  if (id === Id.Xlsx) return { stem, extension: id, bytes: await workbook(text) };
  if (id === Id.Pptx) return { stem, extension: id, bytes: await slides(text) };
}

export function base64(bytes: Uint8Array) {
  if (bytes.length > 12 * 1024 * 1024) throw new RangeError();
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}
