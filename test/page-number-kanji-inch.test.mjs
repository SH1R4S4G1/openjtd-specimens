import test from 'node:test';
import assert from 'node:assert/strict';
import { compileCatalog } from '../src/sample-catalog.mjs';
import { compileSample, inchOfMm } from '../src/adapters/macro.mjs';

const text = 'ページ番号の保存を調べる見本です。\n二つ目の段落です。\n三つ目の段落です。';
const sample = (id, pageNumber, document = {}) => ({ id, title: id, purpose: id, feature: 'document-page', testIntent: 'comparison',
  expected: [{ property: 'pageNumber.position', value: pageNumber.position }], document: { kind: 'text', text, pageNumber, ...document } });
const vertical = (id, pageNumber, document = {}) => sample(id, pageNumber, { writingMode: 'vertical', ...document });
const compile = (...samples) => compileCatalog({ schemaVersion: 1, id: 'cr051', samples });
const features = s => compile(s).jobs[0].recipe.samples.at(-1).features;
const refuses = (s, message) => assert.throws(() => compile(s), error => { assert.equal(error.code, 'ERR_SAMPLE_SEMANTIC'); assert.match(error.message, message); return true; });
const macro = f => compileSample({ nonce: '00000000-0000-0000-0000-000000000000', output: 'C:/x/out.jtd', input: 'C:/x/base.jtd', resultPath: 'C:/x/result.txt',
  bodyPath: 'C:/x/body.txt', donePath: 'C:/x/done.txt', text: 'x', settings: { marginTop: 30 }, features: f }).split('\r\n');
const at = (lines, prefix) => lines.findIndex(line => line.startsWith(prefix));

test('CR-051: the kanji positions map to the codes 1-6, and verticalKanji is passed as 1 or 0', () => {
  const names = ['left-top', 'left-middle', 'left-bottom', 'right-top', 'right-middle', 'right-bottom'];
  for (const [i, position] of names.entries()) assert.deepEqual(features(vertical(position, { position, verticalKanji: true })), { layout: { orientation: 2 }, page: { position: i + 1, kanji: 1 } });
  assert.deepEqual(features(vertical('none', { position: 'none', verticalKanji: true })).page, { position: 0, kanji: 1 });
  assert.deepEqual(features(vertical('off', { position: 'bottom-center', verticalKanji: false })).page, { position: 2, kanji: 0 });
  assert.deepEqual(features(sample('h-off', { position: 'bottom-center', verticalKanji: false })).page, { position: 2, kanji: 0 });
  assert.deepEqual(features(vertical('all', { position: 'left-middle', verticalKanji: true, marginMm: 7, start: 12, decoration: '- ? -', distribution: true })).page,
    { position: 2, margin: 7, marginUnit: 1, distribution: 1, kanji: 1, start: 12, decoration: '- ? -' });
  assert.deepEqual(features(sample('dist-off', { position: 'bottom-left', distribution: false })).page, { position: 1, distribution: 0 });
  // Without the new fields nothing changes.
  assert.deepEqual(features(vertical('plain', { position: 'bottom-center' })).page, { position: 2 });
});

test('CR-051: combinations Ichitaro refuses, or that would mean another position, are refused before a run', () => {
  refuses(sample('cr051-x-horizontal', { position: 'left-middle', verticalKanji: true }),
    /^cr051-x-horizontal: document\.pageNumber\.verticalKanji: true needs writingMode vertical \(Ichitaro refuses 縦書き時漢数字 in horizontal writing\)$/);
  refuses(vertical('cr051-x-kanji-bc', { position: 'bottom-center', verticalKanji: true }), /^cr051-x-kanji-bc: document\.pageNumber\.position: bottom-center is a top or bottom position; with verticalKanji true give /);
  refuses(vertical('cr051-x-plain-lm', { position: 'left-middle' }), /^cr051-x-plain-lm: document\.pageNumber\.position: left-middle needs verticalKanji true /);
  refuses(vertical('off-side', { position: 'right-top', verticalKanji: false }), /document\.pageNumber\.position: right-top needs verticalKanji true/);
  refuses(sample('h-none', { position: 'none', verticalKanji: true }), /verticalKanji: true needs writingMode vertical/);
});

test('CR-051: a sample that states verticalKanji sets the writing mode before the page number; others keep the order', () => {
  const kanji = macro({ layout: { orientation: 2 }, page: { position: 2, kanji: 1 } });
  assert.ok(at(kanji, 'DocumentStyleLayout(,,,,,2)') < at(kanji, 'DocumentStylePage(2,,,,,1)'));
  const off = macro({ layout: { orientation: 2 }, page: { position: 2, kanji: 0 } });
  assert.ok(at(off, 'DocumentStyleLayout(,,,,,2)') < at(off, 'DocumentStylePage(2,,,,,0)'));
  const plain = macro({ layout: { orientation: 2 }, page: { position: 2 } });
  assert.ok(at(plain, 'DocumentStylePage(2)') < at(plain, 'DocumentStyleLayout(,,,,,2)'));
  // Only the page number moves: typesetting stays before the writing mode.
  const roman = macro({ layout: { orientation: 2 }, page: { position: 2, kanji: 1 }, typesetting: { kinsoku: 1 } });
  assert.ok(at(roman, 'DocumentStyleRoman(') < at(roman, 'DocumentStyleLayout(,,,,,2)'));
});

test('CR-051: a vertical paragraphs document and a variants axis take the same checks', () => {
  const paragraphs = { id: 'vp', title: 'vp', purpose: 'vp', feature: 'document-page', testIntent: 'comparison', expected: [{ property: 'pageNumber.position', value: 'right-middle' }],
    document: { kind: 'paragraphs', writingMode: 'vertical', text, paragraphFormats: [{ paragraph: 0, alignment: 'center' }], pageNumber: { position: 'right-middle', verticalKanji: true } } };
  assert.deepEqual(compile(paragraphs).jobs[0].recipe.samples.at(-1).features.page, { position: 5, kanji: 1 });
  const base = vertical('pn', { position: 'left-top', verticalKanji: true });
  const variants = values => ({ ...base, variants: { idPattern: 'pn-{p}', axes: [{ name: 'p', path: 'document.pageNumber.position', values }] } });
  assert.equal(compile(variants(['left-top', 'right-bottom'])).jobs.length, 2);
  refuses(variants(['left-top', 'top-center']), /^pn-top-center: document\.pageNumber\.position: top-center is a top or bottom position/);
});

test('CR-052: an inch distance in steps of 0.01 compiles with unit 2; anything else is refused naming the field', () => {
  for (const value of [1, 0.5, 0.25, 0.07, 0.33, 0, 1.96]) assert.deepEqual(features(sample(`i${String(value).replace(".", "p")}`, { position: 'bottom-center', marginInch: value })).page, { position: 2, margin: value, marginUnit: 2 });
  refuses(sample('cr052-x-0p005', { position: 'bottom-center', marginInch: 0.005 }),
    /^cr052-x-0p005: document\.pageNumber\.marginInch: 0\.005 inch would read back as 0 \(GetDocumentStylePage gives inch in steps of 0\.01\); give steps of 0\.01$/);
  // Measured in tmp/pn-probe: 0.125 inch read back as 0.12, 0.495 as 0.49.
  refuses(sample('a', { position: 'bottom-center', marginInch: 0.125 }), /0\.125 inch would read back as 0\.12 /);
  refuses(sample('b', { position: 'bottom-center', marginInch: 0.495 }), /0\.495 inch would read back as 0\.49 /);
  refuses(sample('both', { position: 'bottom-center', marginInch: 0.5, marginMm: 12 }), /document\.pageNumber: give marginMm or marginInch, not both/);
  assert.throws(() => compile(sample('big', { position: 'bottom-center', marginInch: 1.97 })), /marginInch/);
});

test('CR-052: an inch distance is refused where the other distances could not be compared in inch', () => {
  refuses(sample('cols', { position: 'bottom-center', marginInch: 0.5 }, { columnFormat: { twoColumn: { gapMm: 10, chars: 18 } } }), /marginInch: cannot combine with columnFormat/);
  refuses(sample('style', { position: 'bottom-center', marginInch: 0.5 }, { style: { layoutPriority: "counts", chars: 40, lines: 40, marginTop: 30.5, marginBottom: 30, marginLeft: 30, marginRight: 30 } }),
    /marginInch: document\.style\.marginTop 30\.5 mm cannot be compared in inch/);
  const paragraphs = { id: 'p', title: 'p', purpose: 'p', feature: 'document-page', testIntent: 'comparison', expected: [{ property: 'pageNumber.position', value: 'bottom-center' }],
    document: { kind: 'paragraphs', text, paragraphFormats: [{ paragraph: 0, alignment: 'center' }], pageNumber: { position: 'bottom-center', marginInch: 0.5 } } };
  refuses(paragraphs, /marginInch: only a text document \(kind text\) takes an inch distance/);
});

test('CR-052: the inch page number goes after the margins, last of the document style; mm keeps its place', () => {
  const inch = macro({ layout: { orientation: 1 }, page: { position: 2, margin: 0.07, marginUnit: 2 } });
  assert.ok(at(inch, '%phase="settings"') < at(inch, 'DocumentStylePage(2,0.07,2)'));
  assert.ok(at(inch, 'DocumentStyleMargin(30') < at(inch, 'DocumentStylePage(2,0.07,2)'));
  assert.equal(inch.filter(line => line.startsWith('DocumentStylePage(')).length, 1);
  const mm = macro({ layout: { orientation: 1 }, page: { position: 2, margin: 0, marginUnit: 1 } });
  assert.ok(at(mm, 'DocumentStylePage(2,0,1)') < at(mm, '%phase="settings"'));
});

test('CR-052: whole mm margins convert to the nearest 0.01 inch, never on a half step', () => {
  assert.equal(inchOfMm(30), 1.18);
  assert.equal(inchOfMm(20), 0.79);
  assert.equal(inchOfMm(0), 0);
  for (let mm = 0; mm <= 100; mm++) {
    const hundredths = mm * 100 / 25.4;
    assert.ok(Math.abs(hundredths - Math.floor(hundredths) - 0.5) > 0.003, `${mm} mm is near a half step`);
  }
});

test('CR-051/052: the extra document-style reads appear only where the request needs them', () => {
  const reads = lines => lines.filter(line => line.includes('"style.')).map(line => line.match(/"style\.(\w+)=/)[1]);
  assert.deepEqual(reads(macro({ layout: { orientation: 2 }, page: { position: 2, kanji: 1 } })), ['footnoteVerticalMark', 'footnoteVerticalMark']);
  assert.deepEqual(reads(macro({ layout: { orientation: 1 }, page: { position: 2, margin: 0.5, marginUnit: 2 } })), ['decorationMarginUnit', 'footnoteMarginUnit', 'decorationMarginUnit', 'footnoteMarginUnit']);
  assert.deepEqual(reads(macro({ layout: { orientation: 2 }, page: { position: 2, margin: 7, marginUnit: 1 } })), []);
});

test('CR-051/052: extra readings must exist, match across reopen, and units must read 2 in inch documents', async () => {
  const { styleExtraDifferences } = await import('../src/adapters/macro.mjs');
  const kanji = { layout: { orientation: 2 }, page: { position: 2, kanji: 1 } };
  const phases = (before, after, features = {}) => ({ 'before-save': { style: before, features }, reopened: { style: after, features } });
  assert.deepEqual(styleExtraDifferences(kanji, phases({ footnoteVerticalMark: 1 }, { footnoteVerticalMark: 1 })), []);
  assert.deepEqual(styleExtraDifferences(kanji, phases({ footnoteVerticalMark: 1 }, { footnoteVerticalMark: 0 })).map(d => d.phase), ['reopened']);
  assert.deepEqual(styleExtraDifferences(kanji, phases(undefined, undefined)).map(d => d.phase), ['before-save']);
  const inch = { layout: { orientation: 1 }, page: { position: 2, margin: 0.5, marginUnit: 2 } };
  const units = { columns: { gapUnit: 2 }, typesetting: { separatorMarginUnit: 2 } };
  assert.deepEqual(styleExtraDifferences(inch, phases({ decorationMarginUnit: 2, footnoteMarginUnit: 2 }, { decorationMarginUnit: 2, footnoteMarginUnit: 2 }, units)), []);
  const wrong = styleExtraDifferences(inch, phases({ decorationMarginUnit: 1, footnoteMarginUnit: 2 }, { decorationMarginUnit: 1, footnoteMarginUnit: 2 }, { columns: { gapUnit: 1 }, typesetting: { separatorMarginUnit: 2 } }));
  assert.deepEqual(wrong.map(d => d.field), ['style.decorationMarginUnit', 'features.columns.gapUnit']);
  assert.deepEqual(styleExtraDifferences({ layout: { orientation: 1 }, page: { position: 2, margin: 7, marginUnit: 1 } }, phases(undefined, undefined)), []);
});
