import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compileCatalog } from '../src/sample-catalog.mjs';
import { validateFeatures } from '../src/features.mjs';

// CR-044: the horizontal and vertical scale of the document characters (DocumentStyleFont 横拡大率, 縦拡大率).
const example = JSON.parse(readFileSync(new URL('../examples/agent/64-document-font-scale.json', import.meta.url), 'utf8'));
const catalogOf = font => ({ schemaVersion: 1, id: 'scale', samples: [{ id: 's1', title: '倍率', purpose: '試し', feature: 'document-font', expected: [{ property: 'x', value: 1 }], document: { kind: 'text', text: '本文', font } }] });

test('CR-044: the font scale compiles to the document font feature with layout readback', () => {
  const fonts = Object.fromEntries(compileCatalog(example).jobs.map(job => [job.sampleId, job.recipe.samples.at(-1)]));
  assert.deepEqual(fonts['scale-50-100'].features.font, { size: 10.5, sizeUnit: 3, scaleY: 100, scaleX: 50 });
  assert.deepEqual(fonts['scale-100-50'].features.font, { size: 10.5, sizeUnit: 3, scaleY: 50, scaleX: 100 });
  assert.equal(fonts['scale-150-150'].layoutReadback, 'characters');
  assert.deepEqual(validateFeatures({ font: fonts['scale-75-75'].features.font }).font, { size: 10.5, sizeUnit: 3, scaleY: 75, scaleX: 75 });
  // Without the scale, the font compiles as before.
  assert.deepEqual(compileCatalog(catalogOf({ sizePt: 12 })).jobs[0].recipe.samples.at(-1).features.font, { size: 12, sizeUnit: 3 });
});

test('CR-044: the scale is a whole percent from 50 to 200', () => {
  for (const font of [{ scaleXPercent: 49 }, { scaleYPercent: 201 }, { scaleXPercent: 75.5 }]) assert.throws(() => compileCatalog(catalogOf(font)), /between 50 and 200|integer/, JSON.stringify(font));
  assert.equal(compileCatalog(catalogOf({ scaleXPercent: 200, scaleYPercent: 50 })).jobs.length, 1);
});
