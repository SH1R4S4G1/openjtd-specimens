import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { layoutMacro, layoutWalkMacro, buildLayout, LAYOUT_LIMITS } from '../src/layout-readback.mjs';
import { SAMPLE_SCHEMA } from '../src/sample-schema.mjs';
import { compileSample, macroString } from '../src/adapters/macro.mjs';
import { compileCatalog, validateCatalog, loadCatalog } from '../src/sample-catalog.mjs';

// A synthetic walk: paragraph 0 has 6 characters on one line split by a frame after the
// third one; paragraph 1 wraps onto a second line.
function meta() {
  const m = {}, put = (p, k, ch, row, x, skipped = 0) => { m[`layout.${p}.${k}`] = `${skipped}|${ch}|1|${row}|${k + 1}|${x}|30|${x}|33.7`; };
  [['甲', 30], ['乙', 33.75], ['丙', 37.5], ['丁', 81.25], ['戊', 85], ['己', 88.75]].forEach(([ch, x], k) => put(0, k, ch, 1, x));
  put(1, 0, '一', 2, 30); put(1, 1, '二', 2, 33.75, 1); put(1, 2, '三', 3, 30);
  m['layout.frame.1'] = '1|1|42|40|35|20|frame-a'; m['layout.frame.2'] = '2|1|100|80|30|15|';
  return m;
}

test('CR-019: the layout groups characters into lines and splits a line where a frame interrupts it', () => {
  const { layout, differences, summary } = buildLayout(meta(), { mode: 'lines', text: '甲乙丙丁戊己\n一二三' });
  assert.deepEqual(differences, []);
  assert.deepEqual(summary, { mode: 'lines', paragraphs: 2, lines: 3, characters: 9, frames: 2, passed: true });
  const [p0, p1] = layout.paragraphs;
  assert.equal(p0.stepMm, 3.75);
  assert.deepEqual(p0.lines[0].segments, [{ offset: 0, length: 3, startMm: 30, lastMm: 37.5, endMm: 41.25 }, { offset: 3, length: 3, startMm: 81.25, lastMm: 88.75, endMm: 92.5 }]);
  assert.deepEqual(p1.lines.map(line => [line.row, line.offset, line.length]), [[2, 0, 2], [3, 2, 1]]);
  assert.deepEqual(layout.frames, [{ id: 1, name: 'frame-a', page: 1, left: 42, top: 40, width: 35, height: 20 }, { id: 2, name: '', page: 1, left: 100, top: 80, width: 30, height: 15 }]);
  assert.equal('characters' in layout, false);
  // characters mode also lists every character, with the empty slots skipped before it.
  const all = buildLayout(meta(), { mode: 'characters', text: '甲乙丙丁戊己\n一二三' }).layout.characters;
  assert.equal(all.length, 9); assert.deepEqual(all[7], { paragraph: 1, offset: 1, char: '二', page: 1, row: 2, column: 2, top: [33.75, 30], bottom: [33.75, 33.7], skippedSlots: 1 });
});

test('CR-019: a character read that is not the requested one, or a missing one, is a difference', () => {
  assert.deepEqual(buildLayout(meta(), { mode: 'lines', text: '甲乙丙丁戊己\n一二四' }).differences, [{ phase: 'layout', field: 'paragraph.1.2', expected: '四', actual: '三' }]);
  assert.deepEqual(buildLayout(meta(), { mode: 'lines', text: '甲乙丙丁戊己\n一二三四' }).differences, [{ phase: 'layout', field: 'paragraph.1.characters', expected: 4, actual: 3 }]);
  // Without a text (a PDF Catalog document) nothing is compared.
  assert.equal(buildLayout(meta(), { mode: 'lines' }).layout.paragraphs.length, 2);
});

test('CR-019: the walks step paragraph by paragraph, skip anchor slots, enumerate frames and stay in the macro language', () => {
  const walk = layoutMacro({ text: '甲乙\n\n丙', q: macroString, frameIds: 3 });
  assert.equal(walk.filter(line => line === 'NextParagraph(1)').length, 2);
  assert.deepEqual(walk.filter(line => line.startsWith('for %lk')), ['for %lk = 0 to 1', 'for %lk = 0 to 0']);
  assert.equal(walk.filter(line => /^SelectFrameID\(\d\)$/.test(line)).length, 3);
  const generic = layoutWalkMacro({ q: macroString, limit: 100, frameIds: 2 });
  assert.equal(generic.some(line => /^elseif/.test(line)), false, 'no elseif in the macro language');
  assert.ok(generic.includes('if %ln >= 100 then'));
  // The sample macro reads the layout only when asked; otherwise it is unchanged.
  const root = path.resolve('tmp/macro-contract-test');
  const command = extra => compileSample({ nonce: '12345678-1234-1234-1234-123456789abc', output: path.join(root, 'document.jtd'), resultPath: path.join(root, 'result.txt'), bodyPath: path.join(root, 'body.txt'), donePath: path.join(root, 'done.txt'), text: '甲乙丙', settings: {}, ...extra });
  assert.equal(command({}).includes('layout.'), false);
  const source = command({ layoutReadback: 'lines' });
  assert.ok(source.includes('%phase="layout"')); assert.ok(source.indexOf('%phase="layout"') > source.indexOf('%phase="reopen"'));
  assert.throws(() => command({ layoutReadback: 'pages' }), /layoutReadback/);
});

test('CR-019: layoutReadback compiles for text, paragraphs and (CR-034) keisen-table documents only and keeps other samples unchanged', async () => {
  const text = await loadCatalog('examples/agent/01-minimal.json');
  const sample = structuredClone(text.samples[0]); sample.layoutReadback = 'characters';
  const job = compileCatalog({ ...text, samples: [sample] }).jobs[0];
  assert.deepEqual(job.recipe.samples.map(s => [s.id, s.layoutReadback ?? null]), [[sample.id, 'characters']]);
  assert.equal(compileCatalog(text).jobs[0].recipe.samples.some(s => 'layoutReadback' in s), false);
  // CR-034: a keisen table's layout is walked without the request text (its canvas is changed by the cell texts).
  const table = await loadCatalog('examples/agent/05-keisen-table.json');
  const lines = structuredClone(table.samples[0]); lines.layoutReadback = 'lines';
  assert.equal(compileCatalog({ ...table, samples: [lines] }).jobs[0].recipe.samples.at(-1).layoutReadback, 'lines');
  const rules = await loadCatalog('examples/agent/50-body-rules.json');
  const bad = structuredClone(rules.samples[0]); bad.layoutReadback = 'lines';
  assert.throws(() => validateCatalog({ ...rules, samples: [bad] }), /text, paragraphs and keisen-table documents/);
  const wrong = structuredClone(sample); wrong.layoutReadback = 'pages';
  assert.throws(() => validateCatalog({ ...text, samples: [wrong] }));
});

test('0.34.1 (CR-028): the walk skips the empty slots of a line end that is not justified, more than a whole line of the widest style', () => {
  // line-ends-no-justify (2026-11-23): the line kept 38 characters and the cursor stepped
  // through 4 empty slots (columns 39 to 42, character type 0) before 九 at the head of the next line.
  const widest = SAMPLE_SCHEMA.$defs.documentStyle.properties.chars.maximum;
  assert.ok(LAYOUT_LIMITS.skips > widest + 4, `skips ${LAYOUT_LIMITS.skips} must exceed a ${widest}-character line and the slots past its end`);
  const walk = layoutMacro({ text: '八九、', q: macroString, frameIds: 1 });
  assert.equal(walk.filter(line => line === `if %ls >= ${LAYOUT_LIMITS.skips} then`).length, 1);
  const m = { 'layout.0.0': '0|八|1|10|38|168.75|83.28|168.75|86.98', 'layout.0.1': '4|九|1|11|1|30|89.2|30|92.9', 'layout.0.2': '0|、|1|11|2|33.75|89.2|33.75|92.9' };
  const { layout, differences } = buildLayout(m, { mode: 'characters', text: '八九、' });
  assert.deepEqual(differences, []);
  assert.deepEqual(layout.characters.map(c => [c.offset, c.char, c.row, c.skippedSlots ?? 0]), [[0, '八', 10, 0], [1, '九', 11, 4], [2, '、', 11, 0]]);
  assert.deepEqual(layout.paragraphs[0].lines.map(line => [line.row, line.offset, line.length]), [[10, 0, 1], [11, 1, 2]]);
  // The walk of an unknown body has no skip limit: a type-0 slot is stepped over, only type 10 ends a paragraph.
  assert.ok(!layoutWalkMacro({ q: macroString }).some(line => line.startsWith('if %ls >=')));
});

test('CR-030: in a paragraph with tabs the walk records a tab (character type 9) as a tab instead of skipping it; other paragraphs keep their walk', () => {
  const walk = layoutMacro({ text: '目次\n第一章\t12', q: macroString, frameIds: 1 });
  const plain = layoutMacro({ text: '目次\n第一章12', q: macroString, frameIds: 1 });
  assert.equal(walk.filter(line => line === 'if GetCharacterType() = 9 then').length, 1);
  assert.ok(walk.some(line => line.includes('Char(9,5)')));
  assert.ok(!plain.some(line => line.includes('GetCharacterType')));
  assert.deepEqual(walk.slice(0, walk.indexOf('NextParagraph(1)')), plain.slice(0, plain.indexOf('NextParagraph(1)')));
  // The record of a right tab at 40mm: the tab at column 4, the text after it ending at 70mm.
  const m = { 'layout.0.0': '0|目|1|1|1|30|30|30|33.7', 'layout.0.1': '0|次|1|1|2|33.75|30|33.75|33.7', 'layout.1.0': '0|第|1|2|1|30|35.92|30|39.62', 'layout.1.1': '0|一|1|2|2|33.75|35.92|33.75|39.62', 'layout.1.2': '0|章|1|2|3|37.5|35.92|37.5|39.62',
    'layout.1.3': '0|\t|1|2|4|41.25|35.92|41.25|39.62', 'layout.1.4': '0|1|1|2|5|66|35.92|66|39.62', 'layout.1.5': '0|2|1|2|6|68|35.92|68|39.62' };
  const { layout, differences } = buildLayout(m, { mode: 'characters', text: '目次\n第一章\t12' });
  assert.deepEqual(differences, []);
  assert.deepEqual(layout.paragraphs[1].lines[0].segments.map(s => [s.offset, s.length, s.startMm]), [[0, 4, 30], [4, 2, 66]]);
  assert.equal(layout.characters.find(c => c.paragraph === 1 && c.offset === 3).char, '\t');
});
