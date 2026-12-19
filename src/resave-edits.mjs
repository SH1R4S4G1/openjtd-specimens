// CR-024: named edits applied to an existing JTD in the Resave Catalog before it is
// saved under its new name. A frame is selected by id (SelectFrameID) or name
// (SelectFrameName); a paragraph by its 0-based number from the document start
// (JumpStart, NextParagraph). Each edit reads its target before and after it is applied,
// and again after the resaved JTD is reopened; every frame of the document is listed
// (SelectFrameID 1..30) before editing and after reopening, so a change to a frame that
// was not edited shows.
//
// Seen on the real machine (2026-11-21, Ichitaro 2026, tmp/cr024-probe):
// - FrameAlignment changes a selected frame's 文字配置, gap and fixed alignment, and the
//   change survives saving and reopening.
// - MoveFrame and ResizeFrame move and size a layout frame only after MoveFrameMode() and
//   ResizeFrameMode(1); the frame stays selected (CancelSelectFrame, not CancelMode).
//   MoveFrame snaps to the grid (100, 120 → 99.37, 120.28); ResizeFrame is exact.
// - Changing a paragraph's line spacing (ParagraphAttribute on the paragraph) moved a line
//   frame anchored to the next paragraph onto the edited one (its offset became 2.96mm).
// - NextParagraph counts empty paragraphs; an existing document tried here had no frames.
export const EDIT_LIMITS = Object.freeze({ edits: 8, frameId: 30, paragraph: 2000, distanceMm: 200, sizeMm: [5, 280], gapMm: 20 });
const WRAP = { widest: 1, both: 2, left: 3, right: 4, overlap: 5, none: 6 }, LAYER = { front: 1, back: 2, 'front-of-text': 5, 'behind-text': 6 };
const H = { left: 1, center: 2, right: 3 }, V = { top: 1, center: 2, bottom: 3 };
const SPACING = { '3/4': 1, '2/3': 2, '1/2': 3, '1/3': 4, '1/4': 5, '0': 6, ruby: 7 };
export const POSITION = ['ページ番号', '左端', '上端', '幅', '高さ'];
export const ALIGNMENT = ['基準位置', '左右位置', '左右距離', '上下位置', '上下距離', '文字付き枠ﾍﾞｰｽ位置', '固定枠ﾏｰｼﾞﾝ基準', '文字配置', '枠余白', '枠飾り', '単位'];
const PARAGRAPH = ['改行幅種類', '改行幅', '改行幅単位', 'ﾍﾞｰｽ位置'];
export const EDIT_TOLERANCE_MM = 2;
const check = (ok, message) => { if (!ok) throw new Error('Resave edit: ' + message); };

// The public edits (schemas/resave-catalog.schema.json) in internal codes.
export function normalizeEdits(edits, fail = (where, message) => { throw new Error(`${where}: ${message}`); }) {
  return edits.map((edit, i) => {
    const where = `edits[${i}]`, select = edit.select ?? {}, set = edit.set ?? {};
    const targets = ['frameId', 'frameName', 'paragraph'].filter(key => select[key] !== undefined);
    if (targets.length !== 1) fail(where, 'select exactly one of frameId, frameName or paragraph');
    if (targets[0] === 'paragraph') {
      if (Object.keys(set).some(key => key !== 'lineSpacing') || !set.lineSpacing) fail(where, 'a paragraph edit sets lineSpacing');
      const s = set.lineSpacing;
      if (s.type === 'free' ? (s.unit === undefined || s.amount === undefined) : (s.unit !== undefined || s.amount !== undefined)) fail(where, 'lineSpacing free needs unit and amount; a fixed type takes neither');
      return { target: { paragraph: select.paragraph }, lineSpacing: s.type === 'free' ? { type: 100, unit: s.unit === 'mm' ? 1 : 100, amount: s.amount } : { type: SPACING[s.type] } };
    }
    if (set.lineSpacing !== undefined) fail(where, 'a frame edit sets wrap, alignment, position, size or layer');
    if (!['wrap', 'alignment', 'position', 'size', 'layer'].some(key => set[key] !== undefined)) fail(where, 'set at least one of wrap, alignment, position, size or layer');
    if (set.alignment && set.position) fail(where, 'give alignment or position, not both');
    const out = { target: targets[0] === 'frameId' ? { frameId: select.frameId } : { frameName: select.frameName } };
    if (set.wrap) out.wrap = { mode: WRAP[set.wrap.mode], ...(set.wrap.gapMm === undefined ? {} : { gap: set.wrap.gapMm }), ...(set.wrap.avoidDecoration === undefined ? {} : { avoid: Number(set.wrap.avoidDecoration) }) };
    if (set.alignment) {
      const a = set.alignment;
      if (a.horizontal?.align === 'center' && a.horizontal.distanceMm !== undefined || a.vertical?.align === 'center' && a.vertical.distanceMm !== undefined) fail(where, 'a distance does not apply to the center');
      out.alignment = { ...(a.horizontal ? { horizontal: { align: H[a.horizontal.align], ...(a.horizontal.distanceMm === undefined ? {} : { distance: a.horizontal.distanceMm }) } } : {}),
        ...(a.vertical ? { vertical: { align: V[a.vertical.align], ...(a.vertical.distanceMm === undefined ? {} : { distance: a.vertical.distanceMm }) } } : {}), ...(a.fromMargin === undefined ? {} : { fromMargin: Number(a.fromMargin) }) };
    }
    if (set.position) out.position = { page: set.position.page ?? 1, left: set.position.leftMm, top: set.position.topMm };
    if (set.size) out.size = { width: set.size.widthMm, height: set.size.heightMm };
    if (set.layer) out.layer = LAYER[set.layer];
    return out;
  });
}

const args = list => { const out = list.map(v => v === undefined ? '' : String(v)); while (out.length && out.at(-1) === '') out.pop(); return out.join(','); };
// Macro lines for one run, given q (macroString) and emit(key, expression).
export function editMacro({ edits, q, emit }) {
  const at = p => ['CancelMode()', 'CancelAllRange()', 'JumpStart()', ...(p ? [`NextParagraph(${p})`] : [])];
  const selectFrame = t => ['CancelMode()', 'CancelAllRange()', 'CancelSelectFrame()', 'JumpStart()', t.frameId !== undefined ? `SelectFrameID(${t.frameId})` : `SelectFrameName(${q(t.frameName)})`,
    // Without such a frame GetFramePosition returns no array, and reading it raises an error.
    '%efp=GetFramePosition()', `%efcheck=%efp(${q('左端')})`];
  const read = (e, label) => e.target.paragraph !== undefined
    ? [...at(e.target.paragraph), '%epa=GetParagraphAttribute()', ...PARAGRAPH.map((k, n) => emit(`${label}.paragraph.${n}`, `%epa(${q(k)})`)), emit(`${label}.lineSpacingMm`, 'GetLineSpacing()'), emit(`${label}.page`, 'GetPage()'),
      'RangeMode(3)', 'RangeStart()', 'RangeEnd(1,1)', '%ept=GetString(1)', '%eps=""', 'foreach %epv in %ept', '%eps=%eps & %epv', 'next', emit(`${label}.text`, '%eps'), 'CancelAllRange()']
    : [...selectFrame(e.target), emit(`${label}.id`, 'GetFrameID()'), emit(`${label}.name`, 'GetFrameName()'), ...POSITION.map((k, n) => emit(`${label}.position.${n}`, `%efp(${q(k)})`)),
      '%efa=GetFrameAlignment()', ...ALIGNMENT.map((k, n) => emit(`${label}.alignment.${n}`, `%efa(${q(k)})`)), 'CancelSelectFrame()'];
  const apply = e => {
    if (e.target.paragraph !== undefined) return [...at(e.target.paragraph), 'RangeMode(3)', 'RangeStart()', 'RangeEnd(1,1)', e.lineSpacing.type === 100 ? `ParagraphAttribute(,,,,,,,100,${e.lineSpacing.amount},${e.lineSpacing.unit})` : `ParagraphAttribute(,,,,,,,${e.lineSpacing.type})`, 'CancelAllRange()'];
    const out = [...selectFrame(e.target)], again = ['CancelSelectFrame()', ...selectFrame(e.target)];
    if (e.size) out.push('ResizeFrameMode(1)', `ResizeFrame(${e.size.width},${e.size.height})`, ...again);
    if (e.position) out.push('MoveFrameMode()', `MoveFrame(${e.position.page},${e.position.left},${e.position.top})`, ...again);
    if (e.alignment) out.push(`FrameAlignment(${args([1, e.alignment.horizontal?.align, e.alignment.horizontal?.distance, e.alignment.vertical?.align, e.alignment.vertical?.distance, undefined, e.alignment.fromMargin])})`);
    if (e.wrap) out.push(`FrameAlignment(${args([, , , , , , , e.wrap.mode, e.wrap.gap, e.wrap.avoid, e.wrap.gap === undefined ? undefined : 1])})`);
    if (e.layer !== undefined) out.push(`BringFrame(${e.layer})`);
    return [...out, 'CancelSelectFrame()'];
  };
  const list = label => ['CancelMode()', 'CancelAllRange()', 'JumpStart()', `for %efid = 1 to ${EDIT_LIMITS.frameId}`, 'try', 'CancelSelectFrame()', 'SelectFrameID(%efid)', '%efp=GetFramePosition()', 'if IsArray(%efp) then', '%efa=GetFrameAlignment()',
    `%result.LinePrint(${q(label + '.')} & %efid & "=" & GetFrameName() & "|" & ${POSITION.map(k => `%efp(${q(k)})`).join(' & "|" & ')} & "|" & ${ALIGNMENT.map(k => `%efa(${q(k)})`).join(' & "|" & ')})`, 'end if',
    'exception', 'case else', 'end try', 'next', 'CancelSelectFrame()', 'CancelMode()', 'CancelAllRange()', 'JumpStart()'];
  // Each edit in a try of its own: a failing edit is recorded (edit.<i>.error) and the next one still runs.
  const before = ['%phase="edits"', ...list('frames.before')];
  for (const [i, e] of edits.entries()) before.push(`%phase="edit ${i + 1}"`, 'try', ...read(e, `edit.${i}.before`), ...apply(e), ...read(e, `edit.${i}.after`), emit(`edit.${i}.applied`, '1'),
    'exception', 'case else', 'set %err=MacroEngine.LastError', emit(`edit.${i}.error`, '%err.Message'), 'end try');
  const reopened = ['%phase="edits reopened"', ...list('frames.reopened')];
  for (const [i, e] of edits.entries()) reopened.push('try', ...read(e, `edit.${i}.reopened`), 'exception', 'case else', 'set %err=MacroEngine.LastError', emit(`edit.${i}.reopenedError`, '%err.Message'), 'end try');
  return { before, reopened };
}

const number = value => /^-?\d+(?:\.\d+)?$/.test(value ?? '') ? Number(value) : value ?? null;
function frameList(meta, label) {
  const out = {};
  for (const [key, value] of Object.entries(meta)) {
    const m = new RegExp(`^${label.replace('.', '\\.')}\\.(\\d+)$`).exec(key);
    if (!m) continue;
    const [name, ...values] = value.split('|');
    out[m[1]] = { name, position: Object.fromEntries(POSITION.map((k, n) => [k, number(values[n])])), alignment: Object.fromEntries(ALIGNMENT.map((k, n) => [k, number(values[POSITION.length + n])])) };
  }
  return out;
}
function state(meta, edit, label) {
  const has = key => meta[key] !== undefined;
  if (edit.target.paragraph !== undefined) return has(`${label}.page`) ? { paragraph: Object.fromEntries(PARAGRAPH.map((k, n) => [k, number(meta[`${label}.paragraph.${n}`])])), lineSpacingMm: number(meta[`${label}.lineSpacingMm`]), page: number(meta[`${label}.page`]), text: meta[`${label}.text`] ?? null } : null;
  return has(`${label}.id`) ? { id: number(meta[`${label}.id`]), name: meta[`${label}.name`], position: Object.fromEntries(POSITION.map((k, n) => [k, number(meta[`${label}.position.${n}`])])), alignment: Object.fromEntries(ALIGNMENT.map((k, n) => [k, number(meta[`${label}.alignment.${n}`])])) } : null;
}
// The values that differ between two states, flattened ("alignment.文字配置": [before, after]).
function changes(a, b) {
  const out = {}, walk = (x, y, prefix) => { for (const key of new Set([...Object.keys(x ?? {}), ...Object.keys(y ?? {})])) { const u = x?.[key], v = y?.[key]; if (u && typeof u === 'object') walk(u, v, `${prefix}${key}.`); else if (u !== v) out[prefix + key] = [u ?? null, v ?? null]; } };
  walk(a, b, ''); return out;
}

// The record of every edit: its states, what changed, whether the requested values were
// reached and survived reopening, and the frames that changed without being edited.
export function editRecords(meta, edits) {
  const records = edits.map((e, i) => {
    const label = `edit.${i}`, before = state(meta, e, `${label}.before`), after = state(meta, e, `${label}.after`), reopened = state(meta, e, `${label}.reopened`), differences = [];
    const fail = (field, expected, actual) => differences.push({ field, expected, actual });
    if (meta[`${label}.error`] !== undefined) fail('applied', 'the edit to run', meta[`${label}.error`]);
    else if (after) {
      const a = after.alignment, p = after.paragraph;
      if (e.wrap) { if (a['文字配置'] !== e.wrap.mode) fail('wrap.mode', e.wrap.mode, a['文字配置']); if (e.wrap.gap !== undefined && a['枠余白'] !== e.wrap.gap) fail('wrap.gap', e.wrap.gap, a['枠余白']); if (e.wrap.avoid !== undefined && a['枠飾り'] !== e.wrap.avoid) fail('wrap.avoid', e.wrap.avoid, a['枠飾り']); }
      if (e.alignment) { if (a['基準位置'] !== 1) fail('alignment.anchor', 1, a['基準位置']);
        for (const [axis, align, distance] of [['horizontal', '左右位置', '左右距離'], ['vertical', '上下位置', '上下距離']]) if (e.alignment[axis]) { if (a[align] !== e.alignment[axis].align) fail(`alignment.${axis}.align`, e.alignment[axis].align, a[align]); if (e.alignment[axis].distance !== undefined && a[distance] !== e.alignment[axis].distance) fail(`alignment.${axis}.distance`, e.alignment[axis].distance, a[distance]); }
        if (e.alignment.fromMargin !== undefined && a['固定枠ﾏｰｼﾞﾝ基準'] !== e.alignment.fromMargin) fail('alignment.fromMargin', e.alignment.fromMargin, a['固定枠ﾏｰｼﾞﾝ基準']); }
      if (e.position) for (const [key, want] of [['左端', e.position.left], ['上端', e.position.top]]) if (Math.abs(after.position[key] - want) > EDIT_TOLERANCE_MM) fail(`position.${key === '左端' ? 'left' : 'top'}`, `${want}±${EDIT_TOLERANCE_MM}`, after.position[key]);
      if (e.position && after.position['ページ番号'] !== e.position.page) fail('position.page', e.position.page, after.position['ページ番号']);
      if (e.size) for (const [key, want] of [['幅', e.size.width], ['高さ', e.size.height]]) if (Math.abs(after.position[key] - want) > EDIT_TOLERANCE_MM) fail(`size.${key === '幅' ? 'width' : 'height'}`, `${want}±${EDIT_TOLERANCE_MM}`, after.position[key]);
      if (e.lineSpacing) { if (p['改行幅種類'] !== e.lineSpacing.type) fail('lineSpacing.type', e.lineSpacing.type, p['改行幅種類']);
        if (e.lineSpacing.type === 100) { if (p['改行幅'] !== e.lineSpacing.amount) fail('lineSpacing.amount', e.lineSpacing.amount, p['改行幅']); if (p['改行幅単位'] !== e.lineSpacing.unit) fail('lineSpacing.unit', e.lineSpacing.unit, p['改行幅単位']); } }
    } else fail('after', 'a readback after the edit', null);
    if (meta[`${label}.reopenedError`] !== undefined) fail('reopened', 'a readback after reopening', meta[`${label}.reopenedError`]);
    else if (after && JSON.stringify(after) !== JSON.stringify(reopened)) fail('reopened', after, reopened);
    return { edit: e, status: differences.length ? 'failed' : 'applied', before, after, reopened, changed: before && after ? changes(before, after) : null, ...(e.layer !== undefined ? { layer: { requested: e.layer, verified: false, reason: 'no getter for the front/back order (BringFrame)' } } : {}), differences };
  });
  // Frames listed before editing and after reopening; a frame not edited that changed is a side effect.
  const listBefore = frameList(meta, 'frames.before'), listAfter = frameList(meta, 'frames.reopened');
  const edited = new Set(records.flatMap(r => [r.before?.id, r.after?.id].filter(id => id !== undefined && id !== null).map(String)));
  const sideEffects = [...new Set([...Object.keys(listBefore), ...Object.keys(listAfter)])].filter(id => !edited.has(id)).map(id => ({ frameId: Number(id), changed: changes(listBefore[id], listAfter[id]) })).filter(item => Object.keys(item.changed).length);
  return { edits: records, frames: { before: listBefore, reopened: listAfter }, sideEffects, passed: records.every(r => r.status === 'applied') };
}
