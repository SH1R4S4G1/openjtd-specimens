import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compileCatalog } from '../src/sample-catalog.mjs';
import { headerLayoutMacro, verifyHeaderLayout, slotText, HEADER_LAYOUT_AREAS } from '../src/header-layout.mjs';
import { headerFooterRecord } from '../src/adapters/macro.mjs';

// CR-042: side-margin slots (left 3, right 4), their distance and the size of their characters.
const text = '第一段落の本文\n第二段落の本文\n第三段落の本文';
const q = s => JSON.stringify(s);
const marks = '○' + '　'.repeat(15) + '○';
const example = JSON.parse(readFileSync(new URL('../examples/agent/63-header-side-slots.json', import.meta.url), 'utf8'));
const layouts = Object.fromEntries(compileCatalog(example).jobs.map(job => [job.sampleId, job.recipe.samples.at(-1).headerLayout]));
const catalogOf = (headerFooter, feature = 'header-layout') => ({ schemaVersion: 1, id: 'side', samples: [{ id: 's1', title: '欄', purpose: '試し', feature, expected: [{ property: 'x', value: 1 }], document: { kind: 'paragraphs', text, headerFooter } }] });

test('CR-042: side margins compile to positions 3 and 4 with top, center and bottom as strings 1..3', () => {
  assert.deepEqual(layouts['left-center-marks'], { position: 3, odd: { center: marks } });
  assert.deepEqual(layouts['left-top-5-0mm'], { position: 3, odd: { left: '左の上の欄' }, margin: 0 });
  assert.deepEqual(layouts['left-bottom-5-10mm'], { position: 3, odd: { right: '左の下の欄' }, margin: 10 });
  assert.deepEqual(layouts['right-bottom-marks-13pt-10mm'], { position: 4, odd: { right: marks }, margin: 10, size: 13 });
  assert.deepEqual(layouts['header-center-13pt'], { position: 1, odd: { center: '上の欄の字' }, size: 13 });
  assert.equal(compileCatalog(example).jobs.length, 8);
});

test('CR-042: the catalog rejects mixed slot names, side even pages, a size without an attached slot, and outer spaces', () => {
  for (const [headerFooter, pattern] of [
    [{ position: 'left-margin', text: '左' }, /top, center and bottom/],
    [{ position: 'header', top: '上' }, /left-margin or right-margin/],
    [{ position: 'left-margin', center: '左', evenPages: { center: '偶' } }, /evenPages|even/],
    [{ position: 'left-margin', center: '左', sizePt: 13, print: false }, /sizePt/],
    [{ position: 'left-margin', center: '　左' }, /pattern|must match|characters/],
    [{ position: 'left-margin', center: '左', sizePt: 13.2 }, /multiple/],
    [{ position: 'left-margin', center: '左', marginMm: 51 }, /maximum|at most|50/],
  ]) assert.throws(() => compileCatalog(catalogOf(headerFooter)), pattern, JSON.stringify(headerFooter));
  // A header string with a full-width space inside moves to the header layout trial (the text-only trial is unchanged).
  const job = compileCatalog(catalogOf({ position: 'header', text: '別紙　２' })).jobs[0].recipe.samples.at(-1);
  assert.deepEqual(job.headerLayout, { position: 1, odd: { left: '別紙　２' } });
  assert.equal(compileCatalog(catalogOf({ position: 'header', text: '別紙２' }, 'document-header')).jobs[0].recipe.samples.at(-1).headerLayout, undefined);
  assert.ok(slotText(marks) && !slotText('○' + '　'.repeat(23) + '○') && !slotText('a b'));
});

test('CR-042: the macro sets the margin and puts the size on the slot characters only inside the slot area', () => {
  const { apply, snapshot } = headerLayoutMacro({ text, layout: layouts['right-bottom-marks-13pt-10mm'], q });
  assert.ok(apply.includes(`HeaderFooterEach(4,1,10,1,"","",${q(marks)})`));
  const jump = apply.indexOf('JumpHeaderFooter(4,1)');
  assert.ok(jump > apply.lastIndexOf('SetHeaderFooter()') - 1 && apply[jump + 1] === 'if GetCursorArea() = 7 then' && apply[jump + 3] === 'CharacterAttribute(,,,,13)');
  assert.ok(!apply.some(line => /HeaderFooterArrangement\(.*,1,13/.test(line)), 'the arrangement size is not used');
  assert.ok(!headerLayoutMacro({ text, layout: layouts['left-center-marks'], q }).apply.some(line => line.startsWith('CharacterAttribute')));
  assert.ok(snapshot('before-save').some(line => line.includes('page.1.size=')));
  assert.deepEqual(HEADER_LAYOUT_AREAS, { 1: 4, 2: 5, 3: 6, 4: 7 });
});

test('CR-042: the readback checks the side area, the margin and the size', () => {
  const layout = layouts['right-bottom-marks-13pt-10mm'], meta = {};
  for (const stage of ['before-save', 'reopened']) {
    const base = `headerLayout.${stage}.`;
    Object.assign(meta, { [base + 'oddEven']: '0', [base + 'distribution']: '0', [base + 'page.1.area']: '7', [base + 'page.1.number']: '1', [base + 'page.1.lines']: '1', [base + 'page.1.text.1']: marks, [base + 'page.1.size']: '13',
      [base + 'bodyArea']: '1', [base + 'bodyLines']: '3', [base + 'body.1']: '第一段落の本文', [base + 'body.2']: '第二段落の本文', [base + 'body.3']: '第三段落の本文' });
    for (let p = 1; p <= 4; p++) (p === 4 ? ['1', '10', '1', '', '', marks] : ['0', '20', '1', '', '', '']).forEach((v, n) => { meta[`${base}each.${p}.${n}`] = v; });
  }
  assert.deepEqual(verifyHeaderLayout(meta, { text, layout }).differences, []);
  assert.equal(verifyHeaderLayout({ ...meta, 'headerLayout.reopened.page.1.area': '6' }, { text, layout }).proof.passed, false, 'right margin is area 7');
  assert.equal(verifyHeaderLayout({ ...meta, 'headerLayout.reopened.page.1.size': '10.5' }, { text, layout }).proof.passed, false, 'size');
  const noSize = { ...meta }; delete noSize['headerLayout.before-save.page.1.size'];
  assert.equal(verifyHeaderLayout(noSize, { text, layout }).proof.passed, false, 'a size that is not readable fails');
  assert.equal(verifyHeaderLayout({ ...meta, 'headerLayout.before-save.each.4.1': '20' }, { text, layout }).proof.passed, false, 'margin');
});

test('CR-042: the header/footer readback of an existing document records the slot size, null when not one size', () => {
  const record = headerFooterRecord({ 'hf.pages': '1', 'hf.page.1.3.area': '6', 'hf.page.1.3.text': `${marks}\u001f`, 'hf.page.1.3.size': '13', 'hf.page.1.1.area': '6', 'hf.page.1.1.text': 'x\u001f', 'hf.page.1.1.size': '' });
  assert.deepEqual(record.pages.map(page => [page.position, page.size]), [[1, null], [3, 13]]);
});

test('CR-042: the schema pattern of a slot string matches the internal check, for Latin letters too', () => {
  // The first 0.51.0 schema lost its backslashes ([^sp{C}...]): it refused s, p, C and M and let half-width spaces through.
  const schema = JSON.parse(readFileSync(new URL('../schemas/sample-catalog.schema.json', import.meta.url), 'utf8')).$defs.headerFooter.properties;
  const strings = ['Spec', 'space', 'p{C}M', marks, '左の上の欄', 'a b', '　a', 'a　', '○' + '　'.repeat(23) + '○'];
  for (const key of ['text', 'center', 'right', 'top', 'bottom']) {
    const pattern = new RegExp(schema[key].pattern, 'u');
    for (const s of strings) assert.equal(pattern.test(s), slotText(s), `${key}: ${JSON.stringify(s)}`);
  }
  for (const key of ['text', 'center', 'right']) assert.equal(schema.evenPages.properties[key].pattern, schema.text.pattern);
  assert.deepEqual(compileCatalog(catalogOf({ position: 'header', center: 'Spec' })).jobs[0].recipe.samples.at(-1).headerLayout, { position: 1, odd: { center: 'Spec' } });
});
