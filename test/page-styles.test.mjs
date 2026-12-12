import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validatePageStyles, expectedPages, pageStylesMacro, verifyPageStyles, paperName } from '../src/page-styles.mjs';
import { validateSheets, sheetsMacro, verifySheets, sheetText } from '../src/sheets.mjs';
import { compileCatalog } from '../src/sample-catalog.mjs';
import { compileSample, macroString } from '../src/adapters/macro.mjs';
import { expandExperiment } from '../src/experiment.mjs';

const example = JSON.parse(readFileSync(new URL('../examples/agent/45-page-styles-and-sheets.json', import.meta.url), 'utf8'));
const text = '第一段落の本文です。\n第二段落の本文です。\n第三段落の本文です。\n第四段落の本文です。';
const wide = { name: '横', paper: 'A4', orientation: 2, margin: [20, 20, 20, 20] }, pitch = { name: '行送り', paper: 'B5', orientation: 1, margin: [15, 15, 15, 15], chars: 36, lines: 30 };
const documentStyle = { paper: 'A4 単票・縦方向', margin: [30, 30, 30, 30], chars: 40, lines: 40 };

test('CR-021: page styles validate names, papers, margins and switches in paragraph order', () => {
  const trial = validatePageStyles({ definitions: [wide, pitch], switches: [{ paragraph: 1, style: '横' }, { paragraph: 2, style: '行送り' }, { paragraph: 3, style: null }] }, text);
  assert.deepEqual(expectedPages(trial, 4), [{ style: null, page: 1 }, { style: '横', page: 2 }, { style: '行送り', page: 3 }, { style: null, page: 4 }]);
  const bad = (trial, pattern) => assert.throws(() => validatePageStyles(trial, text), pattern);
  bad({ definitions: [wide], switches: [{ paragraph: 2, style: '横' }, { paragraph: 1, style: null }] }, /switch paragraphs must increase/);
  bad({ definitions: [wide], switches: [{ paragraph: 0, style: '横' }] }, /switch paragraphs must increase within 1\.\.3/);
  bad({ definitions: [wide], switches: [{ paragraph: 1, style: '縦' }] }, /must be a defined page style or null/);
  bad({ definitions: [wide], switches: [{ paragraph: 1, style: null }] }, /a switch must change the page style/);
  bad({ definitions: [{ ...wide, chars: 40 }], switches: [{ paragraph: 1, style: '横' }] }, /give chars and lines together/);
  bad({ definitions: [wide, wide], switches: [{ paragraph: 1, style: '横' }] }, /unique page style name/);
  assert.throws(() => validatePageStyles({ definitions: [wide], switches: [{ paragraph: 1, style: '横' }] }, '一段落だけ'), /2\.\.8 paragraphs/);
  assert.equal(paperName('B5', 1), 'B5 単票・縦方向'); assert.equal(paperName('A4', 2), 'A4 単票・横方向');
});

test('CR-021: the macro registers each style and switches from each paragraph to the end', () => {
  const { apply, snapshot } = pageStylesMacro({ text, trial: { definitions: [wide, pitch], switches: [{ paragraph: 2, style: '行送り' }, { paragraph: 3, style: null }] }, q: macroString });
  const lines = apply.join('\n');
  assert.match(lines, /AddPageStyleMode\(Char\(27178,5\)\)\nPageStylePaper\("A4 " & Char\(21336,5\)/);
  assert.ok(apply.includes('PageStyleMargin(20,20,20,20,1)') && apply.includes('PageStyleLayout(36,30,,,,1,1)') && apply.filter(l => l === 'AddPageStyle()').length === 2);
  const switchAt = apply.indexOf('NextParagraph(2)');
  assert.deepEqual(apply.slice(switchAt + 1, switchAt + 6), ['RangeMode(3)', 'RangeStart()', 'JumpEnd()', 'RangeEnd(1,1)', 'PageStyle(Char(34892,5) & Char(36865,5) & Char(12426,5))']);
  assert.ok(apply.includes('CancelPageStyle()'));
  const read = snapshot('before-save');
  assert.ok(read.includes('%pl=GetPageStyleList(1)') && read.filter(l => l === '%pp=GetPageStylePaper()').length === 4);
  assert.ok([...apply, ...read].every(l => !/[^\x00-\x7f]/.test(l)));
});

// What the macro prints for these pages: [style per paragraph, page per paragraph].
function pageMeta(trial, { change = {}, list = trial.definitions.map(d => d.name) } = {}) {
  const meta = {}, expected = expectedPages(validatePageStyles(trial, text), 4);
  for (const stage of ['before-save', 'reopened']) {
    const b = `pageStyle.${stage}.`;
    meta[b + 'listCount'] = String(list.length); list.forEach((n, i) => { meta[`${b}list.${i + 1}`] = n; });
    text.split('\n').forEach((line, p) => {
      const style = trial.definitions.find(d => d.name === expected[p].style);
      Object.assign(meta, { [`${b}${p}.page`]: String(expected[p].page), [`${b}${p}.char`]: line[0], [`${b}${p}.paper`]: style ? paperName(style.paper, style.orientation) : documentStyle.paper });
      (style ? style.margin : documentStyle.margin).forEach((m, n) => { meta[`${b}${p}.margin.${n}`] = String(m); });
      [style?.chars ?? 40, style?.lines ?? 40, 1].forEach((v, n) => { meta[`${b}${p}.layout.${n}`] = String(v); });
    });
  }
  return Object.assign(meta, change);
}

test('CR-021: page styles are verified paragraph by paragraph against the style that applies there', () => {
  const trial = { definitions: [wide, pitch], switches: [{ paragraph: 1, style: '行送り' }, { paragraph: 3, style: null }] };
  const ok = verifyPageStyles(pageMeta(trial), { text, trial, documentStyle });
  assert.deepEqual(ok.differences, []); assert.equal(ok.proof.version, 1); assert.deepEqual(ok.snapshots['before-save'].paragraphs.map(p => [p.style, p.page]), [[null, 1], ['行送り', 2], ['行送り', 2], [null, 3]]);
  const wrong = verifyPageStyles(pageMeta(trial, { change: { 'pageStyle.reopened.2.page': '3', 'pageStyle.before-save.1.margin.0': '30' }, list: ['横'] }), { text, trial, documentStyle });
  assert.deepEqual(wrong.differences.map(d => [d.phase, d.field]), [['before-save', 'pageStyles.list'], ['before-save', 'paragraph.1.margin'], ['reopened', 'pageStyles.list'], ['reopened', 'paragraph.2.page'], ['reopened', 'pageStyles']]);
});

test('CR-021: sheets come from text files, keep their captions and texts, and the saved current sheet is checked', () => {
  const trial = validateSheets({ mainCaption: '本文', items: [{ caption: '別紙一', text: '一行目\n二行目' }], current: 2 });
  assert.equal(sheetText(trial.items[0]).toString('utf8'), '\uFEFF一行目\r\n二行目\r\n');
  assert.throws(() => validateSheets({ items: [{ caption: 'Sheet1', text: 'x' }] }), /unique sheet caption/);
  assert.throws(() => validateSheets({ items: [{ caption: 'a', text: 'x' }], current: 3 }), /current must be 1\.\.2/);
  assert.throws(() => validateSheets({ items: [{ caption: 'a', text: ' 空白' }] }), /without tabs or leading and trailing spaces/);
  const m = sheetsMacro({ trial, q: macroString, files: ['C:\\w\\sheet-2.txt'] });
  assert.ok(m.apply.includes('AddSheet("C:\\w\\sheet-2.txt","",10,"Auto")') && m.apply.includes('ChangeCurrentSheet(2)'));
  assert.deepEqual(m.beforeSave, ['ChangeCurrentSheet(2)']); assert.equal(m.afterReopen.at(-1), 'ChangeCurrentSheet(1)');
  const meta = { 'sheets.opened.caption': '別紙一' };
  for (const stage of ['before-save', 'reopened']) Object.assign(meta, { [`sheets.${stage}.count`]: '2', [`sheets.${stage}.1.kind`]: '1', [`sheets.${stage}.1.caption`]: '本文', [`sheets.${stage}.2.kind`]: '2', [`sheets.${stage}.2.caption`]: '別紙一', [`sheets.${stage}.2.lines`]: '2', [`sheets.${stage}.2.line.1`]: '一行目', [`sheets.${stage}.2.line.2`]: '二行目' });
  assert.deepEqual(verifySheets(meta, { trial }).differences, []);
  const opened = verifySheets({ ...meta, 'sheets.opened.caption': '本文' }, { trial });
  assert.deepEqual(opened.differences.map(d => d.field), ['sheets.current']);
});

test('CR-021: the compiler makes isolated page style and sheet trials, and the macro sets the sheet around save and reopen', () => {
  const jobs = compileCatalog(example).jobs;
  assert.deepEqual(jobs.map(j => j.capabilities.filter(c => ['page-style', 'document-sheets'].includes(c))), [['page-style'], ['page-style'], ['document-sheets']]);
  const base = structuredClone(example.samples[0]);
  const compile = mutate => { const s = structuredClone(base); mutate(s.document); return () => compileCatalog({ schemaVersion: 1, id: 'p', samples: [s] }); };
  assert.throws(compile(d => { d.frames = [{ name: 'f', left: 30, top: 30, width: 30, height: 20, text: '枠' }]; }), /pageStyles and sheets combine only with each other/);
  assert.throws(compile(d => { delete d.pageStyleSwitches; }), /pageStyles and pageStyleSwitches go together/);
  const sheetJob = jobs[2], plan = expandExperiment(sheetJob.recipe), spec = plan.samples.find(s => s.sheets);
  const source = compileSample({ nonce: '00000000-0000-0000-0000-000000000000', output: 'C:\\w\\document.jtd', text: plan.text, settings: {}, features: spec.features, layoutPriority: spec.layoutPriority, sheets: spec.sheets, sheetFiles: ['C:\\w\\sheet-2.txt', 'C:\\w\\sheet-3.txt'], resultPath: 'C:\\w\\r.txt', bodyPath: 'C:\\w\\b.txt', donePath: 'C:\\w\\d.txt' }).split('\r\n');
  const save = source.findIndex(l => l.startsWith('SaveDocument(')), reopen = source.findIndex((l, i) => i > save && l.startsWith('OpenDocumentFile('));
  assert.equal(source[save - 2], 'ChangeCurrentSheet(2)');
  assert.ok(source[reopen + 1].startsWith('%si=GetCurrentSheetItem()') && source[reopen + 3] === 'ChangeCurrentSheet(1)');
});
