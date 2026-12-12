// CR-021: named page styles (ページスタイル) and where they switch. Public help:
// AddPageStyleMode t26m93z9, PageStylePaper t26m2zoy, PageStyleMargin t26m0tda,
// PageStyleLayout t26m6uno, AddPageStyle t26m5kyt, PageStyle t26m4zmt,
// CancelPageStyle t26m57qd, GetPageStyleList t26m8nqs, GetPageStylePaper t26m7ctu,
// GetPageStyleMargin t26m0626, GetPageStyleLayout t26m67ck.
//
// Seen on the real machine (2026-11-21, Ichitaro 2026, tmp/cr021-probe):
// - A style is registered with AddPageStyleMode(name), the PageStyle* setters and AddPageStyle().
// - PageStyle(name) on a range of paragraphs (RangeMode(3) from a paragraph to the end) applies
//   it from that paragraph on: the paragraph starts a new page, and GetString shows an empty
//   switch line before it (and one at the document end). NextParagraph does not count switch lines.
// - A range that starts in the middle of a paragraph applies the style from that paragraph's start.
// - CancelPageStyle on a range brings the document style back from that paragraph, again on a new page.
// - Without a name, GetPageStylePaper / Margin / Layout read the style at the cursor (the document
//   style where no page style applies); GetPageStylePaper returns an array keyed 用紙名.
export const PAGE_STYLE_FIELDS = ['pageStyles'];
export const PAGE_STYLE_LIMITS = Object.freeze({ definitions: 3, switches: 4, name: 16, margin: [5, 80], chars: [10, 80], lines: [10, 60] });
export const PAGE_STYLE_PAPERS = Object.freeze(['A3', 'A4', 'A5', 'B4', 'B5']);
const MARGIN = ['上ﾏｰｼﾞﾝ', '下ﾏｰｼﾞﾝ', '左ﾏｰｼﾞﾝ', '右ﾏｰｼﾞﾝ'], LAYOUT = ['字数', '行数', '文字組'];
const check = (ok, message) => { if (!ok) throw new Error('Page style recipe: ' + message); };
const plain = (value, keys, what) => { check(value && Object.getPrototypeOf(value) === Object.prototype && Object.keys(value).every(k => keys.includes(k)), `unknown ${what} field`); return value; };
const NAME = /^[^\s\p{C}\p{M}\uD800-\uDFFF"]{1,16}$/u;

export function pageStyleParagraphs(text) {
  const paragraphs = typeof text === 'string' ? text.replace(/\r\n|\r/g, '\n').split('\n') : [];
  check(paragraphs.length >= 2 && paragraphs.length <= 8 && paragraphs.every(p => /^[^\s\p{C}\p{M}\uD800-\uDFFF]{1,24}$/u.test(p)), 'body must be 2..8 paragraphs of 1..24 non-whitespace BMP characters');
  return paragraphs;
}
// The paper name Ichitaro uses, as for the document paper (src/sample-catalog.mjs).
export const paperName = (paper, orientation) => `${paper} 単票・${orientation === 2 ? '横' : '縦'}方向`;

// trial: {definitions:[{name, paper, orientation (1 portrait, 2 landscape), margin:[top,bottom,left,right] mm, chars?, lines?}],
// switches:[{paragraph (1-based index into the paragraphs, at least 1), style: a defined name or null (the document style)}]}.
export function validatePageStyles(trial, text) {
  const paragraphs = pageStyleParagraphs(text);
  plain(trial, ['definitions', 'switches'], 'page style trial');
  check(Array.isArray(trial.definitions) && trial.definitions.length >= 1 && trial.definitions.length <= PAGE_STYLE_LIMITS.definitions, `1..${PAGE_STYLE_LIMITS.definitions} page styles required`);
  const names = new Set();
  const definitions = trial.definitions.map(d => {
    plain(d, ['name', 'paper', 'orientation', 'margin', 'chars', 'lines'], 'page style');
    check(typeof d.name === 'string' && NAME.test(d.name) && !names.has(d.name), 'unique page style name of 1..16 characters without spaces or quotes'); names.add(d.name);
    check(PAGE_STYLE_PAPERS.includes(d.paper) && [1, 2].includes(d.orientation), `paper ${PAGE_STYLE_PAPERS.join('|')} and orientation 1|2`);
    const [min, max] = PAGE_STYLE_LIMITS.margin;
    check(Array.isArray(d.margin) && d.margin.length === 4 && d.margin.every(m => Number.isFinite(m) && m >= min && m <= max), `margin must be [top,bottom,left,right] of ${min}..${max} mm`);
    check((d.chars === undefined) === (d.lines === undefined), 'give chars and lines together, or neither');
    if (d.chars !== undefined) check(Number.isInteger(d.chars) && d.chars >= PAGE_STYLE_LIMITS.chars[0] && d.chars <= PAGE_STYLE_LIMITS.chars[1] && Number.isInteger(d.lines) && d.lines >= PAGE_STYLE_LIMITS.lines[0] && d.lines <= PAGE_STYLE_LIMITS.lines[1], `chars ${PAGE_STYLE_LIMITS.chars.join('..')} and lines ${PAGE_STYLE_LIMITS.lines.join('..')}`);
    return { name: d.name, paper: d.paper, orientation: d.orientation, margin: [...d.margin], ...(d.chars === undefined ? {} : { chars: d.chars, lines: d.lines }) };
  });
  check(Array.isArray(trial.switches) && trial.switches.length >= 1 && trial.switches.length <= PAGE_STYLE_LIMITS.switches, `1..${PAGE_STYLE_LIMITS.switches} switches required`);
  let last = 0, current = null;
  const switches = trial.switches.map(s => {
    plain(s, ['paragraph', 'style'], 'page style switch');
    check(Number.isInteger(s.paragraph) && s.paragraph > last && s.paragraph < paragraphs.length, `switch paragraphs must increase within 1..${paragraphs.length - 1}`); last = s.paragraph;
    check(s.style === null || names.has(s.style), `switch style must be a defined page style or null (got ${JSON.stringify(s.style)})`);
    check(s.style !== current, 'a switch must change the page style');
    current = s.style;
    return { paragraph: s.paragraph, style: s.style };
  });
  return { definitions, switches };
}

// The page style of each paragraph (null: the document style) and the page it starts on.
export function expectedPages(trial, count) {
  const out = []; let style = null, page = 1;
  for (let p = 0; p < count; p++) { const s = trial.switches.find(item => item.paragraph === p); if (s) { style = s.style; page++; } out.push({ style, page }); }
  return out;
}

export function pageStylesMacro({ text, trial, q }) {
  trial = validatePageStyles(trial, text);
  const paragraphs = pageStyleParagraphs(text), emit = (key, value) => `%result.LinePrint(${q(key + '=')} & ${value})`;
  const at = p => ['CancelMode()', 'CancelAllRange()', 'JumpStart()', ...(p ? [`NextParagraph(${p})`] : [])];
  const apply = ['%phase="page-style-define"'];
  for (const d of trial.definitions) apply.push(`AddPageStyleMode(${q(d.name)})`, `PageStylePaper(${q(paperName(d.paper, d.orientation))})`, `PageStyleMargin(${d.margin.join(',')},1)`,
    ...(d.chars === undefined ? [] : [`PageStyleLayout(${d.chars},${d.lines},,,,1,1)`]), 'AddPageStyle()');
  // Each switch applies from its paragraph to the document end; a later switch overrides from its own paragraph.
  for (const s of trial.switches) apply.push('%phase="page-style-switch"', ...at(s.paragraph), 'RangeMode(3)', 'RangeStart()', 'JumpEnd()', 'RangeEnd(1,1)', s.style === null ? 'CancelPageStyle()' : `PageStyle(${q(s.style)})`, 'CancelAllRange()');
  apply.push('CancelMode()', 'CancelAllRange()', 'JumpStart()');
  function snapshot(stage) {
    const base = `pageStyle.${stage}.`, out = [`%phase=${q('page-style-read-' + stage)}`, '%pl=GetPageStyleList(1)', '%pn=0', 'foreach %pv in %pl', '%pn=%pn+1', `%result.LinePrint(${q(base + 'list.')} & %pn & "=" & %pv)`, 'next', emit(base + 'listCount', '%pn')];
    for (const [p] of paragraphs.entries()) out.push(...at(p), emit(`${base}${p}.page`, 'GetPage()'), emit(`${base}${p}.char`, 'GetCharacter()'), `%pp=GetPageStylePaper()`, emit(`${base}${p}.paper`, `%pp(${q('用紙名')})`),
      '%pm=GetPageStyleMargin()', ...MARGIN.map((k, n) => emit(`${base}${p}.margin.${n}`, `%pm(${q(k)})`)), '%pt=GetPageStyleLayout()', ...LAYOUT.map((k, n) => emit(`${base}${p}.layout.${n}`, `%pt(${q(k)})`)));
    out.push('CancelMode()', 'CancelAllRange()', 'JumpStart()');
    return out;
  }
  return { apply, snapshot };
}

// documentStyle: what a paragraph without a page style must read: {paper (Ichitaro name), margin:[t,b,l,r], chars, lines}.
export function verifyPageStyles(meta, { text, trial, documentStyle }) {
  trial = validatePageStyles(trial, text);
  const paragraphs = pageStyleParagraphs(text), expected = expectedPages(trial, paragraphs.length), differences = [], snapshots = {};
  const read = key => { if (typeof meta[key] !== 'string') throw new Error('Missing page style readback: ' + key); return meta[key]; };
  const num = key => { const v = read(key); if (!/^-?\d+(?:\.\d+)?$/.test(v)) throw new Error('Invalid page style number: ' + key); return Number(v); };
  for (const stage of ['before-save', 'reopened']) {
    const base = `pageStyle.${stage}.`, fail = (field, want, actual) => differences.push({ phase: stage, field, expected: want, actual });
    const list = Array.from({ length: num(base + 'listCount') }, (_, n) => read(`${base}list.${n + 1}`));
    for (const d of trial.definitions) if (!list.includes(d.name)) fail('pageStyles.list', d.name, list);
    const pages = paragraphs.map((line, p) => {
      const state = { page: num(`${base}${p}.page`), char: read(`${base}${p}.char`), paper: read(`${base}${p}.paper`), margin: [0, 1, 2, 3].map(n => num(`${base}${p}.margin.${n}`)), chars: num(`${base}${p}.layout.0`), lines: num(`${base}${p}.layout.1`), orientation: num(`${base}${p}.layout.2`) };
      const want = expected[p], style = want.style === null ? null : trial.definitions.find(d => d.name === want.style);
      const paper = style ? paperName(style.paper, style.orientation) : documentStyle.paper, margin = style ? style.margin : documentStyle.margin;
      if (state.char !== line[0]) fail(`paragraph.${p}.first`, line[0], state.char);
      if (state.page !== want.page) fail(`paragraph.${p}.page`, want.page, state.page);
      if (state.paper !== paper) fail(`paragraph.${p}.paper`, paper, state.paper);
      if (JSON.stringify(state.margin) !== JSON.stringify(margin)) fail(`paragraph.${p}.margin`, margin, state.margin);
      if (style?.chars !== undefined) { if (state.chars !== style.chars) fail(`paragraph.${p}.chars`, style.chars, state.chars); if (state.lines !== style.lines) fail(`paragraph.${p}.lines`, style.lines, state.lines); }
      else if (!style) { if (state.chars !== documentStyle.chars) fail(`paragraph.${p}.chars`, documentStyle.chars, state.chars); if (state.lines !== documentStyle.lines) fail(`paragraph.${p}.lines`, documentStyle.lines, state.lines); }
      return { ...state, style: want.style };
    });
    snapshots[stage] = { list, paragraphs: pages };
  }
  if (JSON.stringify(snapshots['before-save']) !== JSON.stringify(snapshots.reopened)) differences.push({ phase: 'reopened', field: 'pageStyles', expected: snapshots['before-save'], actual: snapshots.reopened });
  return { snapshots, differences, proof: { version: 1, trial, passed: !differences.length, reopened: !differences.some(d => d.phase === 'reopened'),
    scope: 'Every defined page style is listed (GetPageStyleList); for every paragraph, the page it starts on and the paper, margins, characters and lines of the page style at its first character (GetPageStylePaper/Margin/Layout without a name), before save and after reopen. A paragraph without a page style reads the document style.',
    limitations: ['Each switch applies from the start of its paragraph to the document end (PageStyle or CancelPageStyle on a paragraph range) and starts a new page; a switch inside a paragraph is not offered (Ichitaro applies it from the paragraph start).',
      'GetString shows an empty switch line before each switched paragraph and one at the end; the body is compared without these empty lines.',
      'Page style columns, fonts, page decoration, bound printing and western fonts are not set.'] } };
}
