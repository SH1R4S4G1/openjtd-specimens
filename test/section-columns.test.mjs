import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { compileCatalog } from '../src/sample-catalog.mjs';
import { runMacroExperiment } from '../src/macro-run.mjs';
import { columnsMacro, verifyColumns } from '../src/document-columns.mjs';

// CR-036: column and page breaks in whole-document columns, and a body of up to 4000 characters.
const catalog = JSON.parse(readFileSync(new URL('../examples/agent/59-section-columns.json', import.meta.url), 'utf8'));
const jobs = Object.fromEntries(compileCatalog(catalog).jobs.map(job => [job.sampleId, job]));

test('CR-036: breaks compile to the recipe and reach the adapter with a longer timeout', async t => {
  const flow = jobs['section-two-columns-flow'].recipe.samples.at(-1);
  assert.deepEqual(flow.columnBreaks, [{ paragraph: 3, kind: 'column' }, { paragraph: 5, kind: 'page' }]);
  assert.equal(jobs['section-two-columns-plain'].recipe.samples.at(-1).columnBreaks, undefined);
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'section-columns-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const calls = [];
  const adapter = { connect: async () => ({ test: true }), createSample: async args => {
    calls.push(args);
    await fs.writeFile(args.sample.documentPath, 'fixture JTD');
    const observed = { settings: {}, fullName: args.sample.documentPath };
    return { source: 'fixture', resultBytes: Buffer.from('﻿fixture', 'utf16le'), observed: { 'before-save': observed, reopened: observed }, body: args.text, launch: {}, durationMs: 1,
      verification: { method: 'macro-getter', passed: true, reopened: true, bodyMatches: true, differences: [] } };
  } };
  await runMacroExperiment(jobs['section-two-columns-flow'].recipe, { adapter, outputRoot: dir });
  const sample = calls.find(call => call.documentColumns?.length);
  assert.deepEqual(sample.columnBreaks, [{ paragraph: 3, kind: 'column' }, { paragraph: 5, kind: 'page' }], 'createSample receives the breaks');
  assert.ok(sample.timeoutMs > 120000, 'a long column walk gets a longer timeout');
});

test('CR-036: breaks are inserted last first after the columns and verified by their mark types', () => {
  const text = ['一'.repeat(30), '二'.repeat(30), '三'.repeat(30), '四'.repeat(30)].join('\n');
  const breaks = [{ paragraph: 1, kind: 'column' }, { paragraph: 3, kind: 'page' }];
  const { apply } = columnsMacro({ text, steps: [2], q: s => JSON.stringify(s), breaks });
  const inserts = apply.filter(line => /^Insert/.test(line));
  assert.deepEqual(inserts, ['InsertPage(1)', 'InsertColumns()']);
  assert.ok(apply.indexOf('InsertPage(1)') > apply.indexOf('Columns(2)'));
  // Synthetic readback: after the breaks the paragraphs sit at 0, 2, 3, 5 with break paragraphs at 1 and 4.
  const lines = text.split('\n'), meta = {};
  for (const [stage, walk] of [['initial', [0, 1, 2, 3]], ['step-0', [0, 1, 2, 3]], ['breaks', [0, 2, 3, 5]], ['before-save', [0, 2, 3, 5]], ['reopened', [0, 2, 3, 5]]])
    for (const [p, w] of walk.entries()) { [...lines[p]].forEach((c, k) => { meta[`columns.${stage}.${w}.${k}.char`] = c; meta[`columns.${stage}.${w}.${k}.count`] = stage === 'initial' ? '1' : '2'; });
      meta[`columns.${stage}.${w}.lines`] = '1'; meta[`columns.${stage}.${w}.text.1`] = lines[p];
      if (['breaks', 'before-save', 'reopened'].includes(stage)) for (const [b, type] of [[1, '10'], [4, '12']]) { meta[`columns.${stage}.break.${b}`] = type; meta[`columns.${stage}.after.${b}`] = '1/1/1|30,30'; } }
  const good = verifyColumns(meta, { text, steps: [2], breaks });
  assert.deepEqual(good.differences, []);
  assert.equal(good.proof.breakChecks.length, 6);
  assert.equal(verifyColumns({ ...meta, 'columns.reopened.break.4': '10' }, { text, steps: [2], breaks }).proof.passed, false, 'a page break must read type 12');
  assert.throws(() => columnsMacro({ text, steps: [2], q: JSON.stringify, breaks: [{ paragraph: 0, kind: 'page' }] }), /increasing paragraph/);
});
