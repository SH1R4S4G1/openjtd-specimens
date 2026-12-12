import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compileCatalog } from '../src/sample-catalog.mjs';
import { headerLayoutMacro, verifyHeaderLayout } from '../src/header-layout.mjs';
import { headerFooterRecord } from '../src/adapters/macro.mjs';

// CR-037: a header or footer kept but not attached (付ける 0), and the readback of an existing document's settings.
const text = '第一段落の本文\n第二段落の本文\n第三段落の本文';
const q = s => JSON.stringify(s);

test('CR-037: print false compiles to the header layout with enabled 0 and sets 付ける 0', () => {
  const catalog = JSON.parse(readFileSync(new URL('../examples/agent/60-header-footer-print.json', import.meta.url), 'utf8'));
  const jobs = Object.fromEntries(compileCatalog(catalog).jobs.map(job => [job.sampleId, job.recipe.samples.at(-1).headerLayout]));
  assert.deepEqual(jobs['header-right-not-printed'], { position: 1, odd: { right: '別紙２' }, enabled: 0 });
  assert.deepEqual(jobs['header-right-printed'], { position: 1, odd: { right: '別紙２' } });
  assert.deepEqual(jobs['footer-center-not-printed'], { position: 2, odd: { center: '中央脚部' }, enabled: 0 });
  const { apply } = headerLayoutMacro({ text, layout: jobs['header-right-not-printed'], q });
  assert.ok(apply.includes('HeaderFooterEach(1,0,20,1,"","","別紙２")'));
  assert.ok(headerLayoutMacro({ text, layout: jobs['header-right-printed'], q }).apply.includes('HeaderFooterEach(1,1,20,1,"","","別紙２")'));
});

test('CR-037: a slot that is not attached reads 付ける 0 with its strings, and its jump stays in the body', () => {
  const layout = { position: 1, odd: { right: '別紙２' }, enabled: 0 }, meta = {};
  for (const stage of ['before-save', 'reopened']) {
    const base = `headerLayout.${stage}.`;
    Object.assign(meta, { [base + 'oddEven']: '0', [base + 'distribution']: '0', [base + 'page.1.area']: '1', [base + 'page.1.number']: '1', [base + 'page.1.lines']: '3',
      [base + 'page.1.text.1']: '第一段落の本文', [base + 'page.1.text.2']: '第二段落の本文', [base + 'page.1.text.3']: '第三段落の本文', [base + 'bodyArea']: '1', [base + 'bodyLines']: '3',
      [base + 'body.1']: '第一段落の本文', [base + 'body.2']: '第二段落の本文', [base + 'body.3']: '第三段落の本文' });
    for (let p = 1; p <= 4; p++) ['' + (p === 1 ? 0 : 0), '20', '1', '', '', p === 1 ? '別紙２' : ''].forEach((v, n) => { meta[`${base}each.${p}.${n}`] = v; });
  }
  assert.deepEqual(verifyHeaderLayout(meta, { text, layout }).differences, []);
  assert.equal(verifyHeaderLayout({ ...meta, 'headerLayout.reopened.each.1.0': '1' }, { text, layout }).proof.passed, false, '付ける must stay 0');
  assert.equal(verifyHeaderLayout({ ...meta, 'headerLayout.reopened.each.1.5': '' }, { text, layout }).proof.passed, false, 'the string must stay');
  assert.equal(verifyHeaderLayout({ ...meta, 'headerLayout.before-save.page.1.area': '4' }, { text, layout }).proof.passed, false, 'no header area');
});

test('CR-037: the header/footer readback of an existing document becomes a record by getter key and page', () => {
  const meta = { 'hf.each.1.付ける': '0', 'hf.each.1.文字列3': '別紙２', 'hf.each.2.付ける': '1', 'hf.arrangement.振り分け': '0', 'hf.pageStyles.1': '標準', 'hf.pages': '2',
    'hf.page.1.1.area': '1', 'hf.page.1.1.text': '本文\u001f', 'hf.page.1.2.area': '5', 'hf.page.1.2.text': '1\u001f' };
  const record = headerFooterRecord(meta);
  assert.deepEqual(record.each[1], { '付ける': '0', '文字列3': '別紙２' });
  assert.deepEqual(record.each[12], {});
  assert.equal(record.pageCount, 2);
  assert.deepEqual(record.pages, [{ page: 1, position: 1, area: 1, text: ['本文'] }, { page: 1, position: 2, area: 5, text: ['1'] }]);
  assert.deepEqual(headerFooterRecord({ 'hf.error': 'x' }), { error: 'x' });
});

test('CR-037 (0.49.1): the readback records the editing screen the document opened in', () => {
  assert.deepEqual(headerFooterRecord({ 'hf.screen': '2', 'hf.pages': '1' }).editingScreen, { opened: 2, walked: 1 });
  assert.equal(headerFooterRecord({ 'hf.pages': '1' }).editingScreen, undefined);
});
