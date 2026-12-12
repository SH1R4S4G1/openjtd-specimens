import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compileCatalog } from '../src/sample-catalog.mjs';
import { trailingMacro, verifyTrailing } from '../src/trailing-paragraphs.mjs';

// CR-039: empty paragraphs after a table or a text, their pages and the document end.
const catalog = JSON.parse(readFileSync(new URL('../examples/agent/62-trailing-blank-lines.json', import.meta.url), 'utf8'));
const jobs = Object.fromEntries(compileCatalog(catalog).jobs.map(job => [job.sampleId, job.recipe]));

test('CR-039: blankLinesAfter and trailingBlankLines append empty paragraphs and ask for their readback', () => {
  const table = jobs['table-end-at-40-after-2'];
  assert.equal(table.keisenCanvas.trailing, 2);
  assert.equal(table.samples.at(-1).trailingParagraphs, 2);
  assert.ok(table.text.endsWith('\r\n\r\n'));
  const text = jobs['text-40-lines-after-1'];
  assert.equal(text.samples.at(-1).trailingParagraphs, 1);
  assert.equal(text.text.split('\n').length, 41);
  const { snapshot } = trailingMacro({ text: text.text, count: 1, q: JSON.stringify });
  assert.ok(snapshot('reopened').includes('NextParagraph(40)') && snapshot('reopened').includes('JumpEnd()'));
  assert.throws(() => trailingMacro({ text: 'あ\nい', count: 1, q: JSON.stringify }), /end with that many empty paragraphs/);
});

test('CR-039: the last empty paragraph must be the document end, the others paragraph ends; both stages agree', () => {
  const text = 'あ\nい\n\n', meta = {};
  for (const stage of ['before-save', 'reopened']) Object.assign(meta, { [`trailing.${stage}.2`]: '10|1/40|30,265', [`trailing.${stage}.3`]: '0|2/1|30,30', [`trailing.${stage}.end`]: '2/1|30,30' });
  const good = verifyTrailing(meta, { text, count: 2 });
  assert.deepEqual(good.differences, []);
  assert.equal(good.proof.pages, 2);
  assert.equal(verifyTrailing({ ...meta, 'trailing.reopened.end': '2/2|30,35.9' }, { text, count: 2 }).proof.passed, false);
  assert.equal(verifyTrailing({ ...meta, 'trailing.before-save.2': '21|1/40|30,265' }, { text, count: 2 }).proof.passed, false);
});

test('CR-039: the runner passes the empty paragraphs to createSample', async t => {
  const { default: fs } = await import('node:fs/promises');
  const { default: os } = await import('node:os');
  const { default: path } = await import('node:path');
  const { runMacroExperiment } = await import('../src/macro-run.mjs');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'trailing-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  for (const id of ['table-end-at-40-after-2', 'text-40-lines-after-1']) {
    const calls = [];
    const adapter = { connect: async () => ({ test: true }), createSample: async args => {
      calls.push(args);
      await fs.writeFile(args.sample.documentPath, 'fixture JTD');
      const observed = { settings: {}, fullName: args.sample.documentPath };
      return { source: 'fixture', resultBytes: Buffer.from('﻿fixture', 'utf16le'), observed: { 'before-save': observed, reopened: observed }, body: args.text, launch: {}, durationMs: 1,
        verification: { method: 'macro-getter', passed: true, reopened: true, bodyMatches: true, differences: [] } };
    } };
    await runMacroExperiment(jobs[id], { adapter, outputRoot: path.join(dir, id) });
    assert.equal(calls.at(-1).trailingParagraphs, id.endsWith('2') ? 2 : 1, id);
  }
});
