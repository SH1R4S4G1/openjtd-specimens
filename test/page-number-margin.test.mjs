import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compileCatalog } from '../src/sample-catalog.mjs';

const read = name => JSON.parse(readFileSync(new URL(`../examples/agent/${name}`, import.meta.url), 'utf8'));
const text = 'ページ番号の保存を調べる見本です。\n二つ目の段落です。\n三つ目の段落です。';
const sample = (id, pageNumber, document = {}) => ({ id, title: id, purpose: id, feature: 'document-page', testIntent: 'comparison',
  expected: [{ property: 'pageNumber.marginMm', value: pageNumber.marginMm ?? 0 }], document: { kind: 'text', text, pageNumber, ...document } });
const compile = (...samples) => compileCatalog({ schemaVersion: 1, id: 'cr050', samples });
const page = job => job.recipe.samples.at(-1).features.page;
const refuses = (samples, message) => assert.throws(() => compile(...samples), error => { assert.equal(error.code, 'ERR_SAMPLE_SEMANTIC'); assert.match(error.message, message); return true; });

test('CR-050: a decimal page number distance is refused before a run, naming the field and what it would read back as', () => {
  refuses([sample('cr050-b12p5', { position: 'bottom-center', marginMm: 12.5 })],
    /^cr050-b12p5: document\.pageNumber\.marginMm: 12\.5 mm would read back as 13 \(GetDocumentStylePage gives the page number distance in whole mm\); give a whole number$/);
  refuses([sample('cr050-b33p33', { position: 'bottom-center', marginMm: 33.33 })], /cr050-b33p33: document\.pageNumber\.marginMm: 33\.33 mm would read back as 33 /);
  refuses([sample('cr050-t7p5', { position: 'top-center', marginMm: 7.5 })], /cr050-t7p5: document\.pageNumber\.marginMm: 7\.5 mm would read back as 8 /);
  // Measured on Ichitaro 2026 (tmp/cr050-probe): 12.49 -> 12, 0.5 -> 1, 0.01 -> 0.
  refuses([sample('a', { position: 'bottom-center', marginMm: 12.49 })], /12\.49 mm would read back as 12 /);
  refuses([sample('b', { position: 'bottom-center', marginMm: 0.5 })], /0\.5 mm would read back as 1 /);
  refuses([sample('c', { position: 'bottom-center', marginMm: 0.01 })], /0\.01 mm would read back as 0 /);
  // The structured documents take the same check.
  const footer = read('24-page-number.json').samples.find(s => s.id === 'page-number-with-footer');
  refuses([{ ...footer, document: { ...footer.document, pageNumber: { position: 'bottom-right', marginMm: 12.5 } } }], /page-number-with-footer: document\.pageNumber\.marginMm: 12\.5 mm/);
  assert.deepEqual(page(compile({ ...footer, document: { ...footer.document, pageNumber: { position: 'bottom-right', marginMm: 12 } } }).jobs[0]), { position: 3, margin: 12, marginUnit: 1 });
});

test('CR-050: whole mm distances compile as before (the two integer samples of the request and the ends of the range)', () => {
  const jobs = compile(sample('cr050-b18', { position: 'bottom-center', marginMm: 18 }), sample('cr050-b40', { position: 'bottom-center', marginMm: 40 }),
    sample('zero', { position: 'bottom-center', marginMm: 0 }), sample('fifty', { position: 'top-center', marginMm: 50 })).jobs;
  assert.deepEqual(jobs.map(page), [{ position: 2, margin: 18, marginUnit: 1 }, { position: 2, margin: 40, marginUnit: 1 }, { position: 2, margin: 0, marginUnit: 1 }, { position: 5, margin: 50, marginUnit: 1 }]);
  assert.deepEqual(page(compile(sample('none', { position: 'bottom-center' })).jobs[0]), { position: 2 });
  assert.deepEqual(read('24-page-number.json').samples.find(s => s.id === 'top-center-margin').document.pageNumber.marginMm, 12);
});

test('CR-050: a decimal on a variants axis refuses the expanded sample that carries it', () => {
  const base = sample('pn', { position: 'bottom-center', marginMm: 18 });
  const variants = values => ({ ...base, variants: { idPattern: 'pn-{mm}', axes: [{ name: 'mm', path: 'document.pageNumber.marginMm', values }] } });
  assert.equal(compile(variants([12, 13, 40])).jobs.length, 3);
  refuses([variants([12, 12.5])], /^pn-12p5: document\.pageNumber\.marginMm: 12\.5 mm would read back as 13 /);
});
