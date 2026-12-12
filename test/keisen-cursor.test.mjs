import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compileCatalog } from '../src/sample-catalog.mjs';
import { structuredPlan, cursorArms, keisenCursorMode, supportsTableProof } from '../src/keisen-structured.mjs';
import { keisenMacro, validateKeisenCanvas, validateKeisenOperations, verifyKeisenReadback, KEISEN_SIDES } from '../src/keisen.mjs';
import { tableGeometrySegments } from '../src/table-geometry.mjs';

// CR-047: the ruled-line cursor position (KeisenMode's first two arguments) for keisen-table and body-rules.
const q = s => JSON.stringify(s);
const example = JSON.parse(readFileSync(new URL('../examples/agent/67-keisen-cursor-position.json', import.meta.url), 'utf8'));
const jobs = Object.fromEntries(compileCatalog(example).jobs.map(job => [job.sampleId, job.recipe]));
const tableDoc = extra => ({ schemaVersion: 1, id: 'cr047', samples: [{ id: 'cursor-table', title: 't', purpose: 't', feature: 'keisen-table', expected: [{ property: 'x', value: 1 }],
  document: { kind: 'keisen-table', rows: 1, columns: 2, lineType: 1, color: 'R0G0B0', columnWidths: [40, 20], leftOffset: 0, cells: [{ row: 1, column: 1, text: '項目の名前' }], ...extra } }] });
const macroOf = recipe => { const canvas = validateKeisenCanvas(recipe.keisenCanvas, recipe.text), operations = recipe.samples.at(-1).keisenOperations; validateKeisenOperations(operations, canvas); return { canvas, operations, apply: keisenMacro({ canvas, operations, q }).apply }; };
const modes = apply => [...new Set(apply.filter(line => /^KeisenMode\(/.test(line)))];

test('CR-047: example 67 maps cursorColumn and cursorRow to the canvas cursor, and leaves the default samples as they were', () => {
  assert.deepEqual(Object.fromEntries(Object.entries(jobs).map(([id, r]) => [id, r.keisenCanvas.cursor ?? null])), {
    'cr047-half': null, 'cr047-full': { column: 1, row: 1 }, 'cr047-rows': { column: 2, row: 2 }, 'cr047-full-rows': { column: 1, row: 2 },
    'cr047-square-half': null, 'cr047-square-full': { column: 1, row: 1 },
  });
  // The fields written with their defaults compile to exactly the recipe without them.
  const plain = compileCatalog(tableDoc({})).jobs[0].recipe;
  assert.deepEqual(compileCatalog(tableDoc({ cursorColumn: 'half-width', cursorRow: 'normal' })).jobs[0].recipe, plain);
  assert.equal(plain.keisenCanvas.cursor, undefined);
  assert.deepEqual(modes(macroOf(plain).apply), ['KeisenMode(2,1,1)']);
});

test('CR-047: the rules are drawn and erased with KeisenMode(column,row,1); the grid is still read with 2,1,1', () => {
  for (const [id, mode] of [['cr047-full', 'KeisenMode(1,1,1)'], ['cr047-rows', 'KeisenMode(2,2,1)'], ['cr047-full-rows', 'KeisenMode(1,2,1)'], ['cr047-square-full', 'KeisenMode(1,1,1)']]) {
    const { apply } = macroOf(jobs[id]);
    assert.deepEqual(modes(apply).sort(), ['KeisenMode(2,1,1)', mode].sort(), id);
    // Every Keisen(1,...) drawing is preceded by the cursor mode, never by the readback mode.
    apply.forEach((line, i) => { if (/^Keisen\(1,/.test(line)) assert.equal(apply.slice(0, i).findLast(l => /^KeisenMode\(/.test(l)), mode, `${id} line ${i}`); });
  }
  // A rule gap drawn full-width is erased with the same cursor position.
  const gapped = compileCatalog(tableDoc({ cursorColumn: 'full-width', ruleGaps: [{ rule: 0, from: 4, to: 12 }] })).jobs[0].recipe, { apply } = macroOf(gapped);
  const erase = apply.indexOf('Keisen(0)');
  assert.ok(erase > 0 && apply.slice(0, erase).findLast(l => /^KeisenMode\(/.test(l)) === 'KeisenMode(1,1,1)');
  assert.equal(keisenCursorMode({ rows: 3, columns: 5 }), 'KeisenMode(2,1,1)');
});

test('CR-047: each cursor position draws a unit segment as the arms the probe read with the 2,1,1 grid', () => {
  const h = [4, 6, 4, 7], v = [3, 5, 4, 5];
  assert.deepEqual(cursorArms(h, undefined), [[4, 6, '通常右'], [4, 7, '通常左']]);
  assert.deepEqual(cursorArms(h, { column: 1, row: 1 }), [[4, 7, '通常左'], [4, 7, '通常右']]);
  assert.deepEqual(cursorArms(h, { column: 2, row: 2 }), [[4, 6, '行間右'], [4, 7, '行間左']]);
  assert.deepEqual(cursorArms(h, { column: 1, row: 2 }), [[4, 7, '行間左'], [4, 7, '行間右']]);
  assert.deepEqual(cursorArms(v, undefined), [[3, 5, '半角下'], [4, 5, '半角上']]);
  assert.deepEqual(cursorArms(v, { column: 1, row: 1 }), [[3, 5, '全角下'], [4, 5, '全角上']]);
  assert.deepEqual(cursorArms(v, { column: 2, row: 2 }), [[4, 5, '半角上'], [4, 5, '半角下']]);
  assert.deepEqual(cursorArms(v, { column: 1, row: 2 }), [[4, 5, '全角上'], [4, 5, '全角下']]);
});

// A structured readback as Ichitaro gave it in the probe: arms from cursorArms, and with the 行間 cursor a cell
// holding the lines below its top rule down to the line of its bottom rule.
function structuredMeta(canvas, ops, cursor) {
  const plan = structuredPlan(ops, canvas), meta = {};
  const stages = [['initial', undefined], ...plan.map((s, i) => [`step-${i + 1}`, s]), ['before-save', plan.at(-1)], ['reopened', plan.at(-1)]];
  for (const [stage, step] of stages) {
    const arms = new Set((step ? tableGeometrySegments(step.state) : []).flatMap(e => cursorArms(e, cursor)).map(([r, c, side]) => `${r}.${c}.${side}`));
    for (let y = 1; y <= canvas.rows; y++) for (let x = 1; x <= canvas.columns; x++) for (const side of KEISEN_SIDES) {
      const p = `keisen.${stage}.grid.${y}.${x}.${side}`; meta[p + '.線種'] = arms.has(`${y}.${x}.${side}`) ? '1' : '0'; meta[p + '.線色'] = 'R0G0B0'; meta[p + '.背景色'] = '0';
      if (['全角上', '全角下', '半角上', '半角下'].includes(side)) meta[p + '面取り'] = '0';
    }
    if (step) {
      meta[`keisen.${stage}.cellGetterMode`] = 'normal-editing';
      for (const c of step.state.cells) {
        for (const [k, v] of Object.entries({ '文字揃え': '1', '文字色': 'R0G0B0', '太字': '0', '斜体': '0', '塗りつぶし': '0', '飾り色': 'R0G0B0' })) meta[`keisen.${stage}.table.${c.id}.${k}`] = v;
        const top = step.state.rows[c.top], bottom = step.state.rows[c.bottom], count = cursor?.row === 2 ? bottom - top : bottom - top - 1, p = `keisen.${stage}.text.${c.id}.`;
        meta[p + 'count'] = String(count);
        for (let n = 1; n <= count; n++) meta[p + 'line.' + n] = step.anchors.filter(a => a.y === top + n && a.x > step.state.columns[c.left] && a.x < step.state.columns[c.right]).map(a => a.text).join('');
      }
    }
  }
  return meta;
}

test('CR-047: the readback expects the cursor\'s arms and records all three KeisenMode arguments in the proof', () => {
  for (const id of ['cr047-half', 'cr047-full', 'cr047-rows', 'cr047-full-rows']) {
    // The table alone (the paragraphs before and after it have their own checks).
    const r = jobs[id], { rows, columns, cursor } = r.keisenCanvas, operations = r.samples.at(-1).keisenOperations;
    const canvas = validateKeisenCanvas({ rows, columns, ...(cursor ? { cursor } : {}) }, Array(rows).fill('　'.repeat(Math.ceil(columns / 2))).join('\r\n'));
    const meta = structuredMeta(canvas, operations, canvas.cursor), result = verifyKeisenReadback(meta, { canvas, operations });
    assert.equal(result.proof.passed, true, `${id}: ${JSON.stringify(result.differences.slice(0, 3))}`);
    const [column, row] = [canvas.cursor?.column ?? 2, canvas.cursor?.row ?? 1];
    assert.deepEqual(result.proof.cursor, { column: column === 1 ? 'full-width' : 'half-width', row: row === 2 ? 'between-lines' : 'normal', keisenMode: [column, row, 1], drawingMethod: '1 (自由), always', readbackKeisenMode: [2, 1, 1] }, id);
    assert.equal(supportsTableProof(operations, result.proof), true, id);
    // The half-width/normal arms do not pass for another cursor position.
    if (canvas.cursor) assert.equal(verifyKeisenReadback(structuredMeta(canvas, operations, undefined), { canvas, operations }).proof.passed, false, id);
  }
});

test('CR-047: body rules drawn full-width are checked against the full-width arms', () => {
  const r = jobs['cr047-square-full'], canvas = validateKeisenCanvas(r.keisenCanvas, r.text), operations = r.samples.at(-1).keisenOperations, meta = {};
  const grid = (stage, cursor, n) => {
    const arms = new Set();
    for (const op of operations.slice(0, n)) {
      const [a, b] = [op.from, op.to];
      if (a.row === b.row) for (let c = Math.min(a.column, b.column); c < Math.max(a.column, b.column); c++) cursorArms([a.row, c, a.row, c + 1], cursor).forEach(([y, x, s]) => arms.add(`${y}.${x}.${s}`));
      else for (let y = Math.min(a.row, b.row); y < Math.max(a.row, b.row); y++) cursorArms([y, a.column, y + 1, a.column], cursor).forEach(([yy, x, s]) => arms.add(`${yy}.${x}.${s}`));
    }
    for (let y = 1; y <= canvas.rows; y++) for (let x = 1; x <= canvas.columns; x++) {
      for (const side of KEISEN_SIDES) { const p = `keisen.${stage}.grid.${y}.${x}.${side}`; meta[p + '.線種'] = arms.has(`${y}.${x}.${side}`) ? '1' : '0'; meta[p + '.線色'] = 'R0G0B0'; meta[p + '.背景色'] = '0'; }
      for (const side of ['全角上', '全角下', '半角上', '半角下']) meta[`keisen.${stage}.grid.${y}.${x}.${side}面取り`] = '0';
    }
  };
  const fill = cursor => { grid('initial', cursor, 0); operations.forEach((_, i) => grid(`step-${i + 1}`, cursor, i + 1)); grid('before-save', cursor, operations.length); grid('reopened', cursor, operations.length); };
  fill(canvas.cursor);
  const ok = verifyKeisenReadback(meta, { canvas, operations });
  assert.equal(ok.proof.passed, true, JSON.stringify(ok.differences.slice(0, 3)));
  assert.deepEqual(ok.proof.cursor.keisenMode, [1, 1, 1]);
  fill(undefined);
  assert.equal(verifyKeisenReadback(meta, { canvas, operations }).proof.passed, false);
});

test('CR-047: combinations not yet tried are refused with the field, the cursor values and where in the sample', () => {
  for (const [extra, pattern] of [
    [{ cursorColumn: 'full-width', allowPageBreak: true }, /cursor-table: document\.allowPageBreak with cursorColumn "full-width" is not yet tried/],
    [{ cursorRow: 'between-lines', allowPageBreak: true }, /cursor-table: document\.allowPageBreak with cursorRow "between-lines" is not yet tried/],
    [{ cursorColumn: 'full-width', cursorRow: 'between-lines', lineSpacing: [{ line: 3, type: '1/2' }] }, /cursor-table: document\.lineSpacing\[0\] \(line 3\) with cursorColumn "full-width" and cursorRow "between-lines" is not yet tried/],
    [{ cursorColumn: 'full-width', cursorRow: 'between-lines', ruleGaps: [{ rule: 0, from: 4, to: 12 }] }, /cursor-table: document\.ruleGaps\[0\] \(rule 0\) with cursorRow "between-lines" is not yet tried/],
    // The full-width cursor cannot reach the line's last half-width column (Jump(…,80) lands on 79).
    [{ cursorColumn: 'full-width', leftOffset: 19 }, /cursor-table: document\.columnWidths \(leftOffset 19 \+ 1 \+ 60 = half-width column 80 for the right line\) with cursorColumn "full-width": the full-width cursor cannot reach the line's last half-width column 80/],
  ]) assert.throws(() => compileCatalog(tableDoc(extra)), pattern, JSON.stringify(extra));
  assert.equal(compileCatalog(tableDoc({ cursorColumn: 'full-width', leftOffset: 18 })).jobs.length, 1);
  assert.equal(compileCatalog(tableDoc({ leftOffset: 19 })).jobs.length, 1);
  // The default values never refuse; a full-width rule gap is drawn.
  assert.equal(compileCatalog(tableDoc({ cursorColumn: 'half-width', cursorRow: 'normal', allowPageBreak: true })).jobs.length, 1);
  assert.equal(compileCatalog(tableDoc({ cursorColumn: 'full-width', ruleGaps: [{ rule: 0, from: 4, to: 12 }] })).jobs.length, 1);
  // A small table with another cursor position takes the structured path, which needs lineType and color.
  const small = extra => ({ schemaVersion: 1, id: 'cr047', samples: [{ id: 'small', title: 't', purpose: 't', feature: 'keisen-table', expected: [{ property: 'x', value: 1 }], document: { kind: 'keisen-table', rows: 2, columns: 2, ...extra } }] });
  assert.throws(() => compileCatalog(small({ cursorColumn: 'full-width' })), /cursorColumn "full-width" require explicit lineType and color/);
  const r = compileCatalog(small({ cursorColumn: 'full-width', lineType: 1, color: 'R0G0B0' })).jobs[0].recipe;
  assert.ok(modes(macroOf(r).apply).includes('KeisenMode(1,1,1)'));
  assert.throws(() => compileCatalog(tableDoc({ cursorColumn: 'full' })), /cursorColumn/);
});

test('CR-047: the internal recipe refuses another cursor on a paged canvas, with line spacing, bands, or original-path tables', () => {
  const cursor = { column: 1, row: 1 }, text = Array(5).fill('　'.repeat(5)).join('\r\n');
  assert.throws(() => validateKeisenCanvas({ rows: 5, columns: 9, cursor: { column: 3, row: 1 } }, text), /column 1 \(全角\) or 2 \(半角\)/);
  assert.throws(() => validateKeisenCanvas({ rows: 5, columns: 9, cursor, paged: true }, text), /not yet tried with a paged canvas/);
  assert.throws(() => validateKeisenCanvas({ rows: 5, columns: 9, cursor: { column: 2, row: 1, extra: 1 } }, text), /./);
  const canvas = validateKeisenCanvas({ rows: 5, columns: 9, cursor: { column: 2, row: 2 } }, text);
  const table = { type: 'table', rows: [2, 4], columns: [3, 7], lineType: 1, color: 'R0G0B0' };
  assert.doesNotThrow(() => validateKeisenOperations([table], canvas));
  assert.throws(() => validateKeisenOperations([table, { type: 'ruleGap', row: 2, from: 4, to: 6 }], canvas), /行間 cursor is not yet tried with rule gaps/);
  assert.throws(() => validateKeisenOperations([table, { type: 'tableBand', axis: 'row', mode: 'insert', index: 1, size: 2 }], canvas), /row or column bands/);
  assert.throws(() => validateKeisenOperations([{ type: 'tableResize' }], canvas), /takes body rules that are drawn or cleared/);
  // With the full-width cursor every rule keeps a column after it on the canvas.
  const full = validateKeisenCanvas({ rows: 5, columns: 9, cursor }, text);
  assert.throws(() => validateKeisenOperations([{ ...table, columns: [3, 9] }], full), /every rule needs a column after it/);
  assert.doesNotThrow(() => validateKeisenOperations([{ ...table, columns: [3, 7] }], full));
  assert.throws(() => validateKeisenOperations([{ type: 'line', mode: 'draw', from: { row: 2, column: 3 }, to: { row: 2, column: 9 }, lineType: 1, color: 'R0G0B0' }], full), /every rule needs a column after it/);
});
