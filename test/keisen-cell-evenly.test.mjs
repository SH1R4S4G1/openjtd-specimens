import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compileCatalog } from '../src/sample-catalog.mjs';
import { structuredPlan, structuredMacro, verifyStructuredReadback, cellCapacity } from '../src/keisen-structured.mjs';
import { keisenMacro, validateKeisenCanvas, verifyKeisenReadback, verifyFollowing } from '../src/keisen.mjs';
import { tableGeometrySegments } from '../src/table-geometry.mjs';

// CR-046: evenly spacing in a keisen table cell, cell text up to the cell's capacity, paragraphs after the table.
const q = s => JSON.stringify(s);
const example = JSON.parse(readFileSync(new URL('../examples/agent/66-keisen-cell-evenly.json', import.meta.url), 'utf8'));
const jobs = Object.fromEntries(compileCatalog(example).jobs.map(job => [job.sampleId, job.recipe]));
const doc = extra => ({ schemaVersion: 1, id: 'cr046', samples: [{ id: 's1', title: 't', purpose: 't', feature: 'keisen-table', expected: [{ property: 'x', value: 1 }],
  document: { kind: 'keisen-table', rows: 1, columns: 2, lineType: 1, color: 'R0G0B0', columnWidths: [40, 38], leftOffset: 0, cells: [{ row: 1, column: 1, text: '項目の名前' }], ...extra } }] });
const evenly = (start, end, text, width, unit = 'character') => [{ capability: 'evenly-spacing', range: { start, end, text }, parameters: { width, unit } }];

test('CR-046: example 66 compiles the cell spacing after the texts and the paragraphs after the table', () => {
  const r = jobs['lt7-a2e'], s = r.samples.at(-1);
  assert.deepEqual(s.keisenOperations.at(-1), { type: 'tableEvenly', cell: { row: 1, column: 1 }, start: 0, end: 5, width: 20, unit: 101 });
  assert.deepEqual(r.keisenCanvas.following, [{ text: '表の後の行です。' }]);
  assert.ok(r.text.endsWith('\r\n表の後の行です。'));
  assert.equal(jobs['lt7-a2e-vertical'].samples.at(-1).features.layout.orientation, 2);
  assert.deepEqual(jobs['two-cells-evenly'].samples.at(-1).keisenOperations.filter(op => op.type === 'tableEvenly').map(op => [op.cell.column, op.start, op.end, op.width]), [[1, 0, 5, 20], [2, 2, 5, 8]]);
});

test('CR-046: a cell holds up to width/2-1 characters, and the spacing must stay inside the cell', () => {
  assert.equal(cellCapacity(40), 19);
  assert.equal(compileCatalog(doc({ cells: [{ row: 1, column: 1, text: '一'.repeat(19) }] })).jobs.length, 1);
  assert.throws(() => compileCatalog(doc({ cells: [{ row: 1, column: 1, text: '一'.repeat(20) }] })), /at most 19/);
  for (const [cells, pattern] of [
    [[{ row: 1, column: 1, text: '項目の名前', annotations: evenly(0, 5, '項目の', 16) }], /range must be/],
    [[{ row: 1, column: 1, text: '項目の名前', annotations: evenly(0, 5, '項目の名前', 40) }], /more than the 39 of text inside/],
    [[{ row: 1, column: 1, text: '項目の名前', annotations: evenly(0, 5, '項目の名前', 16, 'mm') }], /whole half-width columns/],
    [[{ row: 1, column: 1, text: '項目の名前', sizePt: 12, annotations: evenly(0, 5, '項目の名前', 16) }], /without sizePt/],
    [[{ row: 1, column: 1, text: '項目の名前', annotations: evenly(1, 2, '目', 16) }], /2 or more/],
  ]) assert.throws(() => compileCatalog(doc({ cells })), pattern, JSON.stringify(cells));
  assert.throws(() => compileCatalog(doc({ trailingParagraphs: [{ text: '後' }], blankLinesAfter: 1 })), /does not combine/);
  // Without the new fields the same table compiles as before (no tableEvenly, no following paragraphs).
  const plain = compileCatalog(doc({})).jobs[0].recipe;
  assert.ok(!plain.samples.at(-1).keisenOperations.some(op => op.type === 'tableEvenly') && plain.keisenCanvas.following === undefined);
});

test('CR-046: the macro spaces the range after the text and reads every slot of the cell and the paragraphs after the table', () => {
  const r = jobs['two-cells-evenly'], s = r.samples.at(-1), canvas = validateKeisenCanvas(r.keisenCanvas, r.text);
  const { apply, snapshot } = keisenMacro({ canvas, operations: s.keisenOperations, q });
  const spacing = apply.indexOf('EvenlySpacing(8,101,1)');
  assert.ok(apply.includes('EvenlySpacing(20,101,1)') && spacing > apply.findIndex(line => line.includes('中身の文字列の例です')));
  assert.deepEqual(apply.slice(spacing - 5, spacing), ['CursorRight(2)', 'RangeMode(1)', 'RangeStart()', 'CursorRight(3)', 'RangeEnd(1,1)'], 'the range starts 2 characters into the cell');
  const read = snapshot('before-save').join('\n');
  assert.ok(read.includes('keisen.before-save.evenly.cell-1.') && read.includes('keisen.following.before-save.2.') && read.includes('NextParagraph(7)') && read.includes('keisen.following.before-save.documentEnd'));
});

// The structured readback of a 1x1 table with text and evenly spacing, with the cursor slots as read on the real machine.
function syntheticMeta(canvas, ops, slots) {
  const plan = structuredPlan(ops, canvas), meta = {};
  const stages = [['initial', undefined], ...plan.map((s, i) => [`step-${i + 1}`, s]), ['before-save', plan.at(-1)], ['reopened', plan.at(-1)]];
  for (const [stage, step] of stages) {
    const directions = new Set(); for (const [y, x, yy] of step ? tableGeometrySegments(step.state) : []) {
      if (y === yy) { directions.add(`${y}.${x}.通常右`); directions.add(`${y}.${x + 1}.通常左`); } else { directions.add(`${y}.${x}.半角下`); directions.add(`${y + 1}.${x}.半角上`); }
    }
    for (let y = 1; y <= canvas.rows; y++) for (let x = 1; x <= canvas.columns; x++) for (const side of ['全角上', '全角下', '半角上', '半角下', '通常左', '通常右', '行間左', '行間右']) {
      const p = `keisen.${stage}.grid.${y}.${x}.${side}`; meta[p + '.線種'] = directions.has(`${y}.${x}.${side}`) ? '1' : '0'; meta[p + '.線色'] = 'R0G0B0'; meta[p + '.背景色'] = '0';
      if (['全角上', '全角下', '半角上', '半角下'].includes(side)) meta[p + '面取り'] = '0';
    }
    if (step) {
      meta[`keisen.${stage}.cellGetterMode`] = 'normal-editing';
      for (const c of step.state.cells) {
        for (const [k, v] of Object.entries({ '文字揃え': '1', '文字色': 'R0G0B0', '太字': '0', '斜体': '0', '塗りつぶし': '0', '飾り色': 'R0G0B0' })) meta[`keisen.${stage}.table.${c.id}.${k}`] = v;
        const count = step.state.rows[c.bottom] - step.state.rows[c.top] - 1, p = `keisen.${stage}.text.${c.id}.`; meta[p + 'count'] = String(count);
        for (let n = 1; n <= count; n++) meta[p + 'line.' + n] = step.anchors.filter(a => a.y === step.state.rows[c.top] + n).map(a => a.text).join('');
      }
      if (step.evenly) for (const [id] of step.evenly) slots.forEach((v, k) => { meta[`keisen.${stage}.evenly.${id}.${k}`] = v; });
    }
  }
  return meta;
}
const canvas = { rows: 5, columns: 30 }, ops = [{ type: 'table', rows: [2, 4], columns: [1, 25], lineType: 1, color: 'R0G0B0' }, { type: 'tableText', cell: { row: 1, column: 1 }, text: '項目の名前' }, { type: 'tableEvenly', cell: { row: 1, column: 1 }, start: 0, end: 5, width: 16, unit: 101 }];
// Five spaced characters 3.75 mm apart (16 columns spread over 30 mm), the spaced empty slot, then a slot that is not spaced.
const slots = ['項', '目', 'の', '名', '前'].map((c, k) => `${c}|TRUE|TRUE|${31.87 + 7.03 * k}|47.76`).concat(['|TRUE|TRUE|61.87|47.76', '|FALSE|FALSE|61.87|47.76', '|FALSE|FALSE|63.75|47.76']);

test('CR-046: the readback checks the spaced characters with both getters and records the spaced length', () => {
  const result = verifyStructuredReadback(syntheticMeta(canvas, ops, slots), { canvas, operations: ops });
  assert.deepEqual(result.differences, []);
  assert.deepEqual(result.snapshots.reopened.evenly['cell-0'], { text: '項目の名前', start: 0, end: 5, width: 16, unit: 101, marked: [true, true, true, true, true], extentMm: 30 });
  assert.equal(result.proof.checks.at(-1).strength, 'evenly-spacing-marks-per-character-and-full-grid-and-cell-attributes');
  const unmarked = slots.map((v, k) => k === 2 ? v.replace('|TRUE|TRUE|', '|FALSE|TRUE|') : v);
  assert.equal(verifyStructuredReadback(syntheticMeta(canvas, ops, unmarked), { canvas, operations: ops }).proof.passed, false, 'IsEvenlySpacing must mark every spaced character');
  assert.throws(() => structuredPlan([...ops, { type: 'tableText', cell: { row: 1, column: 1 }, text: '別' }], canvas), /after the table shape and the cell texts/);
  assert.throws(() => structuredPlan([ops[0], ops[2]], canvas), /cell text of 2 or more/);
});

test('CR-046: the paragraphs after the table are checked character by character, the last one ending at the document end', () => {
  const r = jobs['two-cells-evenly'], canvasOf = validateKeisenCanvas(r.keisenCanvas, r.text), meta = {};
  for (const stage of ['before-save', 'reopened']) {
    for (const [i, text, end] of [[1, '表の後の一つ目の行です。', '10|1/7|75,65.52'], [2, '表の後の二つ目の行です。', '0|1/8|75,71.44']]) {
      const p = `keisen.following.${stage}.${i}`; meta[p + '.at'] = `1/${6 + i}`;
      [...text].forEach((c, k) => { meta[`${p}.char.${k}`] = c; meta[`${p}.type.${k}`] = '21'; });
      meta[p + '.end'] = end;
    }
    meta[`keisen.following.${stage}.documentEnd`] = '1/8|75,71.44';
  }
  const result = verifyFollowing(meta, canvasOf);
  assert.deepEqual(result.differences, []);
  assert.deepEqual(result.snapshots.reopened.paragraphs.map(p => [p.text, p.at, p.end.type]), [['表の後の一つ目の行です。', '1/7', '10'], ['表の後の二つ目の行です。', '1/8', '0']]);
  for (const [key, value] of [['keisen.following.reopened.1.char.0', '裏'], ['keisen.following.before-save.1.end', '0|1/7|75,65.52'], ['keisen.following.reopened.2.end', '0|1/8|70,71.44']])
    assert.equal(verifyFollowing({ ...meta, [key]: value }, canvasOf).proof.passed, false, key);
  assert.equal(verifyFollowing(meta, { ...canvasOf, following: undefined }), null);
  assert.ok(structuredMacro && verifyKeisenReadback);
});
