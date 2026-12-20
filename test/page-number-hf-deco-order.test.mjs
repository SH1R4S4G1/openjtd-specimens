import test from 'node:test';
import assert from 'node:assert/strict';
import { compileCatalog } from '../src/sample-catalog.mjs';
import { compileSample, styleExtraDifferences } from '../src/adapters/macro.mjs';
import { headerMacro, verifyHeader } from '../src/headers.mjs';
import { expandExperiment } from '../src/experiment.mjs';

const text = 'ページ番号の保存を調べる見本です。\n二つ目の段落です。\n三つ目の段落です。';
const sample = (id, pageNumber, document = {}) => ({ id, title: id, purpose: id, feature: 'document-page', testIntent: 'comparison',
  expected: [{ property: 'pageNumber.position', value: pageNumber?.position ?? 'none' }], document: { kind: 'text', text, ...(pageNumber ? { pageNumber } : {}), ...document } });
const paragraphs = (id, document) => document.pageNumber ? sample(id, document.pageNumber, { kind: 'paragraphs', ...document })
  : { ...sample(id, undefined, { kind: 'paragraphs', ...document }), feature: 'document-header', expected: [{ property: 'headerFooter[0].text', value: 'x' }] };
const compile = (...samples) => compileCatalog({ schemaVersion: 1, id: 'cr053', samples });
const recipe = s => compile(s).jobs[0].recipe.samples.at(-1);
const refuses = (s, message) => assert.throws(() => compile(s), error => { assert.match(error.message, message); return true; });
const macro = (r, extra = {}) => compileSample({ nonce: '00000000-0000-0000-0000-000000000000', output: 'C:/x/out.jtd', input: 'C:/x/base.jtd', resultPath: 'C:/x/result.txt',
  bodyPath: 'C:/x/body.txt', donePath: 'C:/x/done.txt', text: 'x', settings: { marginTop: 30, marginBottom: 30, marginLeft: 30, marginRight: 30 },
  features: r.features, captureFeatures: true, pageNumberLast: r.pageNumberLast, ...extra }).split('\r\n');

test('CR-054: full-width decorations up to 17 characters; 18 or more, controls and non-BMP characters are refused', () => {
  const fw = n => '第?' + 'あ'.repeat(n - 3) + '頁';
  for (const decoration of ['第?頁', '（?）', '- 第?頁 -', 'ﾍﾟｰｼﾞ?', '第　?　頁', '第？頁', fw(17), '- ?' + '-'.repeat(13) + ' ', '- ? -'])
    assert.equal(recipe(sample('ok', { position: 'bottom-center', decoration })).features.page.decoration, decoration);
  refuses(sample('fw18', { position: 'bottom-center', decoration: fw(18) }), /document\.pageNumber\.decoration: string length 18 is outside 1\.\.17/);
  refuses(sample('as18', { position: 'bottom-center', decoration: '- ?' + '-'.repeat(14) + ' ' }), /string length 18 is outside 1\.\.17/);
  for (const decoration of ['第\t?頁', '第?\n', 'a\u0301?', '\u200b?', '\ue000?', '?\u00a0?', '第?𠮷頁'])
    refuses(sample('bad', { position: 'bottom-center', decoration }), /document\.pageNumber\.decoration: does not match the required form/);
  // The full-width characters reach the macro as Char codes; an ASCII decoration keeps its literal.
  const line = macro(recipe(sample('m', { position: 'bottom-center', decoration: '第?頁' }))).find(l => l.startsWith('DocumentStylePage('));
  assert.equal(line, 'DocumentStylePage(2,,,Char(31532,5) & "?" & Char(38913,5))');
  assert.equal(macro(recipe(sample('a', { position: 'bottom-center', decoration: '- ? -' }))).find(l => l.startsWith('DocumentStylePage(')), 'DocumentStylePage(2,,,"- ? -")');
});

test('CR-057: setLast puts an mm page number last, so it differs from the inch sample only in the unit', () => {
  const inch = recipe(sample('i0', { position: 'bottom-center', marginInch: 0 })), mm = recipe(sample('mm0', { position: 'bottom-center', marginMm: 0, setLast: true }));
  assert.equal(inch.pageNumberLast, undefined);
  assert.equal(mm.pageNumberLast, true);
  const a = macro(inch), b = macro(mm);
  assert.equal(a.length, b.length);
  const differing = a.map((line, i) => [line, b[i]]).filter(([x, y]) => x !== y);
  assert.deepEqual(differing, [['%phase="page-number-inch"', '%phase="page-number-last"'], ['DocumentStylePage(2,0,2)', 'DocumentStylePage(2,0,1)']]);
  // The page number comes after the settings, as for inch, and not in the features step.
  assert.ok(b.indexOf('DocumentStylePage(2,0,1)') > b.indexOf('%phase="settings"'));
  assert.equal(b.filter(l => l.startsWith('DocumentStylePage(')).length, 1);
  // With marginInch, setLast changes nothing; without it the order and the Recipe are as before.
  assert.deepEqual(recipe(sample('i0', { position: 'bottom-center', marginInch: 0, setLast: true })), inch);
  const plain = recipe(sample('mm0', { position: 'bottom-center', marginMm: 0 }));
  assert.equal(plain.pageNumberLast, undefined);
  assert.ok(macro(plain).indexOf('DocumentStylePage(2,0,1)') < macro(plain).indexOf('%phase="settings"'));
  // With verticalKanji the page number is after the writing direction and the margins.
  const kanji = macro(recipe(sample('k', { position: 'left-middle', verticalKanji: true, setLast: true }, { writingMode: 'vertical' })));
  assert.ok(kanji.findIndex(l => l.startsWith('DocumentStylePage(')) > kanji.indexOf('%phase="settings"'));
  assert.ok(kanji.findIndex(l => l.startsWith('DocumentStyleLayout(')) < kanji.indexOf('%phase="settings"'));
});

test('CR-057: setLast takes true only, a text document and no columnFormat', () => {
  refuses(sample('f', { position: 'bottom-center', setLast: false }), /document\.pageNumber\.setLast: must equal true/);
  refuses(sample('c', { position: 'bottom-center', setLast: true }, { columnFormat: { gapMm: 5 } }), /setLast: cannot combine with columnFormat/);
  refuses(paragraphs('p', { pageNumber: { position: 'bottom-center', setLast: true }, headerFooter: { position: 'header', text: '頭の見本' } }), /setLast: only a text document/);
  // The Recipe field: true only, with a page number, in a plain document-style sample.
  const base = { schemaVersion: 1, name: 'r', text: 'x', defaults: { chars: 40, lines: 40, characterSpacing: 1, lineSpacing: 60, marginTop: 30, marginBottom: 30, marginLeft: 30, marginRight: 30 } };
  assert.equal(expandExperiment({ ...base, samples: [{ id: 'a', settings: {}, features: { page: { position: 2 } }, pageNumberLast: true }] }).samples.at(-1).pageNumberLast, true);
  assert.throws(() => expandExperiment({ ...base, samples: [{ id: 'a', settings: {}, features: { page: { position: 2 } }, pageNumberLast: false }] }), /pageNumberLast.*must be true/);
  assert.throws(() => expandExperiment({ ...base, samples: [{ id: 'a', settings: {}, pageNumberLast: true }] }), /requires features\.page/);
});

test('CR-057: an mm page number set last asserts all four margins and reads the six units as mm (1)', () => {
  const page = { layout: { orientation: 1 }, page: { position: 2, margin: 0, marginUnit: 1 } };
  const phases = (before, after, features = { columns: { gapUnit: 1 }, typesetting: { separatorMarginUnit: 1 } }) =>
    ({ 'before-save': { style: before, features }, reopened: { style: after, features } });
  const ones = { decorationMarginUnit: 1, footnoteMarginUnit: 1 };
  assert.deepEqual(styleExtraDifferences(page, phases(ones, ones), true), []);
  assert.deepEqual(styleExtraDifferences(page, phases({ ...ones, footnoteMarginUnit: 2 }, { ...ones, footnoteMarginUnit: 2 }), true).map(d => [d.phase, d.field]), [['requested', 'style.footnoteMarginUnit']]);
  assert.deepEqual(styleExtraDifferences(page, phases(ones, ones, { columns: { gapUnit: 2 }, typesetting: { separatorMarginUnit: 1 } }), true).map(d => d.field), ['features.columns.gapUnit']);
  // Without the switch nothing more is read.
  assert.deepEqual(styleExtraDifferences(page, phases(undefined, undefined)), []);
  // The extra units are read before save and after reopen only for the sample set last.
  const mm = recipe(sample('mm0', { position: 'bottom-center', marginMm: 0, setLast: true }));
  assert.equal(macro(mm).filter(l => l.includes('GetDocumentStylePageDecoration')).length, 2);
  assert.equal(macro(recipe(sample('mm0', { position: 'bottom-center', marginMm: 0 }))).filter(l => l.includes('GetDocumentStylePageDecoration')).length, 0);
});

const pair = [{ position: 'footer', text: '足の見本' }, { position: 'header', text: '頭の見本' }];
test('CR-053: a header and a footer together compile to the header trial with a second position', () => {
  for (const [pageNumber, pageBreaks, pages] of [[{ position: 'bottom-center' }, undefined, 1], [{ position: 'top-right', start: 7 }, undefined, 1], [{ position: 'none' }, true, 3], [undefined, undefined, 1]]) {
    const r = recipe(paragraphs('hf', { headerFooter: pair, ...(pageNumber ? { pageNumber } : {}), ...(pageBreaks ? { pageBreaks } : {}) }));
    assert.deepEqual([r.headerSteps, r.headerPosition, r.headerSecond, r.headerPages], [['頭の見本'], 1, { position: 2, text: '足の見本' }, pages]);
  }
  // One header or footer is as before.
  const one = recipe(paragraphs('one', { headerFooter: { position: 'footer', text: '足の見本' }, pageNumber: { position: 'bottom-center' } }));
  assert.deepEqual([one.headerSteps, one.headerPosition, one.headerSecond], [['足の見本'], 2, undefined]);
  // style is allowed.
  assert.equal(recipe(paragraphs('st', { headerFooter: pair, style: { chars: 40, lines: 40, marginTop: 25, marginBottom: 30, marginLeft: 30, marginRight: 30, layoutPriority: 'counts' } })).settings.marginTop, 25);
});

test('CR-053: the array takes one header and one footer, and combines only with pageNumber, pageBreaks and style', () => {
  refuses(paragraphs('two', { headerFooter: [{ position: 'header', text: 'a' }, { position: 'header', text: 'b' }] }), /headerFooter: an array takes one header and one footer/);
  refuses(paragraphs('one', { headerFooter: [{ position: 'header', text: 'a' }] }), /document\.headerFooter: array length 1 is outside 2\.\.2/);
  refuses(paragraphs('side', { headerFooter: [{ position: 'left-margin', text: 'a' }, { position: 'footer', text: 'b' }] }), /headerFooter\[0\]\.position/);
  refuses(paragraphs('center', { headerFooter: [{ position: 'header', text: 'a', center: 'c' }, { position: 'footer', text: 'b' }] }), /headerFooter\[0\]: unknown field center/);
  refuses(paragraphs('space', { headerFooter: [{ position: 'header', text: 'a　b' }, { position: 'footer', text: 'b' }] }), /headerFooter\[0\]\.text: does not match/);
  refuses(paragraphs('cols', { headerFooter: pair, columns: 2 }), /combines only with pageNumber, pageBreaks and style \(got columns\)/);
  refuses(paragraphs('font', { headerFooter: pair, font: { sizePt: 12 } }), /combines only with pageNumber, pageBreaks and style \(got font\)/);
  refuses(paragraphs('notes', { headerFooter: pair, notes: [{ id: 'n', paragraph: 0, offset: 1, text: '注' }] }), /combines only with/);
  refuses(paragraphs('four', { headerFooter: pair, text: 'a\nb\nc\nd' }), /exactly 3 paragraphs/);
  // A wrong single object keeps its own message.
  refuses(paragraphs('obj', { headerFooter: { position: 'header', text: 'a', bogus: 1 } }), /document\.headerFooter: unknown field bogus/);
});

test('CR-053: the macro sets the header, then the footer, and reads the footer back from then on', () => {
  const steps = ['頭の見本'], second = { position: 2, text: '足の見本' };
  const { apply, snapshot } = headerMacro({ text: '本文甲\n本文乙\n本文丙', steps, second, q: JSON.stringify });
  const sets = apply.filter(l => l.startsWith('HeaderFooterEach('));
  assert.deepEqual(sets, ['HeaderFooterEach(1,0,20,1,"","","")', 'HeaderFooterEach(1,1,20,1,"頭の見本","","")', 'HeaderFooterEach(2,1,20,1,"足の見本","","")']);
  assert.equal(apply.filter(l => l.includes('header.second.second.text.')).length, 1);
  assert.equal(apply.filter(l => l.includes('header.step-0.second.')).length, 0);
  assert.equal(snapshot('before-save').filter(l => l === 'JumpHeaderFooter(2,1)').length, 1);
  // Three pages: the footer is read on each page, the body only once.
  const three = headerMacro({ text: '本文甲\n本文乙\n本文丙', steps, second, pages: 3, q: JSON.stringify }).snapshot('reopened');
  for (const page of [1, 2, 3]) assert.ok(three.includes(`JumpHeaderFooter(2,${page})`));
  assert.equal(three.filter(l => l.includes('header.reopened.second.pages.1.bodyArea')).length, 0);
  // Without a second position the macro is as before.
  assert.deepEqual(headerMacro({ text: '本文甲\n本文乙\n本文丙', steps, q: JSON.stringify }).apply, apply.slice(0, apply.indexOf('HeaderFooterEach(2,1,20,1,"足の見本","","")') - 2));
});

function pairFixture(pages = 1) {
  const text = '本文甲\n本文乙\n本文丙', steps = ['頭の見本'], second = { position: 2, text: '足の見本' }, meta = {};
  const GLOBAL = ['振り分け', '奇数偶数で別', '和文ﾌｫﾝﾄ名', '和文ｽﾀｲﾙ名', '欧文ﾌｫﾝﾄ名', '欧文ｽﾀｲﾙ名', '数字ﾌｫﾝﾄ', '文字ｻｲｽﾞ設定', '文字ｻｲｽﾞ', '文字ｻｲｽﾞ単位', '拡大率設定', '縦拡大率', '横拡大率'];
  for (const [stage, value, footer] of [['initial', '', ''], ['step-0', '頭の見本', ''], ['second', '頭の見本', '足の見本'], ['before-save', '頭の見本', '足の見本'], ['reopened', '頭の見本', '足の見本']]) {
    const b = 'header.' + stage + '.';
    for (let p = 1; p <= 4; p++) {
      const string = p === 1 ? value : p === 2 ? footer : '', on = string ? '1' : '0', margin = p === 1 || (p === 2 && footer) ? '20' : p === 4 ? '0' : '30';
      for (const [k, v] of Object.entries({ '付ける': on, 'ﾏｰｼﾞﾝ': margin, 'ﾏｰｼﾞﾝ設定単位': '1', '文字列1': string, '文字列2': '', '文字列3': '' })) meta[b + p + '.' + k] = v;
    }
    for (const key of GLOBAL) meta[b + 'global.' + key] = ['振り分け', '奇数偶数で別'].includes(key) ? '0' : '1';
    if (value) Object.assign(meta, { [b + 'area']: '4', [b + 'page']: '1', [b + 'x']: '30', [b + 'y']: '20', [b + 'lines']: '1', [b + 'text.1']: value });
    if (footer) Object.assign(meta, { [b + 'second.area']: '5', [b + 'second.page']: '1', [b + 'second.x']: '30', [b + 'second.y']: '277', [b + 'second.lines']: '1', [b + 'second.text.1']: footer });
    meta[b + 'bodyArea'] = '1'; meta[b + 'bodyLines'] = '3'; text.split('\n').forEach((v, i) => meta[b + 'body.' + (i + 1)] = v);
    if (pages === 3) {
      text.split('\n').forEach((paragraph, i) => {
        const page = i + 1, pb = b + 'pages.' + page + '.';
        if (value) Object.assign(meta, { [pb + 'area']: '4', [pb + 'number']: String(page), [pb + 'lines']: '1', [pb + 'text.1']: value });
        meta[pb + 'bodyArea'] = '1';
        [...paragraph].forEach((c, k) => Object.assign(meta, { [pb + 'char.' + k]: c, [pb + 'charPage.' + k]: String(page) }));
        if (footer) Object.assign(meta, { [b + 'second.pages.' + page + '.area']: '5', [b + 'second.pages.' + page + '.number']: String(page), [b + 'second.pages.' + page + '.lines']: '1', [b + 'second.pages.' + page + '.text.1']: footer });
      });
      meta[b + 'pages.last'] = '3';
    }
  }
  return { meta, text, steps, second, pages };
}

test('CR-053: both positions are verified, and the side margins and the arrangement are guarded', () => {
  for (const pages of [1, 3]) {
    const { meta, text, steps, second } = pairFixture(pages);
    const result = verifyHeader(meta, { text, steps, second, pages });
    assert.deepEqual(result.differences, []);
    assert.deepEqual(result.proof.second, second);
    assert.match(result.proof.scope, /positions 1 and 2/);
    for (const [key, value] of [['header.reopened.2.文字列1', '違う'], ['header.before-save.2.ﾏｰｼﾞﾝ', '30'], ['header.reopened.3.付ける', '1'], ['header.second.global.振り分け', '1'],
      ['header.reopened.second.area', '4'], ['header.before-save.second.text.1', '頭の見本'], ['header.step-0.2.付ける', '1'], ...(pages === 3 ? [['header.reopened.second.pages.2.number', '1']] : [])]) {
      const changed = { ...meta, [key]: value };
      assert.equal(verifyHeader(changed, { text, steps, second, pages }).proof.passed, false, key);
    }
    const missing = { ...meta }; delete missing['header.reopened.second.text.1'];
    assert.throws(() => verifyHeader(missing, { text, steps, second, pages }), /Missing/);
  }
  // A proof without a second position keeps its old form.
  assert.throws(() => verifyHeader(pairFixture().meta, { text: '本文甲\n本文乙\n本文丙', steps: ['頭の見本'], second: { position: 1, text: 'x' } }), /other position/);
});

test('CR-053: the Recipe field takes the other position, and the pair is the only element of its trial', () => {
  const base = { schemaVersion: 1, name: 'r', text: '本文甲\n本文乙\n本文丙', defaults: { chars: 40, lines: 40, characterSpacing: 1, lineSpacing: 60, marginTop: 30, marginBottom: 30, marginLeft: 30, marginRight: 30 } };
  const plan = expandExperiment({ ...base, samples: [{ id: 'a', settings: {}, headerSteps: ['頭の見本'], headerSecond: { position: 2, text: '足の見本' } }] });
  assert.deepEqual(plan.samples.at(-1).headerSecond, { position: 2, text: '足の見本' });
  assert.equal(plan.samples[0].headerSecond, undefined);
  assert.throws(() => expandExperiment({ ...base, samples: [{ id: 'a', settings: {}, headerSteps: ['頭'], headerSecond: { position: 1, text: '足' } }] }), /other position/);
  assert.throws(() => expandExperiment({ ...base, samples: [{ id: 'a', settings: {}, headerSecond: { position: 2, text: '足' } }] }), /requires headerSteps/);
  assert.throws(() => expandExperiment({ ...base, samples: [{ id: 'a', settings: {}, headerSteps: ['頭'], headerSecond: { position: 2, text: '足' }, documentColumns: [2] }] }), /cannot combine/);
});
