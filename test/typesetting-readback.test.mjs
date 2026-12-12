import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { MacroAdapter } from '../src/adapters/macro.mjs';
import { CFB_SIGNATURE } from '../src/cfb.mjs';
import { runPdfCatalog, validatePdfCatalog, PDF_EXPORT_FIELDS } from '../src/pdf-catalog.mjs';
import { typesettingReadbackMacro, typesettingRecord, typesettingFields, TYPESETTING_LIMITS } from '../src/typesetting-readback.mjs';

// CR-041: the typesetting and font settings of an existing document, read without saving it.
const q = s => JSON.stringify(s);
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const jtdBytes = name => Buffer.concat([CFB_SIGNATURE, Buffer.from(` fake JTD ${name}`)]);
const fakePdf = Buffer.from('%PDF-1.5\n1 0 obj<</Type/Pages/Kids[]/Count 1>>endobj\n2 0 obj<</Type/Page/Parent 1 0 R>>endobj\n%%EOF\n');
const utf16 = value => Buffer.from('﻿' + value, 'utf16le');
async function scratch(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ichitaro-ts-test-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}

// The result lines of a document with two page styles and three pages, keyed as the getters return them
// (partly half-width katakana; CR-041, 2026-11-26).
const roman = (prefix, extra = {}) => ({ [`${prefix}.ｼﾞｬｽﾃｨﾌｨｹｰｼｮﾝ`]: '1', [`${prefix}.欧文密着`]: '1', [`${prefix}.和欧文間ｽﾍﾟｰｽ`]: '1', [`${prefix}.禁則処理`]: '1', ...extra });
const font = (prefix, names = '1', size = '12') => ({ [`${prefix}.和文ﾌｫﾝﾄ名`]: names, [`${prefix}.欧文ﾌｫﾝﾄ名`]: names, [`${prefix}.数字ﾌｫﾝﾄ`]: names === '1' ? '1' : '11', [`${prefix}.文字ｻｲｽﾞ`]: size, [`${prefix}.文字ｻｲｽﾞ単位`]: '3', [`${prefix}.縦拡大率`]: '100', [`${prefix}.横拡大率`]: '100' });
const margin = (prefix, top) => ({ [`${prefix}.上ﾏｰｼﾞﾝ`]: String(top), [`${prefix}.下ﾏｰｼﾞﾝ`]: '25', [`${prefix}.左ﾏｰｼﾞﾝ`]: '20', [`${prefix}.右ﾏｰｼﾞﾝ`]: '20', [`${prefix}.ﾏｰｼﾞﾝ単位`]: '1' });
const meta = {
  ...roman('ts.document.roman', { 'ts.document.roman.和文ﾌｫﾝﾄ半角英数字': '0', 'ts.document.roman.行頭禁則文字': '、。=）' }),
  'ts.document.font.和文ﾌｫﾝﾄ名': 'ＭＳ 明朝', 'ts.document.font.欧文ﾌｫﾝﾄ名': 'Times New Roman', 'ts.document.font.数字ﾌｫﾝﾄ': '11', 'ts.document.font.文字ｻｲｽﾞ': '12', 'ts.document.font.文字ｻｲｽﾞ単位': '3', 'ts.document.font.縦拡大率': '100', 'ts.document.font.横拡大率': '100',
  ...margin('ts.document.margin', 25),
  'ts.document.page.ﾍﾟｰｼﾞ番号位置': '2', 'ts.document.page.ﾍﾟｰｼﾞ番号飾り': '- ? -', 'ts.document.page.番号初期値': '-9', 'ts.document.page.和文ﾌｫﾝﾄ名': 'ＭＳ ゴシック',
  'ts.pageStyle.1.name': '研究者データ', ...roman('ts.pageStyle.1.roman'), ...font('ts.pageStyle.1.font'), ...margin('ts.pageStyle.1.margin', 21),
  'ts.pageStyle.2.name': '提案書', ...roman('ts.pageStyle.2.roman'), ...font('ts.pageStyle.2.font'), ...margin('ts.pageStyle.2.margin', 25),
  'ts.pages': '3', 'ts.screen': '3',
  'ts.page.1.at': '1|1|1', ...roman('ts.page.1.roman'), ...font('ts.page.1.font'), ...margin('ts.page.1.margin', 25),
  'ts.page.2.at': '2|2|1', ...roman('ts.page.2.roman'), ...font('ts.page.2.font'), ...margin('ts.page.2.margin', 21),
  'ts.page.3.error': '引数の値が不適切です。',
};

test('CR-041: the macro reads the three places with every getter in its own try, and puts the screen back', () => {
  const source = typesettingReadbackMacro({ q });
  for (const getter of ['GetDocumentStyleRoman()', 'GetDocumentStyleFont()', 'GetDocumentStyleMargin()', 'GetDocumentStylePage()', 'GetPageStyleList(1)', 'GetPageStyleRoman(%tname)', 'GetPageStyleFont(%tname)', 'GetPageStyleMargin(%tname)',
    'GetPageStyleRoman()', 'GetPageStyleFont()', 'GetPageStyleMargin()', 'Jump(%tp,1,1)', 'SelectFrameID(%tf)', 'GetFrameStyleRoman()', 'GetFrameStyleFont()']) assert.ok(source.some(line => line.endsWith(getter) || line.includes(getter + ')') || line.includes('=' + getter)), getter);
  assert.equal(source.filter(line => line === 'try').length, source.filter(line => line === 'end try').length);
  assert.equal(source.filter(line => /^(for|foreach) /.test(line)).length, source.filter(line => line === 'next').length);
  assert.ok(source.includes(`if %tlast > ${TYPESETTING_LIMITS.pages} then`) && source.includes(`for %tf = 1 to ${TYPESETTING_LIMITS.frameIds}`));
  // Draft editing is switched to image editing for the page walk, and put back for the readbacks that follow.
  assert.ok(source.indexOf('EditingScreenType(1)') < source.indexOf('Jump(%tp,1,1)') && source.indexOf('Jump(%tp,1,1)') < source.indexOf('EditingScreenType(%tscreen)'));
  assert.ok(!source.some(line => /SaveDocument|Save\(/.test(line)), 'nothing is saved');
});

test('CR-041: the record keeps every getter key and gives the Sample Catalog names in fields', () => {
  const record = typesettingRecord(meta);
  assert.equal(record.document.roman['和欧文間ｽﾍﾟｰｽ'], '1');
  assert.equal(record.document.roman['行頭禁則文字'], '、。=）', 'a value may hold =');
  assert.deepEqual(record.document.fields.typesetting, { justification: 1, westernTight: 1, westernSpace: 1, kinsoku: 1, japaneseFontHalfAlnum: 0, lineStartForbidden: '、。=）' });
  assert.deepEqual(record.document.fields.font, { japaneseName: 'ＭＳ 明朝', westernName: 'Times New Roman', digitFont: 11, size: 12, sizeUnit: 3, scaleY: 100, scaleX: 100 });
  assert.deepEqual(record.document.fields.margin, { top: 25, bottom: 25, left: 20, right: 20, unit: 1 });
  // CR-043 (0.52.0): every key of GetDocumentStylePage, with the Sample Catalog page number names in fields.
  assert.deepEqual(record.document.page, { 'ﾍﾟｰｼﾞ番号位置': '2', 'ﾍﾟｰｼﾞ番号飾り': '- ? -', '番号初期値': '-9', '和文ﾌｫﾝﾄ名': 'ＭＳ ゴシック' });
  assert.deepEqual(record.document.fields.page, { position: 2, decoration: '- ? -', start: -9 });
  assert.deepEqual(record.pageStyles.map(style => [style.number, style.name, style.fields.margin.top]), [[1, '研究者データ', 21], [2, '提案書', 25]]);
  assert.equal(record.pageCount, 3);
  assert.deepEqual(record.editingScreen, { opened: 3, walked: 1 });
  // Page 1 reads the same as 提案書 and as the document style; page 2 only as 研究者データ.
  assert.deepEqual(record.pages.map(page => [page.page, page.cursor?.row ?? null, page.matchingPageStyles, page.matchesDocumentStyle]), [[1, 1, [2], true], [2, 2, [1], false], [3, null, [], false]]);
  assert.equal(record.pages[2].error, '引数の値が不適切です。');
  assert.deepEqual(record.frames, []);
  assert.equal(typesettingFields('font', { '数字ﾌｫﾝﾄ名': '10' }).digitFont, 10, 'the page style font getter of the help names it 数字フォント名');
});

test('CR-041: frames, a refused getter and a stopped readback are recorded', () => {
  const record = typesettingRecord({ ...meta, 'ts.frame.2.at': '7|1|枠|名', 'ts.frame.2.roman.和欧文間ｽﾍﾟｰｽ': '0', 'ts.frame.2.roman.文字揃え': '1', 'ts.frame.2.font.error': 'x', 'ts.pageStyles.error': 'y' });
  assert.deepEqual(record.frames.map(frame => [frame.slot, frame.id, frame.page, frame.name, frame.fields.typesetting, frame.font]), [[2, 7, 1, '枠|名', { westernSpace: 0 }, { error: 'x' }]]);
  assert.equal(record.frames[0].roman['文字揃え'], '1', 'keys without a Sample Catalog name stay in the raw group');
  assert.equal(record.pageStylesError, 'y');
  assert.deepEqual(typesettingRecord({ 'ts.error': 'z' }), { error: 'z' });
  assert.equal(typesettingRecord({ ...meta, 'ts.error': 'z' }).error, 'z');
});

test('CR-041: the PDF Catalog takes typesettingReadback per document, true only', () => {
  const doc = extra => ({ id: 'existing', file: 'inputs/existing.jtd', sha256: '0'.repeat(64), ...extra });
  assert.equal(validatePdfCatalog({ schemaVersion: 1, kind: 'pdf-from-jtd', id: 'ts', documents: [doc({ typesettingReadback: true, headerFooterReadback: true })] }).ok, true);
  assert.throws(() => validatePdfCatalog({ schemaVersion: 1, kind: 'pdf-from-jtd', id: 'ts', documents: [doc({ typesettingReadback: false })] }));
  assert.throws(() => validatePdfCatalog({ schemaVersion: 1, kind: 'pdf-from-jtd', id: 'ts', typesettingReadback: true, documents: [doc()] }), 'not a catalog-wide switch');
  assert.ok(PDF_EXPORT_FIELDS.includes('typesettingReadback'));
});

test('CR-041: exportPdf reads the settings after the PDF and before the other readbacks, and records them', async t => {
  const dir = await scratch(t), exe = path.join(dir, 'fake.exe'), jtd = path.join(dir, 'a.jtd'), pdf = path.join(dir, 'a.pdf');
  await fs.writeFile(exe, 'fake'); await fs.writeFile(jtd, jtdBytes('a'));
  const seen = [];
  const launch = async (_exe, macroPath) => {
    const source = await fs.readFile(macroPath, 'ascii'); seen.push(source);
    const nonce = /nonce=([0-9a-f-]{36})/.exec(source)[1];
    await fs.writeFile(pdf, fakePdf);
    const lines = [`nonce=${nonce}`, 'sheets=1', 'documentMacros=0', ...Object.entries(meta).map(([k, v]) => `${k}=${v}`), 'status=ok'];
    await fs.writeFile(path.join(path.dirname(macroPath), 'result.txt'), utf16(lines.join('\r\n') + '\r\n'));
    await fs.writeFile(path.join(path.dirname(macroPath), 'done.txt'), nonce);
    return { pid: 1 };
  };
  const adapter = new MacroAdapter({ exe, lockPath: path.join(dir, 'runner.lock'), launch, timeoutMs: 1000 });
  await assert.rejects(adapter.exportPdf({ jtd, pdf, workDir: path.join(dir, 'w0'), typesettingReadback: true }), /existing JTD/);
  const record = await adapter.exportPdf({ jtd, pdf, workDir: path.join(dir, 'w1'), existing: true, typesettingReadback: true, headerFooterReadback: true });
  const source = seen[0];
  assert.ok(source.indexOf('SaveDocument(') < source.indexOf('%phase="typesetting"') && source.indexOf('%phase="typesetting"') < source.indexOf('%phase="header-footer"') && source.indexOf('%phase="header-footer"') < source.indexOf('%doc.Close(3)'));
  assert.equal(record.typesetting.document.fields.typesetting.japaneseFontHalfAlnum, 0);
  assert.equal(record.jtdUnchanged, true);
  const plain = await adapter.exportPdf({ jtd, pdf: path.join(dir, 'b.pdf'), workDir: path.join(dir, 'w2'), existing: true }).catch(error => error);
  assert.ok(!seen[1].includes('%phase="typesetting"'));
  assert.equal(plain.typesetting, undefined);
});

test('CR-041: runPdfCatalog passes typesettingReadback and writes typesetting to the document result', async t => {
  const dir = await scratch(t), inputs = path.join(dir, 'in'), out = path.join(dir, 'out');
  await fs.mkdir(path.join(inputs, 'inputs'), { recursive: true });
  const bytes = jtdBytes('existing'); await fs.writeFile(path.join(inputs, 'inputs', 'existing.jtd'), bytes);
  const calls = [];
  const adapter = { async waitForExit() { return 0; },
    async exportPdf({ jtd, pdf, workDir, typesettingReadback = false }) {
      calls.push(typesettingReadback);
      await fs.mkdir(workDir); await fs.writeFile(pdf, fakePdf);
      const hash = sha256(await fs.readFile(jtd));
      return { path: pdf, bytes: fakePdf.length, sha256: sha256(fakePdf), pages: 1, pagesMethod: 'fake', jtdSha256: hash, jtdSha256AfterClose: hash, jtdUnchanged: true, durationMs: 1, sheets: 1, documentMacros: 0, macro: {}, sheetPdfs: [],
        ...(typesettingReadback ? { typesetting: typesettingRecord(meta) } : {}) };
    } };
  const catalog = { schemaVersion: 1, kind: 'pdf-from-jtd', id: 'ts-run', documents: [{ id: 'existing', file: 'inputs/existing.jtd', sha256: sha256(bytes), typesettingReadback: true }] };
  await runPdfCatalog(catalog, inputs, out, { adapter });
  const results = JSON.parse(await fs.readFile(path.join(out, 'execution-results.json'), 'utf8'));
  assert.deepEqual(calls, [true]);
  assert.equal(results.results[0].outcome, 'PDF_SAVED');
  assert.deepEqual(results.results[0].typesetting.pages.map(page => page.matchingPageStyles), [[2], [1], []]);
});
