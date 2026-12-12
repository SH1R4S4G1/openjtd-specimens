import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compileCatalog } from '../src/sample-catalog.mjs';
import { expandExperiment } from '../src/experiment.mjs';
import { compileSample, macroString } from '../src/adapters/macro.mjs';

// CR-035 ①: a vertical text may hold several paragraphs and range annotations.
const catalog = JSON.parse(readFileSync(new URL('../examples/agent/56-vertical-text.json', import.meta.url), 'utf8'));
const paths = { nonce: '00000000-0000-0000-0000-000000000000', output: 'C:/w/document.jtd', resultPath: 'C:/w/r.txt', bodyPath: 'C:/w/b.txt', donePath: 'C:/w/d.txt' };
function sampleMacro(recipe) {
  const plan = expandExperiment(recipe), spec = plan.samples.at(-1);
  return compileSample({ ...paths, input: 'C:/w/baseline.jtd', text: plan.text, settings: spec.settings, layoutPriority: spec.layoutPriority ?? 'preserve', features: spec.features ?? {},
    captureFeatures: true, targets: plan.targets, operations: spec.operations ?? [], layoutReadback: spec.layoutReadback ?? null });
}
const guard = orientation => `if %rangeLayout(${macroString('文字組')}) = ${orientation} then`;

test('CR-035: vertical texts with several paragraphs and annotations compile to the range walk, guarded by the vertical direction', () => {
  const jobs = Object.fromEntries(compileCatalog(catalog).jobs.map(job => [job.sampleId, job.recipe]));
  assert.equal(Object.keys(jobs).length, 8);
  for (const [id, recipe] of Object.entries(jobs)) {
    assert.equal(recipe.samples.at(-1).features.layout.orientation, 2, id);
    assert.ok(recipe.targets?.length, `${id} takes the per-character walk`);
    const macro = sampleMacro(recipe);
    assert.ok(macro.includes(guard(2)) && !macro.includes(guard(1)), id);
  }
  // The same annotations in horizontal writing keep the horizontal guard.
  const horizontal = structuredClone(catalog);
  horizontal.samples = [horizontal.samples.find(s => s.id === 'vertical-mixed-size')];
  horizontal.samples[0].document.writingMode = 'horizontal';
  const macro = sampleMacro(compileCatalog(horizontal).jobs[0].recipe);
  assert.ok(macro.includes(guard(1)) && !macro.includes(guard(2)));
  // A vertical body over 2000 characters stays refused (CR-003's long-body walk is horizontal).
  const long = structuredClone(catalog);
  long.samples = [{ ...long.samples[0], layoutReadback: undefined, document: { kind: 'text', writingMode: 'vertical', text: 'あ'.repeat(2001) } }];
  delete long.samples[0].layoutReadback;
  assert.throws(() => compileCatalog(long), /vertical writing requires a text of at most 2000 characters/);
});

// CR-034 ①: a vertical keisen table, a table of up to 24 lines on page 1, and its layout walk.
test('CR-034: vertical keisen tables compile with the vertical guard, tall canvases loop, and the layout walk ignores the canvas text', () => {
  const tables = JSON.parse(readFileSync(new URL('../examples/agent/57-vertical-keisen-table.json', import.meta.url), 'utf8'));
  const jobs = Object.fromEntries(compileCatalog(tables).jobs.map(job => [job.sampleId, job.recipe]));
  assert.deepEqual(Object.keys(jobs).sort(), ['vertical-table-large-chars-14', 'vertical-table-large-chars-17', 'vertical-table-pages', 'vertical-table-rows-2', 'vertical-table-rows-3', 'vertical-table-rows-5', 'vertical-table-rule-lines-half', 'vertical-table-rule-lines-wider']);
  // CR-034 ②: a cell text size is set after the text is typed and read back for each character.
  const large = jobs['vertical-table-large-chars-17'], lp = expandExperiment(large), ls = lp.samples.at(-1);
  const largeMacro = compileSample({ ...paths, input: 'C:/w/baseline.jtd', text: lp.text, settings: ls.settings, layoutPriority: ls.layoutPriority ?? 'preserve', features: ls.features ?? {}, captureFeatures: true,
    keisenCanvas: lp.keisenCanvas, keisenOperations: ls.keisenOperations ?? [], layoutReadback: ls.layoutReadback ?? null });
  assert.ok(largeMacro.includes('CharacterAttribute(,,,,17)') && largeMacro.includes('keisen.before-save.size.cell-0.0=') && !largeMacro.includes('keisen.initial.size.'));
  // CR-034 ③: a vertical table may continue onto page 2.
  assert.equal(jobs['vertical-table-pages'].keisenCanvas.paged, true);
  const tall = jobs['vertical-table-rows-5'];
  assert.equal(tall.keisenCanvas.rows, 14, 'rows 2+5+4 = 11 lines on page 1 without allowPageBreak');
  assert.equal(tall.keisenCanvas.paged, undefined);
  const plan = expandExperiment(tall), spec = plan.samples.at(-1), baseline = plan.samples[0];
  assert.equal(spec.features.layout.orientation, 2);
  const macro = (s, input) => compileSample({ ...paths, input, text: plan.text, settings: s.settings, layoutPriority: s.layoutPriority ?? 'preserve', features: s.features ?? {}, captureFeatures: true,
    keisenCanvas: plan.keisenCanvas, keisenOperations: s.keisenOperations ?? [], layoutReadback: s.layoutReadback ?? null });
  const sample = macro(spec, 'C:/w/baseline.jtd');
  assert.ok(sample.includes(`if %keisenLayout(${macroString('文字組')}) = 2 then`));
  // The layout of a table document is walked to the document end, not over the request text's paragraphs.
  assert.ok(sample.includes('JumpEnd()') && !sample.includes('for %lk = 0 to'));
  // The baseline of a canvas over 12 rows reads its grid in a runtime loop (no unrolled Jump per point).
  assert.equal((macro(baseline, null).match(/Jump\(1,\d+,\d+\)/g) ?? []).length < 50, true);
  // A horizontal table of 24 lines needs no allowPageBreak now; 25 lines is refused.
  const horizontal = structuredClone(tables); horizontal.samples = [structuredClone(tables.samples[0])];
  delete horizontal.samples[0].variants; delete horizontal.samples[0].document.writingMode; delete horizontal.samples[0].layoutReadback;
  horizontal.samples[0].document.rowHeights = [8, 8, 8];
  assert.equal(compileCatalog(horizontal).jobs[0].recipe.keisenCanvas.rows, 27);
  const over = structuredClone(horizontal); over.samples[0].document.rows = 4; over.samples[0].document.rowHeights = [8, 8, 8, 2];
  assert.throws(() => compileCatalog(over), /total row height <= 24 lines \(got 26 lines\)/);
});

// CR-035 ②: 縦中横 is applied with SetTateChuYoko(0); after it the walk reads its one position for each character.
test('CR-035: tate-chu-yoko compiles for vertical text only, 1..8 characters, and reads the group text after it is applied', () => {
  const job = compileCatalog(catalog).jobs.find(j => j.sampleId === 'vertical-tate-chu-yoko');
  const macro = sampleMacro(job.recipe);
  assert.ok(macro.includes('SetTateChuYoko(0)'));
  // The stage names are printed as macro strings; the key itself is ASCII.
  for (const stage of ['step-1', 'step-2', 'before-save']) assert.ok(macro.includes(`range.${stage}.tcy.1=`), stage);
  assert.ok(!macro.includes('range.initial.tcy.'));
  assert.ok(macro.includes('range.step-2.tcy.8=') && !macro.includes('range.step-1.tcy.8='), 'a group is read only after it is applied');
  const one = s => { const c = structuredClone(catalog); c.samples = [structuredClone(catalog.samples.find(x => x.id === 'vertical-tate-chu-yoko'))]; s(c.samples[0]); return c; };
  assert.throws(() => compileCatalog(one(x => { x.document.writingMode = 'horizontal'; })), /縦中横 needs writingMode vertical/);
  assert.throws(() => compileCatalog(one(x => { x.document.text = '第一二三四五六七八九回です。'; x.document.annotations = [{ capability: 'tate-chu-yoko', range: { start: 1, end: 10, text: '一二三四五六七八九' }, parameters: {} }]; })), /1..8 characters/);
});
