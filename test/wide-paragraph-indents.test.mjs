import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compileCatalog } from '../src/sample-catalog.mjs';
import { paragraphMacro, validateParagraphOperations, verifyParagraphReadback, PARAGRAPH_KEYS } from '../src/paragraphs.mjs';

const read = name => JSON.parse(readFileSync(new URL(`../examples/agent/${name}`, import.meta.url), 'utf8'));
const compile = document => compileCatalog({ schemaVersion: 1, id: 'cr049', samples: [{ id: 's', title: 's', purpose: 's', feature: 'paragraph-attribute', expected: [{ property: 'text', value: 's' }], document: { kind: 'paragraphs', text: 'あいう\nかきく\nさしす', ...document } }] }).jobs[0];
const format = (value, unit = 'columns') => ({ paragraphFormats: [{ paragraph: 1, indent: { unit, ...value } }] });
const operations = job => job.recipe.samples.at(-1).paragraphOperations;
const refuses = (document, message) => assert.throws(() => compile(document), error => { assert.equal(error.code, 'ERR_SAMPLE_SEMANTIC'); assert.match(error.message, message); return true; });
const style = chars => ({ layoutPriority: 'counts', chars, lines: 30, marginTop: 30, marginBottom: 30, marginLeft: 30, marginRight: 30 });

test('CR-049: the lab\'s four samples compile without a style and write the column indents as given', () => {
  const jobs = Object.fromEntries(compileCatalog(read('69-wide-paragraph-indents.json')).jobs.map(job => [job.sampleId, job]));
  const calls = id => { const { recipe } = jobs[id], sample = recipe.samples.at(-1); return paragraphMacro({ text: recipe.text, targets: recipe.paragraphTargets, operations: sample.paragraphOperations, q: JSON.stringify }).apply.filter(line => line.startsWith('ParagraphAttribute(')); };
  assert.deepEqual(calls('cr049-start'), ['ParagraphAttribute(,,28,0,0,0,101)', 'ParagraphAttribute(,,29,0,0,0,101)']);
  assert.deepEqual(calls('cr049-end'), ['ParagraphAttribute(,,0,31,0,0,101)', 'ParagraphAttribute(,,,,,,,,,,,,,,,,,,,{10},1,,{1})', 'ParagraphAttribute(,,0,30,0,0,101)', 'ParagraphAttribute(,,,,,,,,,,,,,,,,,,,{10},1,,{1})']);
  assert.deepEqual(calls('cr049-first'), ['ParagraphAttribute(,,0,0,28,0,101)', 'ParagraphAttribute(,,0,0,29,0,101)']);
  assert.deepEqual(calls('cr049-vertical'), ['ParagraphAttribute(,,29,0,0,0,101)']);
  for (const id of ['cr049-start', 'cr049-end', 'cr049-first', 'cr049-vertical']) assert.deepEqual(jobs[id].recipe.samples.at(-1).settings ?? {}, {});
  // A wide indent beside another paragraph's spacing in whole percent, horizontal and vertical.
  for (const id of ['cr049-spacing', 'cr049-spacing-vertical']) assert.deepEqual(calls(id), ['ParagraphAttribute(,,29,0,0,0,101)', 'ParagraphAttribute(,,,,,,,,,,50,100,100)']);
});

test('CR-049: wide indents must leave one full-width character on the line and on the first line', () => {
  for (const value of [{ start: 78 }, { end: 78 }, { firstLineStart: 78 }, { start: 40, end: 38 }, { start: 35, firstLineStart: 35, firstLineEnd: -8 }, { start: 35, end: 35 }]) assert.equal(operations(compile(format(value))).length, 1, JSON.stringify(value));
  refuses(format({ start: 79 }), /paragraphFormats\[0\]\.indent: start 79 \+ end 0 = 79 columns leave no room .* line of 40 characters \(80 half-width columns; at most 78\)/);
  refuses(format({ start: 40, end: 39 }), /start 40 \+ end 39 = 79 columns/);
  refuses(format({ firstLineStart: 79 }), /on the first line, start 0 \+ firstLineStart 79/);
  refuses(format({ start: 35, firstLineStart: 35, firstLineEnd: -9 }), /firstLineEnd shift 9 = 79 columns/);
  refuses({ ...format({ start: 35, end: 35 }), writingMode: 'vertical', style: style(20) }, /line of 20 characters \(40 half-width columns; at most 38\)/);
  // 20.5 characters hold 41 half-width columns.
  assert.equal(operations(compile({ ...format({ start: 39 }), style: style(20.5) })).length, 1);
  refuses({ ...format({ start: 40 }), style: style(20.5) }, /at most 39/);
  assert.throws(() => compile(format({ start: 101 })), { code: 'ERR_SAMPLE_SCHEMA' });
});

test('CR-049: style.chars is needed only when the document changes the characters per line', () => {
  const wide = format({ start: 29 });
  for (const document of [{}, { writingMode: 'vertical' }, { page: { paper: 'A4', orientation: 'landscape' } }, { page: { paper: 'A3', orientation: 'portrait' } }, { page: { paper: 'A5', orientation: 'landscape' } }, { page: { paper: 'B5', orientation: 'landscape' } }, { font: { name: 'ＭＳ 明朝', sizePt: 10.5 } }, { font: { sizePt: 9 } }, { font: { scaleXPercent: 50 } }, { style: style(40) }, { page: { paper: 'A5', orientation: 'portrait' }, style: style(25) }]) assert.equal(operations(compile({ ...wide, ...document })).length, 1, JSON.stringify(document));
  const { chars, lines, ...margins } = style(40);
  for (const document of [{ page: { paper: 'A5', orientation: 'portrait' } }, { page: { paper: 'B5', orientation: 'portrait' } }, { writingMode: 'vertical', page: { paper: 'B5', orientation: 'landscape' } }, { font: { sizePt: 12 } }, { font: { scaleXPercent: 150 } }, { writingMode: 'vertical', font: { scaleYPercent: 150 } }, { style: { ...margins, layoutPriority: 'spacing', characterSpacing: 1, lineSpacing: 60 } }]) {
    refuses({ ...wide, ...document }, /indent\.start: 29 columns \(over 10\) needs style\.chars here/);
    assert.equal(operations(compile({ ...format({ start: 10, end: 10 }), ...document })).length, 1, 'indents up to 10 need nothing');
  }
});

test('CR-049: wide indents do not combine with body columns, frames and pictures; indents up to 10 still do', () => {
  refuses({ ...format({ end: 11 }), columns: 2 }, /indent\.end: 11 columns \(over 10\) with columns/);
  assert.equal(operations(compile({ ...format({ end: 10 }), columns: 2 })).length, 1);
  const combined = read('19-combinations.json').samples.find(sample => sample.document.frames && sample.document.paragraphFormats).document;
  const { columns, ...frames } = combined;
  const withIndent = start => ({ ...frames, paragraphFormats: [{ paragraph: 1, indent: { unit: 'columns', start } }] });
  assert.ok(compile(withIndent(10)));
  refuses(withIndent(11), /indent\.start: 11 columns \(over 10\) with frames/);
  // Up to 10 columns nothing is checked against the line, as before.
  assert.equal(operations(compile({ ...format({ start: 10, end: 10, firstLineStart: 10 }), style: style(10) })).length, 1);
});

test('CR-049: values Ichitaro rounds are refused before the run, and mm in steps of 0.1 pass', () => {
  const spacing = value => ({ paragraphFormats: [{ paragraph: 1, spacing: value }] }), tabs = value => ({ paragraphFormats: [{ paragraph: 1, tabs: value }] });
  for (const key of ['start', 'end', 'firstLineStart']) refuses(format({ [key]: 2.9 }), new RegExp(`indent\\.${key}: 2\\.9 columns would read back as 3 .*whole number`));
  refuses(format({ firstLineEnd: -2.5 }), /firstLineEnd: -2\.5 columns would read back as -3/);
  refuses(format({ start: 0.29 }, 'mm'), /indent\.start: 0\.29 mm would read back as 0\.3 .*steps of 0\.1/);
  refuses(spacing({ unit: 'percent', after: 31.5 }), /spacing\.after: 31\.5 percent would read back as 32/);
  refuses(spacing({ unit: 'mm', before: 2.95 }), /spacing\.before: 2\.95 mm would read back as 3 /);
  refuses(tabs({ unit: 'mm', positions: [5, 10.4] }), /tabs\.positions\[1\]: 10\.4 mm would read back as 10 /);
  refuses(tabs({ unit: 'columns', positions: [2.9] }), /positions\[0\]: 2\.9 columns would read back as 3/);
  for (let tenth = 0; tenth <= 100; tenth++) {
    const v = tenth / 10;
    assert.deepEqual(operations(compile(format({ start: v, end: v, firstLineStart: v, firstLineEnd: v ? -v : 0 }, 'mm')))[0].value, { start: v, end: v, firstStart: v, firstEnd: v ? -v : 0 });
    assert.deepEqual(operations(compile(spacing({ unit: 'mm', before: v, after: v })))[0].value, { before: v, after: v });
  }
});

test('CR-049: the internal bounds are 100 columns and 10 mm, and a paragraph may wrap to as many lines as it has characters', () => {
  const body = '一二三四五六七八九十'.repeat(40), text = `はじめ\n${body}\nおわり`, targets = [{ id: 'long', index: 2, expected: body }];
  const indent = (value, unit = 101) => [{ target: 'long', attribute: 'indent', mode: 'set', value, unit }];
  assert.equal(validateParagraphOperations(indent({ start: 100, end: 100, firstStart: 100 }), targets).length, 1);
  for (const bad of [indent({ start: 101 }), indent({ start: 11 }, 1), [{ target: 'long', attribute: 'indentStart', mode: 'set', value: 11, unit: 101 }]]) assert.throws(() => validateParagraphOperations(bad, targets), /bounds/);
  const ops = indent({ start: 35, end: 35 }), lines = text.split('\n');
  const meta = perLine => {
    const out = {};
    for (const phase of ['initial', 'step-1', 'before-save', 'reopened']) for (const [i, line] of lines.entries()) {
      const base = `paragraph.${phase}.${i + 1}.`, set = i === 1 && phase !== 'initial', size = set ? perLine : 40;
      for (let k = 0; k < PARAGRAPH_KEYS.length; k++) out[`${base}field.${k}`] = set && k >= 2 && k <= 6 ? String([35, 35, 0, 0, 101][k - 2]) : '';
      for (const [k, c] of [...line].entries()) { out[`${base}char.${k}`] = c; out[`${base}charType.${k}`] = '21'; }
      const parts = line.match(new RegExp(`.{1,${size}}`, 'g'));
      out[`${base}textCount`] = String(parts.length);
      for (const [j, part] of parts.entries()) out[`${base}text.${j + 1}`] = part;
    }
    return out;
  };
  for (const perLine of [5, 1]) assert.equal(verifyParagraphReadback(meta(perLine), { text, targets, operations: ops }).proof.passed, true);
  assert.throws(() => verifyParagraphReadback({ ...meta(5), 'paragraph.reopened.2.textCount': '401' }, { text, targets, operations: ops }), /line count/);
});
