import test from 'node:test';
import assert from 'node:assert/strict';
import { compileCatalog } from '../src/sample-catalog.mjs';
import { expandExperiment } from '../src/experiment.mjs';
import { compileSample } from '../src/adapters/macro.mjs';
import { keisenMacro, validateKeisenCanvas, verifyLineSpacing, KEISEN_SIDES } from '../src/keisen.mjs';
import { hasStructuredOperations, structuredPlan, structuredMacro, textRegion, verifyStructuredReadback } from '../src/keisen-structured.mjs';
import { tableGeometrySegments } from '../src/table-geometry.mjs';

// CR-010 (wide tables) and CR-027 (rule gaps, 改行幅 on body lines).
const table = (document, id = 's') => ({ id, title: id, purpose: '罫線表', feature: 'keisen-table', testIntent: 'comparison',
  expected: [{ property: 'table.rows', value: document.rows }, { property: 'table.columns', value: document.columns }],
  document: { kind: 'keisen-table', lineType: 1, color: 'R0G0B0', ...document } });
const compile = document => compileCatalog({ schemaVersion: 1, id: 'cr027', samples: [table(document)] }).jobs[0];
const ops = job => job.recipe.samples.find(item => item.id === 's').keisenOperations;
const error = (document, message) => assert.throws(() => compile(document), { message: `s: ${message}` });
const paths = { nonce: '00000000-0000-0000-0000-000000000000', output: 'C:/w/document.jtd', resultPath: 'C:/w/r.txt', bodyPath: 'C:/w/b.txt', donePath: 'C:/w/d.txt' };
const fullMacro = job => { const plan = expandExperiment(job.recipe), spec = plan.samples.find(item => item.id === 's');
  return compileSample({ ...paths, input: 'C:/w/baseline.jtd', text: plan.text, settings: spec.settings, layoutPriority: spec.layoutPriority ?? 'preserve', features: spec.features ?? {}, captureFeatures: true, targets: plan.targets, operations: [], keisenCanvas: plan.keisenCanvas, keisenOperations: spec.keisenOperations }); };

test('CR-010: leftOffset places the left line, widths reach the line end, and the canvas keeps a guard column when it fits', () => {
  const wide = compile({ rows: 1, columns: 2, columnWidths: [40, 20], leftOffset: 0 });
  assert.deepEqual(ops(wide)[0].columns, [1, 41, 61]);
  assert.deepEqual(wide.recipe.keisenCanvas, { rows: 5, columns: 63 });
  assert.equal(wide.recipe.text.split('\r\n')[0].length, 32);
  // To the last half-width column of a 49-character line: no guard column, 49 full-width spaces.
  const full = compile({ rows: 2, columns: 6, columnWidths: [16, 16, 16, 16, 16, 14], leftOffset: 1, style: { chars: 49, lines: 40, marginTop: 30, marginBottom: 30, marginLeft: 14, marginRight: 14, layoutPriority: 'counts' } });
  assert.deepEqual(ops(full)[0].columns, [2, 18, 34, 50, 66, 82, 96]);
  assert.deepEqual(full.recipe.keisenCanvas, { rows: 7, columns: 98 });
  assert.equal(full.recipe.text.split('\r\n')[0].length, 49);
  const end = compile({ rows: 1, columns: 3, columnWidths: [26, 26, 26], leftOffset: 1 });
  assert.deepEqual([ops(end)[0].columns.at(-1), end.recipe.keisenCanvas.columns], [80, 80]);
  // Omitted leftOffset keeps the left line at x = 3; ten columns of 2..40.
  assert.deepEqual(ops(compile({ rows: 1, columns: 2, columnWidths: [30, 30] }))[0].columns, [3, 33, 63]);
  assert.deepEqual(ops(compile({ rows: 1, columns: 10, columnWidths: [2, 4, 8, 8, 8, 8, 8, 8, 8, 10], leftOffset: 0 }))[0].columns, [1, 3, 7, 15, 23, 31, 39, 47, 55, 63, 73]);
  error({ rows: 1, columns: 3, columnWidths: [26, 26, 26], leftOffset: 2 }, 'the table must stay on the line: leftOffset + 1 + total column width <= 80 half-width columns (40 characters; got 2 + 1 + 78 = 81)');
  const untyped = table({ rows: 1, columns: 2, columnWidths: [40, 20], leftOffset: 0 });
  delete untyped.document.lineType;
  assert.throws(() => compileCatalog({ schemaVersion: 1, id: 'cr027', samples: [untyped] }), { message: 's: tables larger than 2x2, with rowHeights/columnWidths, merges, leftOffset, ruleGaps or allowPageBreak require explicit lineType and color' });
  assert.throws(() => compile({ rows: 1, columns: 11, columnWidths: Array(11).fill(4) }), { code: 'ERR_SAMPLE_SCHEMA' });
  // CR-048 (0.57.0): a column may be wider than 40 (the line is the limit); the Schema stops at 199.
  assert.deepEqual(compile({ rows: 1, columns: 2, columnWidths: [42, 4] }).recipe.samples.at(-1).keisenOperations[0].columns, [3, 45, 49]);
  assert.throws(() => compile({ rows: 1, columns: 2, columnWidths: [200, 4] }), { code: 'ERR_SAMPLE_SCHEMA' });
});

test('CR-010: wide, offset, even-column and narrow-column tables take the structured path; tables the original path accepts keep it', () => {
  const t = columns => ({ type: 'table', rows: [2, 4], columns, lineType: 1, color: 'R0G0B0' });
  for (const columns of [[1, 41, 61], [2, 28, 54, 80], [3, 23], [3, 5, 9]]) assert.equal(hasStructuredOperations([t(columns)]), true, String(columns));
  for (const columns of [[3, 7], [3, 7, 11], [5, 13, 21]]) assert.equal(hasStructuredOperations([t(columns)]), false, String(columns));
  // The structured grid is read with runtime loops; the baseline of a wide canvas too.
  const job = compile({ rows: 1, columns: 2, columnWidths: [40, 20], leftOffset: 0 });
  assert.match(fullMacro(job), /for %ky=1 to 5\r\nfor %kx=1 to 63/);
  const baseline = keisenMacro({ canvas: job.recipe.keisenCanvas, operations: [], q: JSON.stringify });
  assert.match(baseline.snapshot('reopened').join('\n'), /for %ky=1 to 5\nfor %kx=1 to 63/);
  assert.ok(baseline.snapshot('reopened').length < 100);
  // A canvas the original path reads stays unrolled (unchanged recipes and macros).
  const small = keisenMacro({ canvas: { rows: 7, columns: 13 }, operations: [], q: JSON.stringify });
  assert.ok(!small.snapshot('reopened').join('\n').includes('for %ky'));
  // The first column of the body has no guard on its left; the line end has none on its right.
  assert.doesNotThrow(() => structuredPlan([t([1, 41, 61])], { rows: 5, columns: 63 }));
  assert.doesNotThrow(() => structuredPlan([t([2, 28, 54, 80])], { rows: 5, columns: 80 }));
  assert.throws(() => structuredPlan([t([2, 28, 54, 80])], { rows: 5, columns: 79 }), /guard margin/);
});

test('CR-027: rule gaps compile last, in canvas coordinates, and are refused off the rule, inside a merge or across different spans', () => {
  const job = compile({ rows: 1, columns: 2, columnWidths: [40, 20], leftOffset: 0, ruleGaps: [{ rule: 0, from: 50, to: 60 }], cells: [{ row: 1, column: 1, text: '左' }] });
  assert.deepEqual(ops(job).map(op => op.type), ['table', 'tableText', 'ruleGap']);
  assert.deepEqual(ops(job).at(-1), { type: 'ruleGap', row: 2, from: 51, to: 61 });
  // A gap on a 2x2 default-size table goes structured (16 operations allowed).
  const small = compile({ rows: 2, columns: 2, ruleGaps: [{ rule: 1, from: 0, to: 2 }, { rule: 2, from: 2, to: 6 }] });
  assert.deepEqual(ops(small).slice(1), [{ type: 'ruleGap', row: 4, from: 3, to: 5 }, { type: 'ruleGap', row: 6, from: 5, to: 9 }]);
  assert.equal(hasStructuredOperations(ops(small)), true);
  const merged = { rows: 2, columns: 2, merges: [{ from: { row: 1, column: 1 }, to: { row: 2, column: 1 } }] };
  error({ rows: 1, columns: 2, ruleGaps: [{ rule: 2, from: 0, to: 2 }] }, 'ruleGaps[0]: rule 2 is outside the table\'s horizontal rules 0 (top) .. 1 (bottom)');
  error({ rows: 1, columns: 2, ruleGaps: [{ rule: 0, from: 4, to: 4 }] }, 'ruleGaps[0]: from and to are half-width columns from the table\'s left line, 0 <= from < to <= 8 (got from 4, to 4)');
  error({ rows: 1, columns: 2, ruleGaps: [{ rule: 0, from: 0, to: 9 }] }, 'ruleGaps[0]: from and to are half-width columns from the table\'s left line, 0 <= from < to <= 8 (got from 0, to 9)');
  error({ rows: 1, columns: 2, ruleGaps: [{ rule: 0, from: 0, to: 4 }, { rule: 0, from: 3, to: 6 }] }, 'ruleGaps[1]: overlaps ruleGaps[0] on rule 0');
  error({ ...merged, ruleGaps: [{ rule: 1, from: 0, to: 2 }] }, 'ruleGaps[0]: rule 1 has no line inside merges[0] (row 1, column 1)-(row 2, column 1)');
  error({ rows: 2, columns: 2, merges: [{ from: { row: 1, column: 1 }, to: { row: 1, column: 2 } }], ruleGaps: [{ rule: 1, from: 0, to: 2 }] }, 'ruleGaps[0]: a gap in an inner rule needs the cells above and below to span the same columns ((row 1, column 1) and (row 2, column 1) do not)');
  assert.doesNotThrow(() => compile({ ...merged, ruleGaps: [{ rule: 1, from: 4, to: 8 }] }));
});

test('CR-027: the structured plan erases drawn segments only, after everything else, and the macro uses Keisen(0) over the span', () => {
  const t = { type: 'table', rows: [2, 4, 6], columns: [3, 11, 19], lineType: 1, color: 'R0G0B0' }, canvas = { rows: 7, columns: 21 };
  const plan = structuredPlan([t, { type: 'tableText', cell: { row: 1, column: 1 }, text: '甲' }, { type: 'ruleGap', row: 4, from: 3, to: 7 }], canvas);
  assert.deepEqual(plan.at(-1).gaps, ['4,3,4,4', '4,4,4,5', '4,5,4,6', '4,6,4,7']);
  assert.equal(plan[1].gaps, undefined);
  assert.throws(() => structuredPlan([t, { type: 'ruleGap', row: 3, from: 3, to: 7 }], canvas), /horizontal rule row/);
  assert.throws(() => structuredPlan([t, { type: 'ruleGap', row: 4, from: 1, to: 7 }], canvas), /drawn rule segments/);
  assert.throws(() => structuredPlan([t, { type: 'ruleGap', row: 4, from: 3, to: 7 }, { type: 'ruleGap', row: 4, from: 5, to: 9 }], canvas), /not erased yet/);
  assert.throws(() => structuredPlan([t, { type: 'ruleGap', row: 4, from: 3, to: 7 }, { type: 'tableText', cell: { row: 1, column: 1 }, text: '甲' }], canvas), /after every other operation/);
  const macro = structuredMacro({ canvas, operations: [t, { type: 'ruleGap', row: 2, from: 15, to: 19 }], q: JSON.stringify }).apply.join('\n');
  assert.match(macro, /KeisenMode\(2,1,1\)\nJump\(1,2,15\)\nKeisenStart\(\)\nJump\(1,2,19\)\nKeisenEnd\(\)\nKeisen\(0\)\nCancelMode\(\)/);
});

test('CR-027: a gap in an inner rule joins the cells above and below for cell text; a gap in an outer rule adds that rule line', () => {
  const t = { type: 'table', rows: [2, 4, 6], columns: [3, 11, 19], lineType: 1, color: 'R0G0B0' }, canvas = { rows: 7, columns: 21 };
  const region = gap => { const step = structuredPlan([t, gap], canvas).at(-1), byId = Object.fromEntries(step.state.cells.map(c => [`${c.top}-${c.left}`, c])); return Object.fromEntries(Object.entries(byId).map(([k, c]) => [k, textRegion(step, c)])); };
  assert.deepEqual(region({ type: 'ruleGap', row: 4, from: 3, to: 7 }), { '0-0': [3, 4, 5], '0-1': [3], '1-0': [3, 4, 5], '1-1': [5] });
  assert.deepEqual(region({ type: 'ruleGap', row: 4, from: 7, to: 15 }), { '0-0': [3, 4, 5], '0-1': [3, 4, 5], '1-0': [3, 4, 5], '1-1': [3, 4, 5] });
  assert.deepEqual(region({ type: 'ruleGap', row: 2, from: 15, to: 19 }), { '0-0': [3], '0-1': [2, 3], '1-0': [5], '1-1': [5] });
  assert.deepEqual(region({ type: 'ruleGap', row: 6, from: 7, to: 15 }), { '0-0': [3], '0-1': [3], '1-0': [5, 6], '1-1': [5, 6] });
});

// Getter values for a structured table as Ichitaro would report them.
function structuredMeta(operations, canvas, change = () => {}) {
  const meta = {}, plan = structuredPlan(operations, canvas), attrs = ['文字揃え', '文字色', '太字', '斜体', '塗りつぶし', '飾り色'];
  const stages = [['initial', undefined], ...plan.map((s, i) => [`step-${i + 1}`, s]), ['before-save', plan.at(-1)], ['reopened', plan.at(-1)]];
  for (const [stage, step] of stages) {
    const lines = {};
    if (step) for (const e of tableGeometrySegments(step.state)) { const key = e.join(','); if (step.gaps?.includes(key)) continue;
      if (e[0] === e[2]) { lines[`${e[0]}.${e[1]}.通常右`] = 1; lines[`${e[0]}.${e[3]}.通常左`] = 1; } else { lines[`${e[0]}.${e[1]}.半角下`] = 1; lines[`${e[2]}.${e[1]}.半角上`] = 1; } }
    for (let y = 1; y <= canvas.rows; y++) for (let x = 1; x <= canvas.columns; x++) {
      for (const side of KEISEN_SIDES) { const p = `keisen.${stage}.grid.${y}.${x}.${side}`; meta[p + '.線種'] = lines[`${y}.${x}.${side}`] ? '1' : '0'; meta[p + '.線色'] = 'R0G0B0'; meta[p + '.背景色'] = '0'; }
      for (const side of ['全角上', '全角下', '半角上', '半角下']) meta[`keisen.${stage}.grid.${y}.${x}.${side}面取り`] = '0';
    }
    if (step) { meta[`keisen.${stage}.cellGetterMode`] = 'normal-editing';
      for (const c of step.state.cells) { for (const a of attrs) meta[`keisen.${stage}.table.${c.id}.${a}`] = a.endsWith('色') ? 'R0G0B0' : '0';
        const b = { top: step.state.rows[c.top], left: step.state.columns[c.left], right: step.state.columns[c.right] };
        const region = textRegion(step, c); meta[`keisen.${stage}.text.${c.id}.count`] = String(region.length);
        region.forEach((y, n) => { meta[`keisen.${stage}.text.${c.id}.line.${n + 1}`] = step.anchors.filter(a => a.y === y && a.x > b.left && a.x < b.right).map(a => a.text).join(''); }); } }
  }
  change(meta);
  return meta;
}

test('CR-027: the readback expects no line on the erased segments and the joined region\'s text in both cells', () => {
  const canvas = { rows: 7, columns: 21 }, operations = [{ type: 'table', rows: [2, 4, 6], columns: [3, 11, 19], lineType: 1, color: 'R0G0B0' },
    { type: 'tableText', cell: { row: 1, column: 1 }, text: '甲' }, { type: 'tableText', cell: { row: 2, column: 1 }, text: '乙' }, { type: 'ruleGap', row: 4, from: 3, to: 7 }];
  const good = verifyStructuredReadback(structuredMeta(operations, canvas), { canvas, operations });
  assert.deepEqual(good.differences, []);
  assert.deepEqual(good.snapshots.reopened.textLines['cell-0'], ['甲', '', '乙']);
  // A segment that stayed drawn, or a cell read without the joined region, is a difference.
  const kept = verifyStructuredReadback(structuredMeta(operations, canvas, m => { for (const s of ['before-save', 'reopened']) { m[`keisen.${s}.grid.4.4.通常右.線種`] = '1'; m[`keisen.${s}.grid.4.5.通常左.線種`] = '1'; } }), { canvas, operations });
  assert.deepEqual([...new Set(kept.differences.filter(d => d.field !== 'state').map(d => `${d.phase}:${d.field}`))].sort(), ['before-save:4.4.通常右.線種', 'before-save:4.5.通常左.線種', 'reopened:4.4.通常右.線種', 'reopened:4.5.通常左.線種']);
  const alone = verifyStructuredReadback(structuredMeta(operations, canvas, m => { m['keisen.reopened.text.cell-0.count'] = '1'; }), { canvas, operations });
  assert.ok(alone.differences.some(d => d.phase === 'reopened' && d.field === 'text.cell-0'));
});

test('CR-027: lineSpacing compiles wider/narrower to LineSpacingControl and the CR-022 types to ParagraphAttribute, line by line', () => {
  const job = compile({ rows: 2, columns: 2, columnWidths: [8, 8], leadingParagraphs: [{ text: '前の段落です。' }],
    lineSpacing: [{ line: 1, type: '1/2' }, { line: 4, type: 'wider' }, { line: 6, type: 'narrower' }, { line: 3, type: 'free', unit: 'mm', amount: 8 }, { line: 8, type: 'free', unit: 'percent', amount: 150 }] });
  assert.deepEqual(job.recipe.keisenCanvas.lineSpacing, [{ line: 1, value: 3 }, { line: 4, control: 1 }, { line: 6, control: 2 }, { line: 3, value: 100, amount: 8, unit: 1 }, { line: 8, value: 100, amount: 150, unit: 100 }]);
  // The default 2x2 table keeps the original path; line spacing does not change the operations.
  const plain = compile({ rows: 2, columns: 2 }), spaced = compile({ rows: 2, columns: 2, lineSpacing: [{ line: 3, type: 'wider' }] });
  assert.deepEqual(ops(spaced), ops(plain));
  const macro = keisenMacro({ canvas: job.recipe.keisenCanvas, operations: ops(job), q: JSON.stringify });
  const apply = macro.apply.join('\n');
  assert.match(apply, /Jump\(1,4,1\)\nLineSpacingControl\(1\)/);
  assert.match(apply, /Jump\(1,6,1\)\nLineSpacingControl\(2\)/);
  assert.match(apply, /Jump\(1,1,1\)\nRangeMode\(3\)\nRangeStart\(\)\nRangeEnd\(1,1\)\nParagraphAttribute\(,,,,,,,3\)/);
  assert.match(apply, /Jump\(1,3,1\)\nRangeMode\(3\)\nRangeStart\(\)\nRangeEnd\(1,1\)\nParagraphAttribute\(,,,,,,,100,8,1\)/);
  // Body lines are absolute (Jump(1,4,1) above, not shifted by the leading paragraphs' offset), set after the table.
  assert.ok(apply.lastIndexOf('%phase="keisen-step-1"') < apply.indexOf('LineSpacingControl(1)'));
  // The baseline (no operations) neither sets nor reads it; the sample sets it once, on top of the baseline's JTD.
  const baseline = keisenMacro({ canvas: job.recipe.keisenCanvas, operations: [], q: JSON.stringify });
  assert.ok(!baseline.apply.join('\n').includes('LineSpacingControl') && !baseline.snapshot('reopened').join('\n').includes('keisen.lineSpacing'));
  assert.equal(verifyLineSpacing({}, job.recipe.keisenCanvas, []), null);
  const snapshot = macro.snapshot('reopened').join('\n');
  // One leading paragraph and seven canvas lines: paragraphs 0..7.
  assert.match(snapshot, /"keisen.lineSpacing.reopened.7.kind=" & GetLineSpacingType\(\)/);
  assert.ok(!snapshot.includes('keisen.lineSpacing.reopened.8.'));
  assert.match(snapshot, /GetParagraphAttribute\(\)/);
  error({ rows: 2, columns: 2, lineSpacing: [{ line: 3, type: 'wider', amount: 1 }] }, 'lineSpacing[0]: type wider takes no unit or amount (got amount 1)');
  error({ rows: 2, columns: 2, lineSpacing: [{ line: 3, type: 'free', unit: 'mm' }] }, 'lineSpacing[0]: type free needs unit (mm or percent) and amount (got unit "mm")');
  error({ rows: 2, columns: 2, lineSpacing: [{ line: 3, type: 'free', unit: 'mm', amount: 120 }] }, 'lineSpacing[0]: amount in mm must be 0..100 (got 120)');
  error({ rows: 2, columns: 2, lineSpacing: [{ line: 3, type: 'wider' }, { line: 3, type: 'narrower' }] }, 'lineSpacing[1]: line 3 is already in lineSpacing[0]');
  error({ rows: 2, columns: 2, lineSpacing: [{ line: 8, type: 'wider' }] }, 'lineSpacing[0]: line 8 is after the document\'s last line (the table\'s canvas: about 7 lines)');
  assert.throws(() => validateKeisenCanvas({ rows: 3, columns: 5, lineSpacing: [{ line: 1, control: 1, value: 3 }] }, Array(3).fill('　　　').join('\r\n')), /control 1/);
});

test('CR-027: the line spacing readback asserts the requested lines and none elsewhere, before save and after reopening', () => {
  const canvas = validateKeisenCanvas({ rows: 7, columns: 13, leading: [{ text: '前' }], lineSpacing: [{ line: 4, control: 1 }, { line: 1, value: 3 }, { line: 6, value: 100, amount: 8, unit: 1 }] }, ['前', ...Array(7).fill('　'.repeat(7))].join('\r\n'));
  const operations = [{ type: 'table', rows: [2, 4, 6], columns: [3, 7, 11], lineType: 1, color: 'R0G0B0' }];
  const spacing = (change = () => {}) => { const meta = {};
    for (const stage of ['before-save', 'reopened']) for (let i = 0; i < 8; i++) {
      const p = `keisen.lineSpacing.${stage}.${i}`, row = i + 1, set = { 4: ['9', '100', '110', '100'], 1: ['3', '3', '', ''], 6: ['8', '100', '8', '1'] }[row] ?? ['0', '', '', ''];
      Object.assign(meta, { [p + '.row']: String(row), [p + '.kind']: set[0], [p + '.type']: set[1], [p + '.amount']: set[2], [p + '.unit']: set[3], [p + '.pitch']: '5.92' });
    }
    change(meta); return verifyLineSpacing(meta, canvas, operations); };
  const good = spacing(), lineDiffs = r => r.differences.filter(d => d.field.startsWith('lineSpacing'));
  assert.deepEqual(lineDiffs(good), []);
  assert.deepEqual(good.proof.lines.map(l => [l.line, l.paragraph, l.role]), [[4, 3, 'table-line'], [1, 0, 'leading-paragraph'], [6, 5, 'table-line']]);
  assert.deepEqual(good.proof.lines[0].observed, { kind: 9, type: 100, amount: 110, unit: 100, pitchMm: 5.92 });
  assert.deepEqual(good.snapshots.reopened.paragraphs.map(p => p.role), ['leading-paragraph', 'canvas-line', 'table-rule-line', 'table-line', 'table-rule-line', 'table-line', 'table-rule-line', 'canvas-line']);
  assert.deepEqual(lineDiffs(spacing(m => { m['keisen.lineSpacing.reopened.3.amount'] = '120'; })).map(d => d.field), ['lineSpacing.paragraph3.amount', 'lineSpacing']);
  assert.deepEqual(lineDiffs(spacing(m => { m['keisen.lineSpacing.before-save.4.kind'] = '9'; m['keisen.lineSpacing.reopened.4.kind'] = '9'; })).map(d => d.field), ['lineSpacing.paragraph4.kind', 'lineSpacing.paragraph4.kind']);
  // A canvas line that does not follow the previous one (a wrapped or missing line) is a difference.
  assert.ok(lineDiffs(spacing(m => { m['keisen.lineSpacing.before-save.5.row'] = '7'; })).some(d => d.phase === 'before-save' && d.field === 'lineSpacing.paragraph5.row'));
  // A requested line past the last paragraph is reported.
  assert.ok(lineDiffs(verifyLineSpacing(spacing().snapshots && (() => { const m = {}; for (const stage of ['before-save', 'reopened']) for (let i = 0; i < 8; i++) Object.assign(m, { [`keisen.lineSpacing.${stage}.${i}.row`]: String(i + 1), [`keisen.lineSpacing.${stage}.${i}.kind`]: '0', [`keisen.lineSpacing.${stage}.${i}.type`]: '', [`keisen.lineSpacing.${stage}.${i}.amount`]: '', [`keisen.lineSpacing.${stage}.${i}.unit`]: '', [`keisen.lineSpacing.${stage}.${i}.pitch`]: '5.92' }); return m; })(), { ...canvas, lineSpacing: [{ line: 9, control: 1 }] }, operations)).some(d => d.field === 'lineSpacing.line9'));
});

test('CR-029: allowPageBreak makes a paged canvas: lines are reached as paragraphs, drawn at their page and row, and their pages are recorded', () => {
  const job = compileCatalog({ schemaVersion: 1, id: 'cr029', samples: [table({ rows: 3, columns: 2, rowHeights: [2, 3, 2], cells: [{ row: 2, column: 1, text: '甲' }], blankLinesBefore: 37, allowPageBreak: true })] }).jobs[0];
  const canvas = job.recipe.keisenCanvas, ops = job.recipe.samples.find(item => item.id === 's').keisenOperations;
  assert.equal(canvas.paged, true);
  assert.equal(canvas.leading.length, 37);
  assert.ok(canvas.leading.every(p => p.text === ''));
  assert.equal(job.recipe.text.split('\r\n').length, 37 + canvas.rows);
  const macro = keisenMacro({ canvas: validateKeisenCanvas(canvas, job.recipe.text), operations: ops, q: JSON.stringify });
  const apply = macro.apply.join('\n');
  assert.match(apply, /%kn=%ky\+36\nif %kn > 0 then\nNextParagraph\(%kn\)\nend if\n%kpg=GetPage\(\)\n%kln=GetRow\(\)/);
  assert.match(apply, /Jump\(%kpg,%kln,%kx\)/);
  assert.match(apply, /NextParagraph\(38\)\n%kp1=GetPage\(\)\n%kr1=GetRow\(\)/);
  assert.match(apply, /"keisen.step-1.rowAt." & %ky/);
  assert.match(apply, /"keisen.step-2.cellAt.cell-\d+=" & GetPage\(\) & "\/" & GetRow\(\)/);
  assert.ok(!/Jump\(1,\d/.test(apply.slice(apply.indexOf('%phase="keisen-step-1"'))), 'no fixed page-1 jumps in the table steps');
  // Without allowPageBreak a table and its leading lines must fit page 1.
  assert.throws(() => compile({ rows: 3, columns: 2, rowHeights: [2, 3, 2], blankLinesBefore: 37 }), /allowPageBreak lets the table continue onto page 2/);
  assert.throws(() => compile({ rows: 1, columns: 2, rowHeights: [9] }), { code: 'ERR_SAMPLE_SCHEMA' });
  assert.throws(() => compile({ rows: 2, columns: 2, rowHeights: [8, 8], allowPageBreak: true, blankLinesBefore: 60 }), /the line above the table must be on the 40 lines/);
  assert.doesNotThrow(() => compile({ rows: 3, columns: 2, rowHeights: [8, 8, 8], allowPageBreak: true }));
  // 改行幅 on a paged canvas: the line is a paragraph number, set by NextParagraph and read with its page.
  const spaced = compileCatalog({ schemaVersion: 1, id: 'cr029', samples: [table({ rows: 2, columns: 2, leadingParagraphs: [{ text: '', spacing: { unit: 'mm', after: 1.5 } }], blankLinesBefore: 37, allowPageBreak: true, lineSpacing: [{ line: 40, type: '2/3' }] })] }).jobs[0];
  const sm = keisenMacro({ canvas: validateKeisenCanvas(spaced.recipe.keisenCanvas, spaced.recipe.text), operations: spaced.recipe.samples.find(item => item.id === 's').keisenOperations, q: JSON.stringify });
  assert.match(sm.apply.join('\n'), /JumpStart\(\)\nNextParagraph\(39\)\nRangeMode\(3\)\nRangeStart\(\)\nRangeEnd\(1,1\)\nParagraphAttribute\(,,,,,,,2\)/);
  assert.match(sm.snapshot('reopened').join('\n'), /"keisen.lineSpacing.reopened.39.row=" & GetPage\(\) & "\/" & GetRow\(\)/);
  const meta = {};
  for (const stage of ['before-save', 'reopened']) for (let i = 0; i < 45; i++) Object.assign(meta, { [`keisen.lineSpacing.${stage}.${i}.row`]: i < 39 ? `1/${i + 1}` : `1/${i + 1}`, [`keisen.lineSpacing.${stage}.${i}.kind`]: i === 39 ? '2' : '0', [`keisen.lineSpacing.${stage}.${i}.type`]: i === 39 ? '2' : '', [`keisen.lineSpacing.${stage}.${i}.amount`]: '', [`keisen.lineSpacing.${stage}.${i}.unit`]: '', [`keisen.lineSpacing.${stage}.${i}.pitch`]: '5.92' });
  const v = verifyLineSpacing(meta, validateKeisenCanvas(spaced.recipe.keisenCanvas, spaced.recipe.text), spaced.recipe.samples.find(item => item.id === 's').keisenOperations);
  assert.deepEqual(v.differences, []);
  assert.equal(v.proof.lines[0].observed.at, '1/40');
});
