import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compileCatalog } from '../src/sample-catalog.mjs';
import { validateOperations, verifyRangeReadback, rangeMacro } from '../src/ranges.mjs';

// CR-045: the western font of the document and of a range of half-width characters.
const example = JSON.parse(readFileSync(new URL('../examples/agent/65-character-western-font.json', import.meta.url), 'utf8'));
const q = s => JSON.stringify(s);
const text = '数字123と和文';
const targets = [{ id: 'digits', kind: 'text', start: 2, end: 5, expected: '123' }, { id: 'words', kind: 'text', start: 5, end: 8, expected: 'と和文' }];
const op = extra => ({ target: 'digits', type: 'character', attribute: 'westernFont', mode: 'set', ...extra });

test('CR-045: example 65 compiles to 16 documents with the document western font and the range western font', () => {
  const jobs = Object.fromEntries(compileCatalog(example).jobs.map(job => [job.sampleId, job.recipe.samples.at(-1)]));
  assert.equal(Object.keys(jobs).length, 16);
  assert.equal(jobs['font-west-tnr-jfha0-run-none'].features.font.westernName, 'Times New Roman');
  assert.equal(jobs['font-west-10-jfha1-run-none'].features.font.westernName, 10);
  assert.deepEqual(jobs['font-west-tnr-jfha0-run-jp-gothic'].operations, [{ target: 'range-0', type: 'character', attribute: 'westernFont', mode: 'set', value: 10, japaneseName: 'ＭＳ ゴシック' }]);
  assert.deepEqual(jobs['font-west-10-jfha1-run-west-tnr'].operations[0].value, 'Times New Roman');
  assert.equal(jobs['font-west-tnr-jfha1-run-west-tnr'].layoutReadback, 'characters');
});

test('CR-045: the font forms Ichitaro does not keep are refused', () => {
  assert.deepEqual(validateOperations([op({ value: 'Times New Roman' })], targets)[0].value, 'Times New Roman');
  assert.equal(validateOperations([op({ value: 10, japaneseName: 'ＭＳ 明朝' })], targets)[0].japaneseName, 'ＭＳ 明朝');
  for (const [bad, pattern] of [
    [{ target: 'digits', type: 'character', attribute: 'fontName', mode: 'set', value: 'ＭＳ ゴシック' }, /does not reach half-width/],
    [op({ value: 10 }), /needs japaneseName/],
    [op({ value: 'Times New Roman', japaneseName: 'ＭＳ ゴシック' }), /only with westernFont 10/],
    [op({ target: 'words', value: 'Times New Roman' }), /half-width characters/],
    [op({ value: 11, japaneseName: 'ＭＳ 明朝' }), /font name/],
  ]) assert.throws(() => validateOperations([bad], targets), pattern, JSON.stringify(bad));
  // The Japanese font alone still works on full-width characters.
  assert.equal(validateOperations([{ target: 'words', type: 'character', attribute: 'fontName', mode: 'set', value: 'ＭＳ ゴシック' }], targets).length, 1);
  const catalogOf = font => ({ schemaVersion: 1, id: 'w', samples: [{ id: 's1', title: 't', purpose: 't', feature: 'document-font', expected: [{ property: 'x', value: 1 }], document: { kind: 'text', text: '本文', font } }] });
  assert.throws(() => compileCatalog(catalogOf({ westernName: 11 })), /between 10 and 10/);
  assert.equal(compileCatalog(catalogOf({ westernName: 'Times New Roman' })).jobs[0].recipe.samples.at(-1).features.font.westernName, 'Times New Roman');
});

test('CR-045: the macro calls Font with the western font third, and the Japanese font only beside 10', () => {
  const lines = ops => rangeMacro({ text, targets, operations: validateOperations(ops, targets), q }).apply;
  assert.ok(lines([op({ value: 'Times New Roman' })]).includes('Font(,,"Times New Roman")'));
  assert.ok(lines([op({ value: 10, japaneseName: 'ＭＳ 明朝' })]).includes('Font("ＭＳ 明朝",,10)'));
});

// Per-character readback as the range walk records it (as in test/ranges.test.mjs), with the font names as read on the real machine.
const attributes = '和文フォント名,和文スタイル名,欧文フォント名,欧文スタイル名,文字サイズ,縦拡大率,横拡大率,行送り調整,文字色,回転角,傍点,反転,中抜き,影文字,影文字色,アンダーライン,取消ライン,アッパーライン,文字囲い,塗りつぶし,飾り色,字間,字間単位,ベースシフト量,ベースシフト量単位,ベース位置'.split(',');
function synthetic(after) {
  const meta = {};
  const chars = Array.from(text, (t, i) => ({ text: t, attr: { ...Object.fromEntries(attributes.map(k => [k, '0'])), '和文フォント名': 'ＭＳ 明朝', '和文スタイル名': '標準', '欧文フォント名': '和文ﾌｫﾝﾄ', '欧文スタイル名': '和文ﾌｫﾝﾄ', '文字サイズ': '10.5', '縦拡大率': '100', '横拡大率': '100', '字間単位': '1' },
    info: { ルビ: 'FALSE', 均等割付: 'FALSE', 密着割付: 'FALSE', IsCloselySpacing: 'FALSE', IsEvenlySpacing: 'FALSE' }, position: { page: '1', row: '1', column: String(i + 1) }, type: '21', geometry: { 'X方向位置': String(30 + i * 3.7), 'Y方向位置': '35', 'ページ番号': '1' } }));
  const emit = stage => { chars.forEach((c, i) => { for (const [group, fields] of Object.entries(c)) { if (group === 'text' || group === 'type') meta[`range.${stage}.${i}.${group}`] = fields; else for (const [key, v] of Object.entries(fields)) meta[`range.${stage}.${i}.${group}.${key}`] = v; } }); meta[`range.${stage}.end.0`] = `/0/1/1/1/${text.length + 1}`; };
  emit('initial');
  meta['range.step-1.selected'] = '123'; meta['range.step-1.cursor'] = '1/1/3';
  for (let j = 2; j < 5; j++) Object.assign(chars[j].attr, after);
  emit('step-1'); emit('before-save'); emit('reopened');
  return meta;
}
const western = { '和文フォント名': '変更しない', '和文スタイル名': '変更しない', '欧文フォント名': 'Times New Roman', '欧文スタイル名': '標準' };
const japanese = { '和文フォント名': 'ＭＳ ゴシック', '和文スタイル名': '標準', '欧文フォント名': '和文ﾌｫﾝﾄ', '欧文スタイル名': '和文ﾌｫﾝﾄ' };

test('CR-045: the readback accepts the two forms Ichitaro reads, with the style names that follow them', () => {
  const verify = (after, ops) => verifyRangeReadback(synthetic(after), { text, targets, operations: validateOperations(ops, targets) });
  assert.equal(verify(western, [op({ value: 'Times New Roman' })]).proof.passed, true);
  assert.equal(verify(japanese, [op({ value: 'ＭＳ ゴシック' })]).proof.passed, true, 'a Japanese font given as western reads as that Japanese font');
  assert.equal(verify(japanese, [op({ value: 10, japaneseName: 'ＭＳ ゴシック' })]).proof.passed, true);
  assert.equal(verify(western, [op({ value: 10, japaneseName: 'ＭＳ ゴシック' })]).proof.passed, false);
  assert.equal(verify({ ...western, '和文スタイル名': '標準' }, [op({ value: 'Times New Roman' })]).proof.passed, false, 'the unused side carries the same mark');
  assert.equal(verify({ ...western, '文字サイズ': '12' }, [op({ value: 'Times New Roman' })]).proof.passed, false, 'other attributes stay');
  assert.equal(verify(western, [op({ value: 'Times New Roman' })]).proof.checks[0].strength, 'western-and-japanese-font-as-read-and-unrequested-state');
});
