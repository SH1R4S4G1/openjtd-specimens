// CR-021: documents with more than one sheet. Public help: AddSheet t26m3wvo,
// ChangeCurrentSheet t26m3ktw, CurrentSheetItem t26m7twt, GetCurrentSheetItem t26m6e5p,
// GetSheetCount t26m34vo.
//
// Seen on the real machine (2026-11-21, Ichitaro 2026, tmp/cr021-probe):
// - There is no command for an empty sheet; AddSheet adds an Ichitaro sheet from a file,
//   and with 読込形式 10 (text) and the code set "Auto" from a UTF-8 text file with a BOM.
// - ChangeCurrentSheet(i) moves to sheet i (from the left); CurrentSheetItem sets its tab
//   caption; GetCurrentSheetItem reads the kind (1 main, 2 Ichitaro sheet) and the caption.
// - The sheets, their captions and texts survive saving and reopening; the document opens
//   on the sheet that was current when it was saved.
export const SHEET_FIELDS = ['sheets'];
export const SHEET_LIMITS = Object.freeze({ sheets: 3, lines: 8, lineLength: 60, caption: 16 });
const check = (ok, message) => { if (!ok) throw new Error('Sheet recipe: ' + message); };
const plain = (value, keys, what) => { check(value && Object.getPrototypeOf(value) === Object.prototype && Object.keys(value).every(k => keys.includes(k)), `unknown ${what} field`); return value; };
const CAPTION = /^[^\s\p{C}\p{M}\uD800-\uDFFF"]{1,16}$/u, LINE = /^[^\t\p{C}\p{M}\uD800-\uDFFF]{1,60}$/u;

// trial: {mainCaption?, items:[{caption, text (LF-separated lines)}], current (1 = the main sheet, i+1 = items[i-1])}.
export function validateSheets(trial) {
  plain(trial, ['mainCaption', 'items', 'current'], 'sheet trial');
  check(Array.isArray(trial.items) && trial.items.length >= 1 && trial.items.length <= SHEET_LIMITS.sheets, `1..${SHEET_LIMITS.sheets} added sheets required`);
  const captions = new Set(trial.mainCaption === undefined ? ['Sheet1'] : [trial.mainCaption]);
  if (trial.mainCaption !== undefined) check(typeof trial.mainCaption === 'string' && CAPTION.test(trial.mainCaption), 'main caption of 1..16 characters without spaces or quotes');
  const items = trial.items.map(item => {
    plain(item, ['caption', 'text'], 'sheet');
    check(typeof item.caption === 'string' && CAPTION.test(item.caption) && !captions.has(item.caption), 'unique sheet caption of 1..16 characters without spaces or quotes (the main sheet is Sheet1 unless mainCaption is given)'); captions.add(item.caption);
    const lines = typeof item.text === 'string' ? item.text.replace(/\r\n|\r/g, '\n').split('\n') : [];
    check(lines.length >= 1 && lines.length <= SHEET_LIMITS.lines && lines.every(line => LINE.test(line) && line.trim() === line), `sheet text must be 1..${SHEET_LIMITS.lines} lines of 1..${SHEET_LIMITS.lineLength} BMP characters without tabs or leading and trailing spaces`);
    return { caption: item.caption, text: lines.join('\n') };
  });
  const current = trial.current ?? 1;
  check(Number.isInteger(current) && current >= 1 && current <= items.length + 1, `current must be 1..${items.length + 1}`);
  return { ...(trial.mainCaption === undefined ? {} : { mainCaption: trial.mainCaption }), items, current };
}
// The text file a sheet is added from: UTF-8 with a BOM and CRLF line ends.
export const sheetText = item => Buffer.from('﻿' + item.text.split('\n').join('\r\n') + '\r\n', 'utf8');
export const sheetFileName = index => `sheet-${index + 2}.txt`;

// files: the absolute path of each item's text file, in order.
export function sheetsMacro({ trial, q, files }) {
  trial = validateSheets(trial);
  check(Array.isArray(files) && files.length === trial.items.length, 'one text file per added sheet');
  const emit = (key, value) => `%result.LinePrint(${q(key + '=')} & ${value})`;
  const apply = ['%phase="sheets"'];
  for (const [i, item] of trial.items.entries()) apply.push('ChangeCurrentSheet(1)', `AddSheet(${q(files[i])},"",10,"Auto")`, `ChangeCurrentSheet(${i + 2})`, `CurrentSheetItem(${q(item.caption)})`);
  if (trial.mainCaption !== undefined) apply.push('ChangeCurrentSheet(1)', `CurrentSheetItem(${q(trial.mainCaption)})`);
  apply.push('ChangeCurrentSheet(1)', 'CancelMode()', 'CancelAllRange()', 'JumpStart()');
  function snapshot(stage) {
    const base = `sheets.${stage}.`, out = [`%phase=${q('sheets-read-' + stage)}`, '%sc=GetSheetCount()', emit(base + 'count', '%sc')];
    for (let i = 1; i <= trial.items.length + 1; i++) out.push(`if %sc >= ${i} then`, `ChangeCurrentSheet(${i})`, '%si=GetCurrentSheetItem()', emit(`${base}${i}.kind`, `%si(${q('シート種類')})`), emit(`${base}${i}.caption`, `%si(${q('タブ文字列')})`),
      ...(i === 1 ? [] : ['CancelMode()', 'CancelAllRange()', 'SelectAll(1)', '%st=GetString(1)', '%sn=0', 'foreach %sv in %st', '%sn=%sn+1', `%result.LinePrint(${q(base + i + '.line.')} & %sn & "=" & %sv)`, 'next', emit(`${base}${i}.lines`, '%sn'), 'CancelAllRange()']), 'end if');
    out.push('ChangeCurrentSheet(1)', 'CancelMode()', 'CancelAllRange()', 'JumpStart()');
    return out;
  }
  // The current sheet is set just before saving; after reopening, the sheet the document opens
  // on is recorded and the main sheet is made current again for every other readback.
  const beforeSave = [`ChangeCurrentSheet(${trial.current})`];
  const afterReopen = ['%si=GetCurrentSheetItem()', emit('sheets.opened.caption', `%si(${q('タブ文字列')})`), 'ChangeCurrentSheet(1)'];
  return { apply, snapshot, beforeSave, afterReopen };
}

export function verifySheets(meta, { trial }) {
  trial = validateSheets(trial);
  const differences = [], snapshots = {};
  const read = key => { if (typeof meta[key] !== 'string') throw new Error('Missing sheet readback: ' + key); return meta[key]; };
  for (const stage of ['before-save', 'reopened']) {
    const base = `sheets.${stage}.`, fail = (field, expected, actual) => differences.push({ phase: stage, field, expected, actual });
    const count = Number(read(base + 'count'));
    if (count !== trial.items.length + 1) fail('sheets.count', trial.items.length + 1, count);
    const sheets = [];
    for (let i = 1; i <= Math.min(count, trial.items.length + 1); i++) {
      const sheet = { kind: Number(read(`${base}${i}.kind`)), caption: read(`${base}${i}.caption`) };
      if (i > 1) sheet.text = Array.from({ length: Number(read(`${base}${i}.lines`)) }, (_, n) => read(`${base}${i}.line.${n + 1}`)).join('\n');
      const want = i === 1 ? { kind: 1, caption: trial.mainCaption } : { kind: 2, caption: trial.items[i - 2].caption, text: trial.items[i - 2].text };
      if (sheet.kind !== want.kind) fail(`sheets.${i}.kind`, want.kind, sheet.kind);
      if (want.caption !== undefined && sheet.caption !== want.caption) fail(`sheets.${i}.caption`, want.caption, sheet.caption);
      if (i > 1 && sheet.text !== want.text) fail(`sheets.${i}.text`, want.text, sheet.text);
      sheets.push(sheet);
    }
    snapshots[stage] = sheets;
  }
  if (JSON.stringify(snapshots['before-save']) !== JSON.stringify(snapshots.reopened)) differences.push({ phase: 'reopened', field: 'sheets', expected: snapshots['before-save'], actual: snapshots.reopened });
  const opened = read('sheets.opened.caption'), current = snapshots['before-save'][trial.current - 1]?.caption;
  if (opened !== current) differences.push({ phase: 'reopened', field: 'sheets.current', expected: current, actual: opened });
  return { snapshots: { ...snapshots, opened }, differences, proof: { version: 1, trial, passed: !differences.length, reopened: !differences.some(d => d.phase === 'reopened'),
    scope: 'The sheet count (GetSheetCount), each sheet\'s kind and tab caption (GetCurrentSheetItem) and each added sheet\'s text lines (GetString), before save and after reopen, and the sheet the reopened document opens on (the requested current sheet).',
    limitations: ['Sheets are added from text files the tool writes (AddSheet, text format, UTF-8): plain lines only, no formatting; OLE sheets and sheets from Ichitaro files are not offered.', 'The main sheet keeps the sample body; the other readbacks run on the main sheet.'] } };
}
