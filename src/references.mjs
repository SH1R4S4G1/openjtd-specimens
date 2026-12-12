// CR-023: Ichitaro's own exports of a saved JTD, handed back as references beside
// the JTD (Sample Catalog samples and PDF Catalog documents). One macro run per
// sample or document, after the JTD is saved: for each reference the JTD is opened
// again (WarningMode(0), OpenDocumentFile), written with SaveDocument or
// SaveAsImageHTML in a try of its own, and closed without saving (Close(3)), so one
// export never sees what an earlier one did to the open document (SaveDocument
// renames the open document to the exported file). The JTD's SHA-256 must be the
// same before the run and after it, as for the PDF.
//
// Seen on the real machine (2026-11-21, Ichitaro 2026):
// - SaveDocument format 20 (MS-Word形式) writes RTF into a .doc file; there is no
//   DOCX format (formats 2..100 other than the documented ones are refused, and
//   Document.SaveAs knows only Ichitaro, text, RTF and HTML types).
// - Ichitaro replaces the extension for some formats (Word .doc, PowerPoint .ppt,
//   Ver7 .jfw, Ver6 .jbw, Ver5 .jaw, Ver4 .jsw), so each file is named with that extension.
// - Ver4, Ver5 and Ver6 refuse a document with a fixed frame or a frame anchored to a
//   line that may lie in the margin (固定枠または余白配置可能な行付き枠があるため、
//   指定した形式では保存できません。), or with text overflowing a ruled cell
//   (1頁46行目で、罫線枠内の文字があふれるため…), as an error the macro catches.
// - No dialog appeared for Word, OpenDocument, Ver7 or HTML even without WarningMode(0).
// - The ODT is a zip whose entries start with Configurations2/; the stored mimetype
//   entry (application/vnd.oasis.opendocument.text) is the sixth, not the first.
// - SaveAsImageHTML writes page001.png (.jpg, .gif) and page001.htm per page into a
//   folder it makes; a page image is the paper at 96 dpi × scale (A4 at 100%: 794 × 1123).
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import zlib from 'node:zlib';

// content: what the first bytes must show (see sniff).
export const REFERENCE_KINDS = Object.freeze({
  word: { format: 20, file: 'document.doc', content: ['rtf', 'cfb'], label: 'MS-Word形式 (SaveDocument format 20; Ichitaro writes RTF into a .doc file)' },
  odt: { format: 22, file: 'document.odt', content: ['odt'], label: 'OpenDocument形式 (SaveDocument format 22)' },
  rtf: { format: 15, file: 'document.rtf', content: ['rtf'], label: 'リッチテキスト形式 (SaveDocument format 15)' },
  html: { format: 16, code: 'UTF8', file: 'document.html', content: ['html'], label: 'HTML形式, UTF-8 (SaveDocument format 16)' },
  'text-utf8': { format: 10, code: 'UTF8', file: 'document.txt', content: ['text'], label: 'テキスト形式, UTF-8 (SaveDocument format 10)' },
  'text-sjis': { format: 10, code: 'ShiftJIS', file: 'document.txt', content: ['text'], label: 'テキスト形式, Shift_JIS (SaveDocument format 10)' },
  'text-jis': { format: 10, code: 'JIS', file: 'document.txt', content: ['text'], label: 'テキスト形式, JIS (SaveDocument format 10)' },
  'text-euc': { format: 10, code: 'EUC', file: 'document.txt', content: ['text'], label: 'テキスト形式, EUC (SaveDocument format 10)' },
  'text-unicode': { format: 10, code: 'Unicode', file: 'document.txt', content: ['text'], label: 'テキスト形式, Unicode (UTF-16LE; SaveDocument format 10)' },
  'page-images': { image: true, label: '画像形式保存 (SaveAsImageHTML), one image per page' },
  'jtd-ver7': { format: 70, file: 'document.jfw', content: ['cfb'], label: '一太郎7形式 (SaveDocument format 70)' },
  'jtd-ver6': { format: 60, file: 'document.jbw', content: ['doc'], label: '一太郎Ver.6形式 (SaveDocument format 60)' },
  'jtd-ver5': { format: 50, file: 'document.jaw', content: ['doc'], label: '一太郎Ver.5形式 (SaveDocument format 50)' },
  'jtd-ver4': { format: 40, file: 'document.jsw', content: ['doc'], label: '一太郎Ver.4形式 (SaveDocument format 40)' },
});
// SaveAsImageHTML's 画像ﾌｧｲﾙ形式 and the extension Ichitaro gives each page.
export const IMAGE_FORMATS = Object.freeze({ png: { code: 3, ext: 'png' }, jpeg: { code: 2, ext: 'jpg' }, gif: { code: 1, ext: 'gif' } });
export const REFERENCE_LIMITS = Object.freeze({ scalePercent: [25, 400], baseDpi: 96 });
export const REFERENCE_FIELDS = Object.freeze(['kind', 'scalePercent', 'format']);

// The request's references as [{kind}] and [{kind:'page-images', scalePercent, format}],
// in the order asked. fail(location, message) throws.
export function normalizeReferences(list, fail, location = 'references') {
  const seen = new Set();
  return list.map((item, i) => {
    const entry = typeof item === 'string' ? { kind: item } : { ...item };
    const where = `${location}[${i}]`;
    if (!Object.hasOwn(REFERENCE_KINDS, entry.kind)) fail(where, `unknown reference ${JSON.stringify(entry.kind)}; supported: ${Object.keys(REFERENCE_KINDS).join(', ')}`);
    if (seen.has(entry.kind)) fail(where, `reference ${entry.kind} is asked for twice`);
    seen.add(entry.kind);
    if (entry.kind !== 'page-images') {
      if (Object.keys(entry).length !== 1) fail(where, `only page-images takes options`);
      return entry;
    }
    const scalePercent = entry.scalePercent ?? 100, format = entry.format ?? 'png';
    const [min, max] = REFERENCE_LIMITS.scalePercent;
    if (!Number.isInteger(scalePercent) || scalePercent < min || scalePercent > max) fail(where, `scalePercent must be an integer ${min}..${max}`);
    if (!Object.hasOwn(IMAGE_FORMATS, format)) fail(where, `format must be one of ${Object.keys(IMAGE_FORMATS).join(', ')}`);
    return { kind: 'page-images', scalePercent, format };
  });
}

// The macro lines of one run: each reference opens the JTD, writes, and closes in
// tries of their own and prints <kind>.saved=1 or <kind>.error=<message>
// (page-images also <kind>.return=TRUE/FALSE). literal(path) quotes a path for the macro.
export function referenceMacro({ jtd, directory, references, literal }) {
  const lines = [];
  for (const reference of references) {
    const kind = reference.kind, definition = REFERENCE_KINDS[kind];
    const print = (key, expression) => `%result.LinePrint("${kind}.${key}=" & ${expression})`;
    lines.push(`%phase="${kind}"`, 'try', 'WarningMode(0)', `OpenDocumentFile(${literal(jtd)})`);
    if (definition.image) {
      // Page-feed buttons none (0), clickable map off (0); the HTML of each page in UTF-8.
      lines.push(`%ok=SaveAsImageHTML(${literal(path.join(directory, kind))},"",${reference.scalePercent},0,1,${IMAGE_FORMATS[reference.format].code},"UTF-8",,0)`, print('return', '%ok'));
    } else {
      const code = definition.code ? `,,,,,,"${definition.code}"` : '';
      lines.push(`SaveDocument(${literal(path.join(directory, kind, definition.file))},"","",${definition.format}${code})`);
    }
    lines.push(print('saved', '1'), 'exception', 'case else', 'set %err=MacroEngine.LastError', print('error', '%err.Message'), 'end try',
      'try', 'set %doc=Application.ActiveDocument', '%doc.Close(3)', 'exception', 'case else', 'set %err=MacroEngine.LastError', print('closeError', '%err.Message'), 'end try');
  }
  return lines;
}

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const CFB = Buffer.from('d0cf11e0a1b11ae1', 'hex');
const OLD_TARO = Buffer.from('444f430000000000', 'hex');

// The content of a zip's stored or deflated "mimetype" entry, found through the
// central directory: Ichitaro's ODT does not put it first (its entries start with
// Configurations2/, and mimetype is the sixth). null when there is none or the zip cannot be read.
export function zipMimetype(bytes) {
  try {
    let end = bytes.length - 22;
    while (end >= 0 && bytes.readUInt32LE(end) !== 0x06054b50) end--;
    if (end < 0) return null;
    let at = bytes.readUInt32LE(end + 16);
    for (let i = 0, count = bytes.readUInt16LE(end + 10); i < count; i++) {
      if (bytes.readUInt32LE(at) !== 0x02014b50) return null;
      const method = bytes.readUInt16LE(at + 10), size = bytes.readUInt32LE(at + 20), nameLength = bytes.readUInt16LE(at + 28), offset = bytes.readUInt32LE(at + 42);
      if (bytes.toString('latin1', at + 46, at + 46 + nameLength) === 'mimetype') {
        const start = offset + 30 + bytes.readUInt16LE(offset + 26) + bytes.readUInt16LE(offset + 28), data = bytes.subarray(start, start + size);
        return method === 0 ? data.toString('latin1') : method === 8 ? zlib.inflateRawSync(data).toString('latin1') : null;
      }
      at += 46 + nameLength + bytes.readUInt16LE(at + 30) + bytes.readUInt16LE(at + 32);
    }
  } catch { return null; }
  return null;
}

// What the first bytes of an exported file are.
export function sniff(bytes) {
  if (!bytes?.length) return 'empty';
  if (bytes.subarray(0, 8).equals(CFB)) return 'cfb';
  if (bytes.subarray(0, 8).equals(OLD_TARO)) return 'doc';
  if (bytes.subarray(0, 5).toString('latin1') === '{\\rtf') return 'rtf';
  if (bytes.subarray(0, 4).toString('latin1') === 'PK\x03\x04') return zipMimetype(bytes) === 'application/vnd.oasis.opendocument.text' ? 'odt' : 'zip';
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'jpeg';
  if (bytes.subarray(0, 4).toString('latin1') === 'GIF8') return 'gif';
  const head = bytes.subarray(0, 512).toString('latin1');
  if (/<html/i.test(head)) return 'html';
  return 'text';
}

// Width and height in pixels of a PNG, JPEG or GIF; null when they cannot be read.
export function imageSize(bytes) {
  const kind = sniff(bytes);
  if (kind === 'png' && bytes.length >= 24) return { widthPx: bytes.readUInt32BE(16), heightPx: bytes.readUInt32BE(20) };
  if (kind === 'gif' && bytes.length >= 10) return { widthPx: bytes.readUInt16LE(6), heightPx: bytes.readUInt16LE(8) };
  if (kind === 'jpeg') {
    for (let i = 2; i + 9 < bytes.length;) {
      if (bytes[i] !== 0xff) return null;
      const marker = bytes[i + 1], length = bytes.readUInt16BE(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { widthPx: bytes.readUInt16BE(i + 7), heightPx: bytes.readUInt16BE(i + 5) };
      i += 2 + length;
    }
  }
  return null;
}

async function listFiles(root, relative = '') {
  let entries;
  try { entries = await fs.readdir(path.join(root, relative), { withFileTypes: true }); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  const files = [];
  for (const entry of entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
    const name = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.isDirectory()) files.push(...await listFiles(root, name));
    else if (entry.isFile()) files.push(name);
  }
  return files;
}

const round = (value, digits) => Number(value.toFixed(digits));

// One record per reference from the macro result (meta) and the files on disk:
// status saved or failed, the files (paths relative to directory, posix), what
// the main file contains, and for page images every page's size and resolution.
export async function referenceRecords(meta, directory, references, read = file => fs.readFile(file)) {
  const records = [];
  for (const reference of references) {
    const { kind } = reference, definition = REFERENCE_KINDS[kind];
    const files = [];
    for (const name of await listFiles(directory, kind)) {
      const bytes = await read(path.join(directory, ...name.split('/')));
      files.push({ path: name, bytes: bytes.length, sha256: sha256(bytes), content: sniff(bytes), ...(definition.image ? imageSize(bytes) ?? {} : {}) });
    }
    const record = { kind, method: definition.label, ...(definition.image ? { scalePercent: reference.scalePercent, format: reference.format } : {}), status: 'saved', files: files.map(({ widthPx, heightPx, ...file }) => file) };
    const failed = message => Object.assign(record, { status: 'failed', message });
    if (meta[`${kind}.error`] !== undefined) failed(meta[`${kind}.error`]);
    else if (meta[`${kind}.saved`] !== '1') failed('The macro did not reach the end of this export.');
    else if (definition.image) {
      const ext = IMAGE_FORMATS[reference.format].ext, dpi = REFERENCE_LIMITS.baseDpi * reference.scalePercent / 100;
      const pages = files.filter(file => new RegExp(`^${kind}/page(\\d+)\\.${ext}$`).test(file.path)).map(file => ({
        page: Number(/page(\d+)\./.exec(file.path)[1]), path: file.path, widthPx: file.widthPx ?? null, heightPx: file.heightPx ?? null, content: file.content,
        // The paper the image stands for at that resolution (A4 at 100%: 794 × 1123 px → 210.1 × 297.1 mm).
        ...(file.widthPx ? { paperMm: { width: round(file.widthPx * 25.4 / dpi, 1), height: round(file.heightPx * 25.4 / dpi, 1) } } : {}) }));
      Object.assign(record, { dpi, pages });
      if (meta[`${kind}.return`] !== 'TRUE') failed(`SaveAsImageHTML returned ${meta[`${kind}.return`] ?? 'nothing'}.`);
      else if (!pages.length) failed(`No page image (page001.${ext}) was written.`);
      else if (pages.some(page => page.content !== reference.format || page.widthPx === null)) failed(`A page image is not a readable ${reference.format}.`);
    } else {
      const main = files.find(file => file.path === `${kind}/${definition.file}`);
      if (!main || !main.bytes) failed(`${definition.file} was not written.`);
      else if (!definition.content.includes(main.content)) failed(`${definition.file} holds ${main.content}, not ${definition.content.join(' or ')}.`);
      else record.content = main.content;
    }
    if (meta[`${kind}.closeError`] !== undefined) record.closeError = meta[`${kind}.closeError`];
    records.push(record);
  }
  return records;
}
