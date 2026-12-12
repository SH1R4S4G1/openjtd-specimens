import test from 'node:test';
import assert from 'node:assert/strict';
import { compileCatalog, validateCatalog, loadCatalog } from '../src/sample-catalog.mjs';
import { parsePath, expandVariants } from '../src/variants.mjs';

const fail = (id, message) => { throw Object.assign(new Error(`${id}: ${message}`), { code: 'ERR_SAMPLE_SEMANTIC' }); };

test('CR-018: paths are keys and list entries under document', () => {
  assert.deepEqual(parsePath('document.frames[0].placement.horizontal.distanceChars'), ['document', 'frames', 0, 'placement', 'horizontal', 'distanceChars']);
  for (const bad of ['frames[0].left', 'document', 'document..x', 'document.frames[x]', 'document.__proto__x[0]extra', 'document.frames[123]', 'title']) assert.equal(parsePath(bad), null, bad);
});

test('CR-018: variants expand to the combinations of their axes with ids from the labels, an expected entry per axis and an optional control', async () => {
  const catalog = await loadCatalog('examples/agent/42-variants.json');
  const compiled = compileCatalog(catalog);
  assert.deepEqual(compiled.jobs.map(job => job.sampleId), ['both-left-0p5', 'both-left-1', 'both-left-2', 'both-left-3', 'both-none', 'both-right-2', 'both-gap-2', 'pitch-three-quarters', 'pitch-half', 'pitch-quarter']);
  // request.json keeps the request as written; the expanded samples go beside it.
  assert.equal(compiled.catalog.samples.length, 4); assert.equal(compiled.expandedCatalog.samples.length, 10);
  assert.deepEqual(compiled.jobs[0].variant, { of: 'both-left', values: { left: 0.5 } });
  assert.deepEqual(compiled.jobs[4].variant, { of: 'both-left', control: true });
  const expanded = Object.fromEntries(compiled.expandedCatalog.samples.map(s => [s.id, s]));
  assert.deepEqual(expanded['both-left-2'].expected.at(-1), { property: 'variant.left', value: 2 });
  assert.equal('variants' in expanded['both-left-2'], false);
  // The control without its only element is the same body as a text document.
  assert.deepEqual([expanded['both-none'].document.kind, expanded['both-none'].feature, expanded['both-none'].document.frames], ['text', 'plain-text', undefined]);
  assert.equal(expanded['both-none'].document.text, catalog.samples[0].document.text);
  // Distances in characters and lines become mm on the default 40x40 grid (3.75 x 5.925mm).
  const frame = id => compiled.jobs.find(job => job.sampleId === id).recipe.samples.at(-1).frames[0].placement;
  assert.deepEqual(frame('both-left-0p5'), { anchor: 1, horizontal: { align: 1, distance: 1.88 }, vertical: { align: 1, distance: 14.81 }, fromMargin: 1 });
  assert.equal(frame('both-left-3').horizontal.distance, 11.25);
  assert.deepEqual(frame('both-right-2').horizontal, { align: 3, distance: 7.5 });
  assert.equal(compiled.jobs.find(job => job.sampleId === 'pitch-quarter').recipe.samples.at(-1).paragraphOperations[0].value, 5);
});

test('CR-018: variant errors name the sample and the rule', async () => {
  const catalog = await loadCatalog('examples/agent/42-variants.json');
  const variants = input => input.samples[0].variants;
  for (const [mutate, pattern] of [
    [input => { variants(input).axes[0].path = 'document.frames[3].placement'; }, /does not lead to a field/],
    [input => { variants(input).axes[0].values = [{ chars: 1 }]; }, /no label/],
    [input => { variants(input).axes[0].labels = ['a']; }, /one entry per value/],
    [input => { variants(input).idPattern = 'both-left'; }, /must contain \{left\}/],
    [input => { variants(input).idPattern = 'both-{left}-{top}'; }, /\{top\}, which is not an axis/],
    [input => { variants(input).axes[0].values = [1, 1]; }, /duplicate/],
    [input => { variants(input).control.id = 'both-left-1'; }, /duplicate/],
    [input => { variants(input).control.remove = ['document.columns']; }, /is not a field/],
    [input => { variants(input).axes[0].values = [-1]; }, /./],
    [input => { variants(input).axes.push({ name: 'top', path: 'document.frames[0].placement.vertical.distanceLines', values: Array.from({ length: 50 }, (_, k) => k) }); variants(input).idPattern = 'l{left}-t{top}'; }, /expands to 200|at most 200/],
  ]) { const input = structuredClone(catalog); mutate(input); assert.throws(() => validateCatalog(input), pattern); }
});

test('CR-018: distances in characters or lines need fromMargin and a known grid, and use the style', async () => {
  const catalog = await loadCatalog('examples/agent/42-variants.json');
  const sample = structuredClone(catalog.samples[1]);
  const placement = s => s.document.frames[0].placement, compile = s => compileCatalog({ ...catalog, samples: [s] }).jobs[0].recipe.samples.at(-1).frames[0].placement;
  const styled = structuredClone(sample); styled.document.style = { layoutPriority: 'counts', chars: 30, lines: 30, marginTop: 30, marginBottom: 30, marginLeft: 30, marginRight: 30 };
  assert.deepEqual([compile(styled).horizontal.distance, compile(styled).vertical.distance], [10, 19.75]);
  for (const [mutate, pattern] of [
    [s => { placement(s).fromMargin = false; }, /needs fromMargin true/],
    [s => { placement(s).horizontal.distanceMm = 3; }, /not both/],
    [s => { s.document.style = { layoutPriority: 'spacing', characterSpacing: 1, lineSpacing: 60, marginTop: 30, marginBottom: 30, marginLeft: 30, marginRight: 30 }; }, /layoutPriority counts/],
    [s => { s.document.page = { paper: 'A5', orientation: 'portrait' }; }, /A4 portrait/],
  ]) { const s = structuredClone(sample); mutate(s); assert.throws(() => validateCatalog({ ...catalog, samples: [s] }), pattern); }
});

test('CR-018: a catalog without variants compiles exactly as before', async () => {
  const catalog = await loadCatalog('examples/agent/41-frame-placement.json');
  const compiled = compileCatalog(catalog);
  assert.equal(compiled.expandedCatalog, undefined); assert.deepEqual(compiled.catalog, catalog);
  assert.equal(compiled.jobs.some(job => 'variant' in job), false);
  const { samples, origin } = expandVariants(catalog.samples, fail);
  assert.equal(samples, samples); assert.equal(origin.size, 0); assert.deepEqual(samples, catalog.samples);
});
