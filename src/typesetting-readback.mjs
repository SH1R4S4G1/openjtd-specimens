// CR-041: the typesetting and font settings of an existing document, read without saving it
// (PDF Catalog documents[].typesettingReadback). Help: GetDocumentStyleRoman t26m4qlq,
// GetDocumentStyleFont t26m1ppw, GetDocumentStyleMargin t26m7iy6, GetPageStyleList t26m8nqs,
// GetPageStyleRoman t26m4xpq, GetPageStyleFont t26m5gtw, GetPageStyleMargin t26m0626,
// GetFrameStyleRoman t26m2lda, GetFrameStyleFont t26m7m9g, Jump t26m601c, GetDocumentStylePage t26m6ntx.
// CR-043 (0.52.0): the document style's page number settings too. No getter or setter has a number format
// (Roman numerals); GetDocumentStylePage has only the kanji switch for vertical writing (every key read).
// Ichitaro has three places for 和欧文間スペース and the other typesetting settings: the
// document style, each page style and each frame. No getter names the page style in effect
// at the cursor (PageStyle? opens the dialog), but the page style getters without a name read
// the one at the cursor, so each page is read at its first line.
import { FEATURE_GROUPS } from './features.mjs';
import { LAYOUT_LIMITS } from './layout-readback.mjs';

export const TYPESETTING_LIMITS = Object.freeze({ pages: 200, frameIds: LAYOUT_LIMITS.frameIds });

// Every key of one getter's array, in a try of its own: a refused getter is recorded as that group's error.
// key is a macro string expression, so a page style's number or a page can be part of it.
const each = (key, getter, n) => ['try', `%tg${n}=${getter}`, `if IsArray(%tg${n}) then`, `foreach %tv${n} in %tg${n}`, `%result.LinePrint(${key} & "." & ForeachIndex() & "=" & %tv${n})`, 'next', 'end if',
  'exception', 'case else', 'set %err=MacroEngine.LastError', `%result.LinePrint(${key} & ".error=" & %err.Message)`, 'end try'];
const styleGroups = (key, name, n) => [...each(`${key} & ".roman"`, `GetPageStyleRoman(${name})`, n), ...each(`${key} & ".font"`, `GetPageStyleFont(${name})`, n), ...each(`${key} & ".margin"`, `GetPageStyleMargin(${name})`, n)];

/** The macro lines, in a try of their own; run on the opened document before anything moves the cursor or changes the screen. */
export function typesettingReadbackMacro({ q, pages = TYPESETTING_LIMITS.pages, frameIds = TYPESETTING_LIMITS.frameIds }) {
  return ['try', '%phase="typesetting"',
    ...each('"ts.document.roman"', 'GetDocumentStyleRoman()', 1), ...each('"ts.document.font"', 'GetDocumentStyleFont()', 1), ...each('"ts.document.margin"', 'GetDocumentStyleMargin()', 1), ...each('"ts.document.page"', 'GetDocumentStylePage()', 1),
    // The page styles of the document (1), by their number in the list, and each one's settings by name.
    'try', '%tlist=GetPageStyleList(1)', 'if IsArray(%tlist) then', 'foreach %tname in %tlist', '%ti=ForeachIndex()', '%result.LinePrint("ts.pageStyle." & %ti & ".name=" & %tname)',
    ...styleGroups('"ts.pageStyle." & %ti', '%tname', 2), 'next', 'end if',
    'exception', 'case else', 'set %err=MacroEngine.LastError', '%result.LinePrint("ts.pageStyles.error=" & %err.Message)', 'end try',
    // Each page at its first line: the page style getters without a name read the style at the cursor (the
    // document style where no page style is set). As for the layout walk, draft editing is switched to image
    // editing for the jumps, and the screen the document opened in is put back afterwards.
    'CancelMode()', 'CancelAllRange()', 'JumpEnd()', '%tpages=GetPage()', '%result.LinePrint("ts.pages=" & %tpages)',
    '%tscreen=GetEditingScreenType()', '%result.LinePrint("ts.screen=" & %tscreen)', 'if %tscreen <> 1 then', 'EditingScreenType(1)', 'end if',
    '%tlast=%tpages', `if %tlast > ${pages} then`, `%tlast=${pages}`, 'end if',
    'for %tp = 1 to %tlast', 'try', 'CancelAllRange()', 'Jump(%tp,1,1)', '%result.LinePrint("ts.page." & %tp & ".at=" & GetPage() & "|" & GetRow() & "|" & GetCursorArea())',
    ...styleGroups('"ts.page." & %tp', '', 3),
    'exception', 'case else', 'set %err=MacroEngine.LastError', '%result.LinePrint("ts.page." & %tp & ".error=" & %err.Message)', 'end try', 'next',
    // The frames found by SelectFrameID (a missing id selects nothing, as in the layout walk).
    `for %tf = 1 to ${frameIds}`, 'try', 'CancelMode()', 'CancelAllRange()', 'JumpStart()', 'SelectFrameID(%tf)', '%tfp=GetFramePosition()', 'if IsArray(%tfp) then',
    `%result.LinePrint("ts.frame." & %tf & ".at=" & GetFrameID() & "|" & %tfp(${q('ページ番号')}) & "|" & GetFrameName())`,
    ...each('"ts.frame." & %tf & ".roman"', 'GetFrameStyleRoman()', 4), ...each('"ts.frame." & %tf & ".font"', 'GetFrameStyleFont()', 4), 'CancelSelectFrame()', 'end if',
    'exception', 'case else', 'set %err=MacroEngine.LastError', '%result.LinePrint("ts.frame." & %tf & ".error=" & %err.Message)', 'end try', 'next',
    'CancelMode()', 'CancelAllRange()', 'JumpStart()', 'if %tscreen <> 1 then', 'EditingScreenType(%tscreen)', 'end if',
    'exception', 'case else', 'set %err=MacroEngine.LastError', '%result.LinePrint("ts.error=" & %err.Message)', 'end try'];
}

// The getters' keys are partly half-width katakana (和欧文間ｽﾍﾟｰｽ); fields gives them the names of the Sample
// Catalog's typesetting and font (features.mjs), matched after NFKC, so the three places compare by one name.
const FIELD_NAMES = Object.freeze({
  roman: Object.fromEntries(Object.entries(FEATURE_GROUPS.typesetting.fields).map(([name, def]) => [def.jp.normalize('NFKC'), name])),
  font: { ...Object.fromEntries(Object.entries(FEATURE_GROUPS.font.fields).map(([name, def]) => [def.jp.normalize('NFKC'), name])), '数字フォント名': 'digitFont' },
  margin: { '上マージン': 'top', '下マージン': 'bottom', '左マージン': 'left', '右マージン': 'right', 'マージン単位': 'unit' },
  page: Object.fromEntries(Object.entries(FEATURE_GROUPS.page.fields).map(([name, def]) => [def.jp.normalize('NFKC'), name])),
});
const value = text => /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : text;
export function typesettingFields(kind, raw) {
  return Object.fromEntries(Object.entries(raw).map(([key, text]) => [FIELD_NAMES[kind][key.normalize('NFKC')], text]).filter(([name]) => name).map(([name, text]) => [name, value(text)]));
}
const same = (a, b) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());
const group = (meta, prefix) => Object.fromEntries(Object.entries(meta).filter(([key]) => key.startsWith(prefix) && !key.slice(prefix.length).includes('.')).map(([key, value]) => [key.slice(prefix.length), value]));
const numberOrNull = value => /^\d+$/.test(value ?? '') ? Number(value) : null;

/** The record written to the document in execution-results.json (typesetting). Values are the getters' strings, by getter key. */
export function typesettingRecord(meta) {
  if (meta['ts.error'] !== undefined && !Object.keys(meta).some(key => key.startsWith('ts.') && key !== 'ts.error')) return { error: meta['ts.error'] };
  const styles = (prefix, kinds = ['roman', 'font', 'margin']) => {
    const raw = Object.fromEntries(kinds.map(kind => [kind, group(meta, `${prefix}.${kind}.`)]));
    return { ...raw, fields: Object.fromEntries(kinds.map(kind => [kind === 'roman' ? 'typesetting' : kind, typesettingFields(kind, raw[kind])])) };
  };
  const numbers = prefix => [...new Set(Object.keys(meta).filter(key => key.startsWith(prefix)).map(key => Number(key.slice(prefix.length).split('.')[0])))].filter(Number.isInteger).sort((a, b) => a - b);
  const documentStyles = styles('ts.document', ['roman', 'font', 'margin', 'page']);
  const pageStyles = numbers('ts.pageStyle.').map(number => ({ number, name: meta[`ts.pageStyle.${number}.name`] ?? null, ...styles(`ts.pageStyle.${number}`) }));
  const pages = numbers('ts.page.').map(page => {
    const [at, row, area] = (meta[`ts.page.${page}.at`] ?? '').split('|');
    const record = styles(`ts.page.${page}`);
    // No getter names the page style in effect: these are the page styles whose three getters read the same as this page.
    const matchingPageStyles = pageStyles.filter(style => ['roman', 'font', 'margin'].every(kind => Object.keys(record[kind]).length && same(style[kind], record[kind]))).map(style => style.number);
    // Where no page style is set, the three read the document style's typesetting and margin, and 1 (標準) for the font names.
    const font = record.fields.font, documentFont = documentStyles.fields.font;
    const matchesDocumentStyle = Object.keys(record.roman).length > 0 && Object.entries(record.fields.typesetting).every(([name, v]) => documentStyles.fields.typesetting[name] === v)
      && same(record.fields.margin, documentStyles.fields.margin) && ['japaneseName', 'westernName', 'digitFont'].every(name => font[name] === 1) && ['size', 'sizeUnit', 'scaleY', 'scaleX'].every(name => font[name] === documentFont[name]);
    return { page, ...(meta[`ts.page.${page}.at`] !== undefined ? { cursor: { page: numberOrNull(at), row: numberOrNull(row), area: numberOrNull(area) } } : {}), ...record, matchingPageStyles, matchesDocumentStyle, ...(meta[`ts.page.${page}.error`] !== undefined ? { error: meta[`ts.page.${page}.error`] } : {}) };
  });
  const frames = numbers('ts.frame.').map(slot => {
    const [id, page, ...name] = (meta[`ts.frame.${slot}.at`] ?? '').split('|');
    return { slot, ...(meta[`ts.frame.${slot}.at`] !== undefined ? { id: numberOrNull(id), page: numberOrNull(page), name: name.join('|') } : {}), ...styles(`ts.frame.${slot}`, ['roman', 'font']), ...(meta[`ts.frame.${slot}.error`] !== undefined ? { error: meta[`ts.frame.${slot}.error`] } : {}) };
  });
  return {
    method: 'GetDocumentStyleRoman, GetDocumentStyleFont, GetDocumentStyleMargin, GetDocumentStylePage; GetPageStyleList(1) and GetPageStyleRoman, GetPageStyleFont, GetPageStyleMargin of each page style by name; the same three without a name at the first line of each page (Jump(page,1,1)); GetFrameStyleRoman and GetFrameStyleFont of each frame found by SelectFrameID; on the opened document after the PDF, not saved',
    document: documentStyles,
    ...(meta['ts.pageStyles.error'] !== undefined ? { pageStylesError: meta['ts.pageStyles.error'] } : {}),
    pageStyles,
    pageCount: numberOrNull(meta['ts.pages']),
    ...(meta['ts.screen'] !== undefined ? { editingScreen: { opened: Number(meta['ts.screen']), walked: 1 } } : {}),
    pages,
    frames,
    ...(meta['ts.error'] !== undefined ? { error: meta['ts.error'] } : {}),
  };
}
