import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compileCatalog } from '../src/sample-catalog.mjs';
import { structuredPlan, segmentCursors, segmentArms, horizontalRuns, cellCapacity, textArea, supportsTableProof } from '../src/keisen-structured.mjs';
import { keisenMacro, validateKeisenCanvas, validateKeisenOperations, verifyKeisenReadback, KEISEN_SIDES } from '../src/keisen.mjs';
import { tableGeometrySegments } from '../src/table-geometry.mjs';

// CR-048: the ruled-line cursor column (KeisenMode's first argument) per vertical line of a keisen table.
const q = s => JSON.stringify(s);
const example = JSON.parse(readFileSync(new URL('../examples/agent/68-keisen-line-cursors.json', import.meta.url), 'utf8'));
const jobs = Object.fromEntries(compileCatalog(example).jobs.map(job => [job.sampleId, job.recipe]));
const tableDoc = extra => ({ schemaVersion: 1, id: 'cr048', samples: [{ id: 'lines', title: 't', purpose: 't', feature: 'keisen-table', expected: [{ property: 'x', value: 1 }],
  document: { kind: 'keisen-table', rows: 1, columns: 2, lineType: 1, color: 'R0G0B0', columnWidths: [16, 43], leftOffset: 0, cells: [{ row: 1, column: 2, text: '項目の名前' }], ...extra } }] });
const macroOf = recipe => { const canvas = validateKeisenCanvas(recipe.keisenCanvas, recipe.text), operations = recipe.samples.at(-1).keisenOperations; validateKeisenOperations(operations, canvas); return { canvas, operations, apply: keisenMacro({ canvas, operations, q }).apply }; };
const F = 1, H = 2;

test('CR-048: example 68 maps columnLineCursors to the canvas cursor, one column per vertical line; cr048-all-full keeps one column', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(jobs).map(([id, r]) => [id, r.keisenCanvas.cursor])), {
    'cr048-mixed': { row: 1, columnLines: [F, H, F] }, 'cr048-all-full': { column: 1, row: 1 }, 'cr048-reverse': { row: 1, columnLines: [H, F, H] },
    'cr048-merge': { row: 1, columnLines: [H, F, H, F] }, 'cr048-rows': { row: 2, columnLines: [F, H, F] },
  });
  // The lab's lines: columns 1, 17 and 60 (widths 16 and 43 from leftOffset 0), the odd width included.
  assert.deepEqual(jobs['cr048-mixed'].samples.at(-1).keisenOperations[0].columns, [1, 17, 60]);
  assert.deepEqual(jobs['cr048-all-full'].samples.at(-1).keisenOperations[0].columns, [1, 17, 60]);
});

test('CR-048: a horizontal run ends exactly on both lines, in one piece or two where the lines differ', () => {
  const canvas = { cursor: { row: 1, columnLines: [F, H, F] } }, columns = [1, 17, 60];
  // Vertical unit segments take their line's cursor.
  assert.deepEqual([1, 17, 60].map(x => segmentCursors([2, x, 3, x], canvas, columns)), [[F], [H], [F]]);
  // F -> H (1..17): full-width up to the column before the half-width line, then one half-width unit.
  assert.deepEqual(segmentCursors([2, 1, 2, 2], canvas, columns), [F]);
  assert.deepEqual(segmentCursors([2, 15, 2, 16], canvas, columns), [F]);
  assert.deepEqual(segmentCursors([2, 16, 2, 17], canvas, columns), [H]);
  // H -> F (17..60): one half-width unit from the half-width line, and full-width from it to the full-width line.
  assert.deepEqual(segmentCursors([2, 17, 2, 18], canvas, columns), [H, F]);
  assert.deepEqual(segmentCursors([2, 59, 2, 60], canvas, columns), [F]);
  assert.deepEqual(horizontalRuns(canvas, columns), [
    { from: 1, to: 17, pieces: [{ keisenMode: [1, 1, 1], from: 1, to: 16 }, { keisenMode: [2, 1, 1], from: 16, to: 17 }] },
    { from: 17, to: 60, pieces: [{ keisenMode: [2, 1, 1], from: 17, to: 18 }, { keisenMode: [1, 1, 1], from: 17, to: 60 }] },
  ]);
  // The union reads as a rule from the left line's position to the right one's: for this box (outer lines full-width)
  // the same arms as a horizontal rule drawn full-width throughout (tmp/cr048-probe-r1, mxA against allF: 248 arms each).
  const arms = (lines, row = 2) => new Set(Array.from({ length: 59 }, (_, i) => [row, 1 + i, row, 2 + i]).flatMap(e => segmentArms(e, { cursor: { row: 1, columnLines: lines } }, columns)).map(a => a.join('.')));
  assert.deepEqual(arms([F, H, F]), arms([F, F, F]));
  assert.deepEqual(arms([H, F, H]), arms([H, H, H]));
  assert.equal(arms([F, H, F]).size, 59 * 2);
  // Without columnLines the canvas cursor as in CR-047 (the default is 2, half-width).
  assert.deepEqual(segmentCursors([2, 16, 2, 17], { cursor: { column: 1, row: 2 } }, columns), [F]);
  assert.deepEqual(segmentCursors([2, 16, 2, 17], {}, columns), [H]);
});

test('CR-048: every drawing of a line or of a run piece is preceded by its own KeisenMode; the grid is still read with 2,1,1', () => {
  for (const [id, row] of [['cr048-mixed', 1], ['cr048-reverse', 1], ['cr048-rows', 2], ['cr048-merge', 1]]) {
    const { canvas, operations, apply } = macroOf(jobs[id]), columns = operations[0].columns;
    const drawn = [];
    apply.forEach((line, i) => {
      if (!/^Keisen\((0|1),/.test(line) && line !== 'Keisen(0)') return;
      const mode = apply.slice(0, i).findLast(l => /^KeisenMode\(/.test(l)), ends = apply.slice(0, i).filter(l => /^Jump\(1,/.test(l)).slice(-2).map(l => l.slice(7, -1).split(',').map(v => parseInt(v, 10)));
      drawn.push([mode, ...ends[0], ...ends[1]]);
    });
    // Each unit segment of the table is drawn with exactly the KeisenMode pieces segmentCursors gives, in that order.
    const want = tableGeometrySegments(structuredPlan(operations, canvas)[0].state).flatMap(e => segmentCursors(e, canvas, columns).map(k => [`KeisenMode(${k},${row},1)`, ...e]));
    assert.deepEqual(drawn.slice(0, want.length), want, id);
    assert.ok(apply.includes('KeisenMode(2,1,1)'), id);
  }
});

// A structured readback as Ichitaro gave it in the probes: each unit segment's arms with its line's cursor (both pieces
// of a run that changes cursor), and with the 行間 cursor a cell holding the lines below its top rule down to its bottom rule.
function structuredMeta(canvas, ops, armsOf) {
  const plan = structuredPlan(ops, canvas), meta = {};
  const stages = [['initial', undefined], ...plan.map((s, i) => [`step-${i + 1}`, s]), ['before-save', plan.at(-1)], ['reopened', plan.at(-1)]];
  for (const [stage, step] of stages) {
    const arms = new Set((step ? tableGeometrySegments(step.state) : []).flatMap(armsOf).map(([r, c, side]) => `${r}.${c}.${side}`));
    for (let y = 1; y <= canvas.rows; y++) for (let x = 1; x <= canvas.columns; x++) for (const side of KEISEN_SIDES) {
      const p = `keisen.${stage}.grid.${y}.${x}.${side}`; meta[p + '.線種'] = arms.has(`${y}.${x}.${side}`) ? '1' : '0'; meta[p + '.線色'] = 'R0G0B0'; meta[p + '.背景色'] = '0';
      if (['全角上', '全角下', '半角上', '半角下'].includes(side)) meta[p + '面取り'] = '0';
    }
    if (!step) continue;
    meta[`keisen.${stage}.cellGetterMode`] = 'normal-editing';
    for (const c of step.state.cells) {
      for (const [k, v] of Object.entries({ '文字揃え': '1', '文字色': 'R0G0B0', '太字': '0', '斜体': '0', '塗りつぶし': '0', '飾り色': 'R0G0B0' })) meta[`keisen.${stage}.table.${c.id}.${k}`] = v;
      const top = step.state.rows[c.top], bottom = step.state.rows[c.bottom], count = canvas.cursor?.row === 2 ? bottom - top : bottom - top - 1, p = `keisen.${stage}.text.${c.id}.`;
      meta[p + 'count'] = String(count);
      for (let n = 1; n <= count; n++) meta[p + 'line.' + n] = step.anchors.filter(a => a.y === top + n && a.x > step.state.columns[c.left] && a.x < step.state.columns[c.right]).map(a => a.text).join('');
    }
    for (const [id, spaced] of step.evenly ?? []) for (let k = 0; k < spaced.text.length + 3; k++) meta[`keisen.${stage}.evenly.${id}.${k}`] = `${spaced.text[k] ?? ''}|${k >= spaced.start && k < spaced.end ? 1 : 0}|${k >= spaced.start && k < spaced.end ? 1 : 0}|${30 + 2 * k}|40`;
  }
  return meta;
}

test('CR-048: the readback expects each line\'s arms, and the proof records each line\'s KeisenMode and the run pieces', () => {
  for (const id of ['cr048-mixed', 'cr048-reverse', 'cr048-merge', 'cr048-rows']) {
    // The table alone (the paragraphs before and after it have their own checks).
    const r = jobs[id], { rows, columns, cursor } = r.keisenCanvas, operations = r.samples.at(-1).keisenOperations.filter(op => op.type !== 'tableEvenly');
    const canvas = validateKeisenCanvas({ rows, columns, cursor }, Array(rows).fill('　'.repeat(Math.ceil(columns / 2))).join('\r\n')), lines = operations[0].columns;
    const result = verifyKeisenReadback(structuredMeta(canvas, operations, e => segmentArms(e, canvas, lines)), { canvas, operations });
    assert.equal(result.proof.passed, true, `${id}: ${JSON.stringify(result.differences.slice(0, 3))}`);
    const name = k => k === F ? 'full-width' : 'half-width';
    assert.deepEqual(result.proof.cursor, { column: 'per-line', row: cursor.row === 2 ? 'between-lines' : 'normal',
      columnLines: lines.map((x, i) => ({ column: x, cursor: name(cursor.columnLines[i]), keisenMode: [cursor.columnLines[i], cursor.row, 1] })),
      horizontalRuns: horizontalRuns(canvas, lines), drawingMethod: '1 (自由), always', readbackKeisenMode: [2, 1, 1] }, id);
    assert.equal(supportsTableProof(operations, result.proof), true, id);
    // One cursor for every line (either one) does not pass.
    for (const column of [F, H]) assert.equal(verifyKeisenReadback(structuredMeta(canvas, operations, e => segmentArms(e, { cursor: { column, row: cursor.row } }, lines)), { canvas, operations }).proof.passed, false, `${id} ${column}`);
  }
  // The baseline (no table) records the lines' cursors without columns.
  const r = jobs['cr048-mixed'], canvas = validateKeisenCanvas({ rows: r.keisenCanvas.rows, columns: r.keisenCanvas.columns, cursor: r.keisenCanvas.cursor }, Array(r.keisenCanvas.rows).fill('　'.repeat(31)).join('\r\n'));
  assert.doesNotThrow(() => validateKeisenOperations([], canvas));
});

test('CR-048: a cell holds width - 1 half-width columns of text, one less after a full-width left line, whatever the right line', () => {
  // tmp/cr048-probe-r2: each pattern at its limit fit one line and one character more wrapped (lines 1, 17, 60).
  const fits = { 'F/H 16': 7, 'H/F 16': 7, 'F/F 16': 7, 'H/H 16': 7, 'H/F 43': 21, 'F/H 43': 20, 'F/F 43': 20, 'H/H 43': 21 };
  for (const [pattern, n] of Object.entries(fits)) { const [left] = pattern, width = Number(pattern.split(' ')[1]); assert.equal(cellCapacity(width, left === 'F'), n, pattern); }
  // Even widths keep width/2-1 (the rule before 0.57.0); tmp/cr048-probe-r3: an evenly spacing keeps the same area.
  for (const width of [4, 8, 16, 40]) for (const full of [false, true]) assert.equal(cellCapacity(width, full), width / 2 - 1);
  assert.deepEqual([textArea(16, true), textArea(43, false), textArea(43, true), textArea(16, false)], [14, 42, 41, 15]);
  // The catalog: 21 characters fit after the half-width line at 17, 20 after a full-width one.
  const text = n => '一二三四五六七八九十壱弐参肆伍陸漆捌玖拾甲'.slice(0, n);
  assert.equal(compileCatalog(tableDoc({ columnLineCursors: ['full-width', 'half-width', 'full-width'], cells: [{ row: 1, column: 2, text: text(21) }] })).jobs.length, 1);
  assert.throws(() => compileCatalog(tableDoc({ columnLineCursors: ['full-width', 'full-width', 'full-width'], cells: [{ row: 1, column: 2, text: text(21) }] })),
    /cells\[0\] \(row 1, column 2\): cell text must be non-whitespace BMP characters, at most 20 for a cell of width 43 half-width columns \(41 columns of text after a full-width left line, 2 per character\)/);
});

test('CR-048: an evenly spacing must stay within the text area; after a full-width left line one column less than before 0.57.0', () => {
  const spaced = (width, extra) => tableDoc({ ...extra, cells: [{ row: 1, column: 1, text: '項目', annotations: [{ capability: 'evenly-spacing', range: { start: 0, end: 2, text: '項目' }, parameters: { width, unit: 'character' } }] }] });
  // Cell (1,1) is 16 wide: 15 columns after a half-width left line, 14 after a full-width one (tmp/cr048-probe-r3).
  assert.equal(compileCatalog(spaced(15, {})).jobs.length, 1);
  assert.throws(() => compileCatalog(spaced(16, {})), /need 16 columns, more than the 15 of text inside a cell 16 wide \(Ichitaro would stop the spacing there\)/);
  assert.equal(compileCatalog(spaced(14, { cursorColumn: 'full-width' })).jobs.length, 1);
  assert.throws(() => compileCatalog(spaced(15, { cursorColumn: 'full-width' })), /need 15 columns, more than the 14 of text inside a cell 16 wide after a full-width left line/);
  assert.throws(() => compileCatalog(spaced(15, { columnLineCursors: ['full-width', 'half-width', 'half-width'] })), /more than the 14 of text/);
  assert.equal(compileCatalog(spaced(15, { columnLineCursors: ['half-width', 'full-width', 'full-width'] })).jobs.length, 1);
});

test('CR-048: refusals name the field, the line and the reason', () => {
  for (const [extra, pattern] of [
    [{ cursorColumn: 'full-width', columnLineCursors: ['full-width', 'half-width', 'full-width'] }, /lines: document\.cursorColumn "full-width" with columnLineCursors: columnLineCursors sets every vertical line.*\(omit cursorColumn\)/],
    [{ columnLineCursors: ['full-width', 'half-width'] }, /lines: document\.columnLineCursors has 2 entries for 2 columns: one per vertical line, left to right \(3\)/],
    [{ columnLineCursors: ['full-width', 'half-width', 'full-width'], ruleGaps: [{ rule: 0, from: 2, to: 6 }] }, /lines: document\.ruleGaps\[0\] \(rule 0\) with columnLineCursors is not yet tried/],
    [{ columnLineCursors: ['full-width', 'half-width', 'full-width'], allowPageBreak: true }, /lines: document\.allowPageBreak with columnLineCursors \["full-width","half-width","full-width"\] is not yet tried/],
    [{ columnLineCursors: ['half-width', 'half-width', 'half-width'], lineSpacing: [{ line: 3, type: '1/2' }] }, /lines: document\.lineSpacing\[0\] \(line 3\) with columnLineCursors \["half-width","half-width","half-width"\] is not yet tried/],
    // A full-width line cannot be at the line's last half-width column (Jump(…,80) lands on 79); a half-width one can.
    [{ columnWidths: [16, 63], columnLineCursors: ['half-width', 'half-width', 'full-width'] }, /lines: document\.columnLineCursors\[2\] "full-width" for the vertical line at half-width column 80 .*cannot reach the line's last half-width column 80/],
    [{ columnLineCursors: ['full', 'half-width', 'full-width'] }, /columnLineCursors/],
  ]) assert.throws(() => compileCatalog(tableDoc(extra)), pattern, JSON.stringify(extra));
  assert.equal(compileCatalog(tableDoc({ columnWidths: [16, 63], columnLineCursors: ['full-width', 'full-width', 'half-width'] })).jobs.length, 1);
  const plain = tableDoc({ columnLineCursors: ['full-width', 'half-width', 'full-width'] });delete plain.samples[0].document.lineType;
  assert.throws(() => compileCatalog(plain), /columnLineCursors \["full-width","half-width","full-width"\] require explicit lineType and color/);
  // Odd widths and widths over 40 are allowed since 0.57.0, with or without a cursor.
  assert.equal(compileCatalog(tableDoc({})).jobs.length, 1);
  assert.equal(compileCatalog(tableDoc({ columnWidths: [16, 63] })).jobs.length, 1);
});

test('CR-048: the internal recipe takes columnLines instead of column, one per vertical line, only for a structured table', () => {
  const text = Array(5).fill('　'.repeat(8)).join('\r\n'), table = { type: 'table', rows: [2, 4], columns: [1, 6, 13], lineType: 1, color: 'R0G0B0' };
  const canvas = validateKeisenCanvas({ rows: 5, columns: 15, cursor: { row: 1, columnLines: [F, H, F] } }, text);
  assert.deepEqual(canvas.cursor, { row: 1, columnLines: [F, H, F] });
  assert.doesNotThrow(() => validateKeisenOperations([table], canvas));
  assert.throws(() => validateKeisenCanvas({ rows: 5, columns: 15, cursor: { column: 1, row: 1, columnLines: [F, H, F] } }, text), /columnLines instead of column/);
  assert.throws(() => validateKeisenCanvas({ rows: 5, columns: 15, cursor: { row: 1, columnLines: [F, 3, F] } }, text), /columnLines: 2\.\.11 columns, each 1/);
  assert.throws(() => validateKeisenCanvas({ rows: 5, columns: 15, cursor: { row: 1, columnLines: [F, H, F] }, paged: true }, text), /not yet tried with a paged canvas/);
  assert.throws(() => validateKeisenOperations([{ ...table, columns: [1, 13] }], canvas), /one entry per vertical line/);
  assert.throws(() => validateKeisenOperations([{ ...table, columns: [1, 6, 15] }], canvas), /a full-width line needs a column after it/);
  assert.doesNotThrow(() => validateKeisenOperations([{ ...table, columns: [1, 6, 15] }], validateKeisenCanvas({ rows: 5, columns: 15, cursor: { row: 1, columnLines: [F, F, H] } }, text)));
  assert.throws(() => validateKeisenOperations([table, { type: 'ruleGap', row: 2, from: 2, to: 4 }], canvas), /not yet tried with rule gaps/);
  assert.throws(() => validateKeisenOperations([table, { type: 'tableBand', axis: 'row', mode: 'insert', index: 1, size: 2 }], canvas), /row or column bands/);
  assert.throws(() => validateKeisenOperations([{ type: 'line', mode: 'draw', from: { row: 2, column: 3 }, to: { row: 2, column: 9 }, lineType: 1, color: 'R0G0B0' }], canvas), /needs a table on the structured path/);
});
