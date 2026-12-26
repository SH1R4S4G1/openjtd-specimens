import test from 'node:test';
import assert from 'node:assert/strict';
import { compileCatalog } from '../src/sample-catalog.mjs';
import { compileSample, styleExtraDifferences, UNIT_ONLY_WAYS } from '../src/adapters/macro.mjs';
import { expandExperiment, UNIT_ONLY_VALUES } from '../src/experiment.mjs';
import { runMacroExperiment } from '../src/macro-run.mjs';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const text = 'ページ番号の保存を調べる見本です。\n二つ目の段落です。\n三つ目の段落です。';
const sample = (id, pageNumber, document = {}) => ({ id, title: id, purpose: id, feature: 'document-page', testIntent: 'comparison',
  expected: [{ property: 'pageNumber.position', value: pageNumber.position }], document: { kind: 'text', text, pageNumber, ...document } });
const compile = (...samples) => compileCatalog({ schemaVersion: 1, id: 'cr058', samples });
const recipe = s => compile(s).jobs[0].recipe.samples.at(-1);
const refuses = (s, message) => assert.throws(() => compile(s), error => { assert.match(error.message, message); return true; });
const margins = { marginTop: 30, marginBottom: 30, marginLeft: 30, marginRight: 30 };
const macro = (r, extra = {}) => compileSample({ nonce: '00000000-0000-0000-0000-000000000000', output: 'C:/x/out.jtd', input: 'C:/x/base.jtd', resultPath: 'C:/x/result.txt',
  bodyPath: 'C:/x/body.txt', donePath: 'C:/x/done.txt', text: 'x', settings: { ...margins, ...r.settings }, layoutPriority: r.layoutPriority ?? 'preserve',
  features: r.features, captureFeatures: true, pageNumberLast: r.pageNumberLast, pageNumberUnitOnly: r.pageNumberUnitOnly, ...extra }).split('\r\n');
const bottom = { position: 'bottom-center' };

test('CR-058: the unit alone is turned after the margins, by the page number command or by the margin command', () => {
  assert.deepEqual(Object.keys(UNIT_ONLY_WAYS), [...UNIT_ONLY_VALUES]);
  for (const writingMode of ['horizontal', 'vertical']) {
    const page = recipe(sample('p', { ...bottom, unitOnly: 'inch' }, { writingMode })), byMargins = recipe(sample('p', { ...bottom, unitOnly: 'inch-by-margins' }, { writingMode }));
    assert.equal(page.pageNumberUnitOnly, 'inch');
    assert.deepEqual({ ...byMargins, pageNumberUnitOnly: 'inch' }, page);
    assert.deepEqual(page.features.page, { position: 2 });
    const a = macro(page), b = macro(byMargins);
    // The two samples differ in the command and the phase label only.
    assert.equal(a.length, b.length);
    assert.deepEqual(a.map((line, i) => [line, b[i]]).filter(([x, y]) => x !== y),
      [['%phase="inch-unit-by-page-number"', '%phase="inch-unit-by-margins"'], ['DocumentStylePage(,,2)', 'DocumentStyleMargin(,,,,2)']]);
    // The page number is in its usual place; the unit is the last document-style command before the readback.
    const at = a.indexOf('DocumentStylePage(,,2)');
    assert.ok(a.indexOf('DocumentStylePage(2)') < a.indexOf('%phase="settings"'));
    assert.ok(a.indexOf('%phase="settings"') < at && at < a.indexOf('%result.LinePrint("[before-save]")'));
    assert.equal(a[at + 1], 'SetDocumentStyle()');
    assert.equal(a.slice(at + 2).some(line => /^(DocumentStyle|SetDocumentStyle)/.test(line)), false);
    // Without the switch only the phase, the command and the readback of two more units (a getter and a line each,
    // before save and after reopen) are missing; every other line is in the sample as it is.
    const plain = macro(recipe(sample('p', bottom, { writingMode })));
    assert.equal(a.filter(line => !plain.includes(line)).length, 2 + 2 * 2 * 2);
    assert.deepEqual(plain.filter(line => !a.includes(line)), []);
    assert.equal(plain.some(line => line.includes('GetDocumentStylePageDecoration') || line.includes('unit')), false);
  }
});

test('CR-058: a sample without unitOnly has no new Recipe field', () => {
  for (const pageNumber of [bottom, { ...bottom, marginMm: 25 }, { ...bottom, marginInch: 1 }, { ...bottom, marginMm: 0, setLast: true }])
    assert.equal(Object.hasOwn(recipe(sample('p', pageNumber)), 'pageNumberUnitOnly'), false);
});

test('CR-058: unitOnly is refused with a distance, setLast, another document kind, columnFormat and decimal margins', () => {
  const style = { layoutPriority: 'counts', chars: 40, lines: 40, ...margins };
  for (const unitOnly of UNIT_ONLY_VALUES) {
    refuses(sample('mm', { ...bottom, unitOnly, marginMm: 18 }), /document\.pageNumber\.unitOnly: cannot combine with marginMm/);
    refuses(sample('mmd', { ...bottom, unitOnly, marginMm: 12.5 }), /document\.pageNumber\.unitOnly: cannot combine with marginMm/);
    refuses(sample('in', { ...bottom, unitOnly, marginInch: 1 }), /document\.pageNumber\.unitOnly: cannot combine with marginInch/);
    refuses(sample('last', { ...bottom, unitOnly, setLast: true }), /document\.pageNumber\.unitOnly: cannot combine with setLast/);
    refuses(sample('col', { ...bottom, unitOnly }, { columnFormat: { gapMm: 5 } }), /document\.pageNumber\.unitOnly: cannot combine with columnFormat/);
    refuses(sample('par', { ...bottom, unitOnly }, { kind: 'paragraphs', headerFooter: { position: 'header', text: '頭の見本' } }), /document\.pageNumber\.unitOnly: only a text document/);
    refuses(sample('dec', { ...bottom, unitOnly }, { style: { ...style, marginLeft: 25.4 } }), /document\.pageNumber\.unitOnly: document\.style\.marginLeft 25\.4 mm cannot be compared in inch; give whole mm with unitOnly/);
  }
  // The round trip back to mm is not offered (declined part of the request).
  refuses(sample('back', { ...bottom, unitOnly: 'inch-then-mm' }), /document\.pageNumber\.unitOnly: must be one of inch, inch-by-margins/);
  // The messages of an inch distance are as before.
  refuses(sample('dec', { ...bottom, marginInch: 1 }, { style: { ...style, marginLeft: 25.4 } }), /pageNumber\.marginInch: document\.style\.marginLeft 25\.4 mm cannot be compared in inch; give whole mm with an inch page number distance/);
  refuses(sample('par', { ...bottom, marginInch: 1 }, { kind: 'paragraphs', headerFooter: { position: 'header', text: '頭の見本' } }), /marginInch: only a text document \(kind text\) takes an inch distance; the unit turns/);
});

test('CR-058: whole-mm margins of document.style are set and checked in mm before the unit is turned', () => {
  const style = { layoutPriority: 'counts', chars: 36, lines: 30, marginTop: 20, marginBottom: 25, marginLeft: 15, marginRight: 35 };
  for (const [unitOnly, command] of [['inch', 'DocumentStylePage(,,2)'], ['inch-by-margins', 'DocumentStyleMargin(,,,,2)']]) {
    const r = recipe(sample('s', { ...bottom, unitOnly }, { style })), lines = macro(r);
    assert.equal(r.settings.marginLeft, 15);
    const set = lines.map((line, i) => [line, i]).filter(([line]) => line === 'DocumentStyleMargin(20,25,15,35)').map(([, i]) => i);
    assert.equal(set.length, 2);
    assert.ok(Math.max(...set) < lines.indexOf(command));
    // The unit command carries no margin or distance, so the values of style stay.
    assert.equal(lines.filter(line => line === command).length, 1);
  }
});

test('CR-058: the readback must be the baseline distance in inch, unit 2, and all six units 2 in both phases', () => {
  const page = { layout: { orientation: 1 }, page: { position: 2 } }, kept = { position: 2, margin: 18, marginUnit: 1 };
  const twos = { decorationMarginUnit: 2, footnoteMarginUnit: 2 };
  const phases = (own, style = twos, after = style, others = { columns: { gapUnit: 2 }, typesetting: { separatorMarginUnit: 2 } }) => {
    const features = { page: { position: 2, ...own }, ...others };
    return { 'before-save': { style, features }, reopened: { style: after, features } };
  };
  const good = { margin: 0.71, marginUnit: 2 }, fields = (observed, keptPage = kept) => styleExtraDifferences(page, observed, false, 'inch', keptPage).map(d => [d.phase, d.field]);
  assert.deepEqual(fields(phases(good)), []);
  assert.deepEqual(fields(phases({ margin: 18, marginUnit: 1 })), [['requested', 'features.page.marginUnit'], ['requested', 'features.page.margin']]);
  assert.deepEqual(fields(phases({ margin: 0.72, marginUnit: 2 })), [['requested', 'features.page.margin']]);
  assert.deepEqual(fields(phases(good, { ...twos, footnoteMarginUnit: 1 })), [['requested', 'style.footnoteMarginUnit']]);
  assert.deepEqual(fields(phases(good, twos, { ...twos, decorationMarginUnit: 1 })), [['reopened', 'style.decorationMarginUnit']]);
  assert.deepEqual(fields(phases(good, twos, twos, { columns: { gapUnit: 1 }, typesetting: { separatorMarginUnit: 2 } })), [['requested', 'features.columns.gapUnit']]);
  // Without a baseline distance in mm there is nothing to compare with, so the sample cannot be verified.
  assert.deepEqual(fields(phases(good), undefined), []);
  assert.deepEqual(styleExtraDifferences(page, phases(good), false, 'inch').map(d => d.field), ['features.page.margin']);
  assert.deepEqual(fields(phases(good), { margin: 0.71, marginUnit: 2 }), [['requested', 'features.page.margin']]);
});

test('CR-058: the Recipe field takes the two ways, needs a page number without a distance, and reaches the run', async () => {
  const base = { schemaVersion: 1, name: 'r', text: 'x', defaults: { chars: 40, lines: 40, characterSpacing: 1, lineSpacing: 60, ...margins } };
  const one = extra => ({ ...base, samples: [{ id: 'a', settings: {}, features: { page: { position: 2 } }, ...extra }] });
  for (const way of UNIT_ONLY_VALUES) assert.equal(expandExperiment(one({ pageNumberUnitOnly: way })).samples.at(-1).pageNumberUnitOnly, way);
  assert.throws(() => expandExperiment(one({ pageNumberUnitOnly: 'mm' })), /pageNumberUnitOnly.*must be one of inch, inch-by-margins/);
  assert.throws(() => expandExperiment(one({ pageNumberUnitOnly: 'inch', features: {} })), /pageNumberUnitOnly.*requires features\.page/);
  for (const page of [{ position: 2, margin: 18 }, { position: 2, marginUnit: 1 }]) assert.throws(() => expandExperiment(one({ pageNumberUnitOnly: 'inch', features: { page } })), /cannot combine with features\.page\.margin/);
  assert.throws(() => expandExperiment(one({ pageNumberUnitOnly: 'inch', pageNumberLast: true })), /or pageNumberLast/);
  assert.throws(() => compileSample({ nonce: '00000000-0000-0000-0000-000000000000', output: 'C:/x/o.jtd', resultPath: 'C:/x/r', bodyPath: 'C:/x/b', donePath: 'C:/x/d', text: 'x', settings: {}, pageNumberUnitOnly: 'mm' }), /Invalid pageNumberUnitOnly/);

  // The run asserts all four margins, passes the baseline's page number readback, and records the request.
  const calls = [], root = await fs.mkdtemp(path.join(os.tmpdir(), 'cr058-'));
  const observed = { settings: base.defaults, features: { page: { position: 2, margin: 18, marginUnit: 1 } } };
  const adapter = { connect: async () => ({}), createSample: async options => {
    calls.push(options);
    if (options.input) throw new Error('stop after the arguments');
    await fs.writeFile(options.sample.documentPath, 'jtd');
    return { observed: { 'before-save': { ...observed, fullName: options.sample.documentPath }, reopened: { ...observed, fullName: options.sample.documentPath } }, body: 'x', source: 'end', resultBytes: Buffer.from('x', 'utf16le'), launch: {}, durationMs: 1,
      verification: { method: 'macro-getter', passed: true, reopened: true, bodyMatches: true, differences: [] } };
  } };
  await assert.rejects(runMacroExperiment(one({ pageNumberUnitOnly: 'inch-by-margins' }), { outputRoot: root, adapter }), error => {
    calls.runDir = error.runDir; return /stop after the arguments/.test(error.message); });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].pageNumberUnitOnly, undefined);
  assert.equal(calls[0].keptPage, undefined);
  assert.equal(calls[1].pageNumberUnitOnly, 'inch-by-margins');
  assert.deepEqual(calls[1].keptPage, observed.features.page);
  assert.deepEqual(Object.keys(calls[1].settings).sort(), Object.keys(margins).sort());
  const written = JSON.parse(await fs.readFile(path.join(calls.runDir, 'samples', 'a', 'sample.json'), 'utf8'));
  assert.equal(written.requested.pageNumberUnitOnly, 'inch-by-margins');
  await fs.rm(root, { recursive: true, force: true });
});
