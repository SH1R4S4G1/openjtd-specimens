import test from 'node:test';
import assert from 'node:assert/strict';
import { compileCatalog, loadCatalog } from '../src/sample-catalog.mjs';
import { expandExperiment } from '../src/experiment.mjs';
import { compileSample } from '../src/adapters/macro.mjs';
import { validateKeisenOperations } from '../src/keisen.mjs';

// CR-032: body rules (本文罫線) published as the body-rules document.
const rule = (fr, fc, tr, tc, lineType, color = 'R0G0B0') => ({ from: { row: fr, column: fc }, to: { row: tr, column: tc }, lineType, color });
const sample = rules => ({ id: 's', title: 's', purpose: '本文罫線', feature: 'body-keisen', expected: [{ property: 'rules[0].lineType', value: rules[0].lineType }], document: { kind: 'body-rules', rules } });
const compile = rules => compileCatalog({ schemaVersion: 1, id: 'cr032', samples: [sample(rules)] }).jobs[0];
const paths = { nonce: '00000000-0000-0000-0000-000000000000', output: 'C:/w/document.jtd', resultPath: 'C:/w/r.txt', bodyPath: 'C:/w/b.txt', donePath: 'C:/w/d.txt' };

test('CR-032: body rules compile to line operations on a blank canvas with a guard line and column after the farthest point', async () => {
  const job = compile([rule(2, 2, 2, 40, 12), rule(1, 20, 6, 20, 12)]);
  assert.deepEqual(job.capabilities, ['body-keisen']);
  assert.deepEqual(job.recipe.keisenCanvas, { rows: 7, columns: 41 });
  assert.equal(job.recipe.text.split('\r\n').length, 7);
  assert.equal(job.recipe.text.split('\r\n')[0], '　'.repeat(21));
  const ops = job.recipe.samples.find(item => item.id === 's').keisenOperations;
  assert.deepEqual(ops, [{ type: 'line', mode: 'draw', from: { row: 2, column: 2 }, to: { row: 2, column: 40 }, lineType: 12, color: 'R0G0B0' }, { type: 'line', mode: 'draw', from: { row: 1, column: 20 }, to: { row: 6, column: 20 }, lineType: 12, color: 'R0G0B0' }]);
  // The first line and column of the document need no guard before them; one after the line is required.
  assert.doesNotThrow(() => validateKeisenOperations([{ type: 'line', mode: 'draw', from: { row: 1, column: 1 }, to: { row: 1, column: 4 }, lineType: 1, color: 'R0G0B0' }], { rows: 3, columns: 5 }));
  assert.throws(() => validateKeisenOperations([{ type: 'line', mode: 'draw', from: { row: 2, column: 1 }, to: { row: 2, column: 5 }, lineType: 1, color: 'R0G0B0' }], { rows: 3, columns: 5 }), /observation margin/);
  // The full macro draws each rule with Keisen and reads the wide canvas with runtime loops.
  const plan = expandExperiment(job.recipe), spec = plan.samples.find(item => item.id === 's');
  const macro = compileSample({ ...paths, input: 'C:/w/baseline.jtd', text: plan.text, settings: spec.settings, features: spec.features ?? {}, captureFeatures: true, keisenCanvas: plan.keisenCanvas, keisenOperations: spec.keisenOperations });
  assert.match(macro, /KeisenMode\(2,1,1\)\r\nJump\(1,2,2\)\r\nKeisenStart\(\)\r\nJump\(1,2,40\)\r\nKeisenEnd\(\)\r\nKeisen\(1,12,"R0G0B0"\)/);
  assert.match(macro, /for %ky=1 to 7\r\nfor %kx=1 to 41/);
  // Small canvases keep at least 3 rows and 5 columns.
  assert.deepEqual(compile([rule(1, 1, 1, 2, 1)]).recipe.keisenCanvas, { rows: 3, columns: 5 });
  // Example 50 compiles.
  assert.equal(compileCatalog(await loadCatalog('examples/agent/50-body-rules.json')).jobs.length, 2);
});

test('CR-032: a rule must be horizontal or vertical, longer than a point and leave a guard column on the line', () => {
  assert.throws(() => compile([rule(2, 2, 4, 6, 1)]), { message: 's: rules[0]: a rule is horizontal (same row) or vertical (same column) and longer than a point (got from (row 2, column 2) to (row 4, column 6))' });
  assert.throws(() => compile([rule(2, 2, 2, 2, 1)]), /longer than a point/);
  assert.throws(() => compile([rule(1, 2, 1, 79, 1), rule(2, 2, 2, 80, 1)]), { code: 'ERR_SAMPLE_SCHEMA' });
  assert.throws(() => compile([rule(12, 2, 12, 9, 1)]), { code: 'ERR_SAMPLE_SCHEMA' });
  assert.throws(() => compile([rule(2, 2, 2, 9, 16)]), { code: 'ERR_SAMPLE_SCHEMA' });
  assert.throws(() => compile(Array.from({ length: 9 }, (_, i) => rule(1, 2 + i * 2, 1, 3 + i * 2, 1))), { code: 'ERR_SAMPLE_SCHEMA' });
});
