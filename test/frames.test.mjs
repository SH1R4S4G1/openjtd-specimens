import test from 'node:test';
import assert from 'node:assert/strict';
import { validateFrames, framesMacro, verifyFrames, FRAME_TOLERANCE_MM } from '../src/frames.mjs';
import { macroString } from '../src/adapters/macro.mjs';
import { expandExperiment } from '../src/experiment.mjs';

const text = '本文の第一段落\n本文の第二段落';
const frame = { name: 'frame-a', left: 50, top: 100, width: 60, height: 30, text: '枠内の文字' };

// Synthetic getter readback in the same key layout the macro prints.
function readback(frames, overrides = {}) {
  const meta = {};
  for (const stage of ['before-save', 'reopened']) {
    for (const [i, f] of frames.entries()) {
      const base = `frame.${stage}.${i}.`;
      const position = [1, f.left - 1.25, f.top + 0.5, f.width, f.height + 1];
      Object.assign(meta, { [base + 'name']: f.name, [base + 'id']: String(i + 1), [base + 'lines']: '1', [base + 'text.1']: f.text,
        [base + 'alignment.0']: '1', [base + 'alignment.1']: '1', [base + 'decoration.0']: String(f.border ?? 0), [base + 'decoration.1']: '0' });
      position.forEach((v, n) => { meta[base + 'position.' + n] = String(v); });
      ['14.5', '4', '1', '60', '100', String(f.writingMode ?? 1), '0'].forEach((v, n) => { meta[base + 'layout.' + n] = v; });
    }
    text.split('\n').forEach((line, p) => Array.from(line).forEach((c, k) => { meta[`frame.${stage}.body.${p}.${k}`] = c; }));
  }
  return Object.assign(meta, overrides);
}

test('frame recipes validate names, page bounds, gaps and whitespace-free bodies', () => {
  assert.deepEqual(validateFrames([frame], text)[0], { ...frame, writingMode: 1, border: 0 });
  assert.throws(() => validateFrames([], text), /1..3 frames/);
  assert.throws(() => validateFrames([frame, { ...frame }], text), /unique/);
  assert.throws(() => validateFrames([{ ...frame, left: 150, width: 60 }], text), /stay on the A4/);
  // CR-017 (0.27.0): frames may overlap; 0.26.0 and earlier kept a 7mm gap.
  assert.equal(validateFrames([frame, { ...frame, name: 'b', left: 112 }], text).length, 2);
  assert.equal(validateFrames([frame, { ...frame, name: 'b', left: 117 }], text).length, 2);
  assert.throws(() => validateFrames([{ ...frame, text: '枠 内' }], text), /frame text/);
  assert.throws(() => validateFrames([frame], '本文 の段落'), /non-whitespace/);
  assert.throws(() => validateFrames([{ ...frame, extra: 1 }], text), /unknown frame field/);
});

test('frame macro creates, names and reads frames by name without arbitrary statements', () => {
  const { apply, snapshot } = framesMacro({ text, frames: [{ ...frame, writingMode: 2, border: 1 }], q: macroString });
  assert.ok(apply.includes('LayoutboxCreateMode(20,1,2)'));
  assert.ok(apply.includes('LayoutboxStart(1,50,100)') && apply.includes('LayoutboxEnd(110,130)'));
  assert.ok(apply.indexOf('LayoutboxEditMode(2)') < apply.indexOf('SelectFrame()'));
  assert.ok(snapshot('reopened').some(line => line.startsWith('SelectFrameName(')));
});

test('frame verification asserts tolerance, reopen identity and body characters', () => {
  const frames = [frame];
  let result = verifyFrames(readback(frames), { text, frames });
  assert.equal(result.proof.passed, true);
  assert.deepEqual(result.proof.checks[0].snapMm, { left: -1.25, top: 0.5, width: 0, height: 1 });
  result = verifyFrames(readback(frames, { 'frame.before-save.0.position.1': String(frame.left - FRAME_TOLERANCE_MM - 0.5), 'frame.reopened.0.position.1': String(frame.left - FRAME_TOLERANCE_MM - 0.5) }), { text, frames });
  assert.ok(result.differences.some(d => d.field === 'left' && d.phase === 'before-save'));
  result = verifyFrames(readback(frames, { 'frame.reopened.0.position.2': '100.4' }), { text, frames });
  assert.ok(result.differences.some(d => d.phase === 'reopened' && d.field === 'position'));
  assert.equal(result.proof.reopened, false);
  result = verifyFrames(readback(frames, { 'frame.reopened.body.1.2': '他' }), { text, frames });
  assert.ok(result.differences.some(d => d.field === 'body.1'));
  result = verifyFrames(readback(frames, { 'frame.before-save.0.decoration.0': '1' }), { text, frames });
  assert.ok(result.differences.some(d => d.field === 'border'));
  assert.throws(() => verifyFrames({}, { text, frames }), /Missing frame readback/);
});

test('frame trials combine only with listed elements and accept font and paper overrides', () => {
  const recipe = { schemaVersion: 1, name: 'frames', text, defaults: { chars: 40, lines: 40, characterSpacing: 1, lineSpacing: 60, marginTop: 30, marginBottom: 30, marginLeft: 30, marginRight: 30 },
    samples: [{ id: 'one', settings: {}, frames: [frame] }] };
  const plan = expandExperiment(recipe);
  assert.equal(plan.samples[0].frames, undefined);
  assert.equal(plan.samples[1].frames[0].name, 'frame-a');
  assert.equal(plan.samples[1].layoutPriority, 'counts');
  assert.throws(() => expandExperiment({ ...recipe, samples: [{ id: 'one', settings: {}, frames: [frame], namedStyle: { kind: 'character', steps: [] } }] }), /cannot combine|Named style/);
  const custom = expandExperiment({ ...recipe, samples: [{ id: 'one', settings: { chars: 30 }, frames: [frame], features: { font: { size: 12 }, paper: { name: 'B5 単票・縦方向' } } }] }).samples[1];
  assert.deepEqual([custom.settings.chars, custom.features.font.size, custom.features.font.japaneseName, custom.features.paper.name, custom.features.layout.orientation], [30, 12, '游明朝', 'B5 単票・縦方向', 1]);
  // CR-035 ④: a frame trial may be vertical; other structural trials may not.
  assert.equal(expandExperiment({ ...recipe, samples: [{ id: 'one', settings: {}, frames: [frame], features: { layout: { orientation: 2 } } }] }).samples[1].features.layout.orientation, 2);
  const three = { ...recipe, text: '甲の段落\n乙の段落\n丙の段落' };
  assert.throws(() => expandExperiment({ ...three, samples: [{ id: 'one', settings: {}, frames: [frame], headerSteps: ['見出し'], features: { layout: { orientation: 2 } } }] }), /overrides only/);
});

// CR-017: the full alignment, decoration and anchor readbacks of an extended frame.
const ALIGN = ['基準位置','左右位置','左右距離','上下位置','上下距離','文字付き枠ﾍﾞｰｽ位置','固定枠ﾏｰｼﾞﾝ基準','文字配置','枠余白','枠飾り','単位'];
function extendedReadback(frames, values) {
  const meta = readback(frames.map(f => ({ ...f, left: f.left ?? 31.25, top: f.top ?? 40 })));
  for (const stage of ['before-save', 'reopened']) for (const [i, f] of frames.entries()) {
    const base = `frame.${stage}.${i}.`, v = values[i];
    ALIGN.forEach((k, n) => { meta[base + 'alignment.' + n] = String(v.alignment[k]); });
    meta[base + 'decoration.0'] = String(v.border ?? f.border ?? 0); meta[base + 'decoration.1'] = String(v.background ?? 0);
    if (v.line) { v.line.forEach((x, n) => { meta[base + 'line.' + n] = String(x); }); v.corner.forEach((x, n) => { meta[base + 'corner.' + n] = String(x); }); v.shadow.forEach((x, n) => { meta[base + 'shadow.' + n] = String(x); }); meta[base + 'backColor'] = v.backColor; }
    if (v.anchorText !== undefined) meta[base + 'anchorText'] = v.anchorText;
  }
  return meta;
}
const alignment = (overrides = {}) => ({ 基準位置: 1, 左右位置: 1, 左右距離: 39.37, 上下位置: 1, 上下距離: 59.6, 文字付き枠ﾍﾞｰｽ位置: 0, 固定枠ﾏｰｼﾞﾝ基準: 0, 文字配置: 2, 枠余白: 2, 枠飾り: 0, 単位: 1, ...overrides });

test('CR-017: placement, wrap, layer and decoration validate their codes and frames may overlap', () => {
  const ok = [
    { ...frame, placement: { anchor: 1, horizontal: { align: 3, distance: 10 }, vertical: { align: 2 }, fromMargin: 1, page: 2 } },
    { name: 'line', width: 30, height: 25, text: '枠', placement: { anchor: 2, paragraph: 1, horizontal: { align: 1, distance: 5 } } },
    { name: 'char', width: 20, height: 15, text: '枠', placement: { anchor: 3, paragraph: 0, offset: 3, basePosition: 2 } },
    { ...frame, wrap: { mode: 6, gap: 0, avoid: 1 }, layer: 6 },
    { ...frame, border: 1, decoration: { shape: 21, line: { top: 1, bottom: 0, type: 2, width: 0.4, color: 'R255G0B0' }, corner: { style: 1, topLeft: 1, radius: 3 }, shadow: { color: 'R128G128B128', dy: -2, dx: 3 }, background: { color: 'R255G255B0' } } },
  ];
  for (const f of ok) assert.equal(validateFrames([f], text).length, 1, JSON.stringify(f));
  for (const f of [
    { ...frame, placement: { anchor: 4 } }, { ...frame, placement: { anchor: 1, paragraph: 0 } }, { ...frame, placement: { anchor: 1, page: 4 } },
    { ...frame, placement: { anchor: 1, horizontal: { align: 2, distance: 5 } } }, { ...frame, placement: { anchor: 2, paragraph: 0 } },
    { name: 'line', width: 30, height: 25, text: '枠', placement: { anchor: 2, paragraph: 2 } }, { name: 'line', width: 30, height: 25, text: '枠', placement: { anchor: 2, paragraph: 0, horizontal: { align: 3 } } },
    { name: 'char', width: 20, height: 15, text: '枠', placement: { anchor: 3, paragraph: 0, offset: 7 } }, { name: 'char', width: 20, height: 15, text: '枠', placement: { anchor: 3, paragraph: 0 } },
    { name: 'char', width: 20, height: 15, text: '枠', placement: { anchor: 3, paragraph: 0, offset: 1, basePosition: 4 } },
    { ...frame, wrap: { mode: 7 } }, { ...frame, wrap: { mode: 2, gap: 21 } }, { ...frame, layer: 3 },
    { ...frame, decoration: { shape: 1 } }, { ...frame, border: 1, decoration: { shape: 22 } }, { ...frame, border: 1, decoration: {} },
    { ...frame, border: 1, decoration: { line: { color: 'red' } } }, { ...frame, border: 1, decoration: { corner: { style: 3 } } }, { ...frame, border: 1, decoration: { shadow: { dx: 21 } } },
  ]) assert.throws(() => validateFrames([f], text), undefined, JSON.stringify(f));
});

test('CR-017: the macro anchors, aligns, wraps, decorates and layers the selected frame, and reads the full getters', () => {
  const frames = [
    { name: 'fixed', left: 40, top: 60, width: 30, height: 25, text: '固定', border: 1, placement: { anchor: 1, horizontal: { align: 3, distance: 10 }, vertical: { align: 3, distance: 20 }, fromMargin: 0 },
      wrap: { mode: 1, gap: 3, avoid: 1 }, layer: 2, decoration: { shape: 4, line: { top: 1, bottom: 0, left: 1, right: 0, type: 2, width: 1, color: 'R0G0B255' }, corner: { style: 2, topLeft: 1, topRight: 0, bottomLeft: 0, bottomRight: 1, radius: 4 }, shadow: { color: 'R0G0B0', dy: -2, dx: 3 }, background: { color: 'R255G255B0' } } },
    { name: 'line', width: 30, height: 25, text: '行', placement: { anchor: 2, paragraph: 1, horizontal: { align: 1, distance: 5 } } },
    { name: 'char', width: 20, height: 15, text: '字', placement: { anchor: 3, paragraph: 0, offset: 3, basePosition: 1 } },
  ];
  const { apply, snapshot } = framesMacro({ text, frames, q: macroString });
  const calls = apply.filter(line => /^(FrameAlignment|FrameDecoration|BringFrame|LayoutboxStart|LayoutboxEnd)/.test(line));
  assert.deepEqual(calls, [
    'LayoutboxStart(1,40,60)', 'LayoutboxEnd(70,85)',
    'FrameAlignment(1,3,10,3,20,,0)', 'FrameAlignment(,,,,,,,1,3,1,1)',
    'FrameDecoration(1,1)', `FrameDecorationBackColor(${macroString('R255G255B0')})`, `FrameDecorationLine(4,1,0,1,0,2,1,1,${macroString('R0G0B255')})`,
    'FrameDecorationCorner(2,1,0,0,1,4,1)', `FrameDecorationShadow(1,${macroString('R0G0B0')},-2,3,1)`, 'BringFrame(2)',
    'LayoutboxStart(%fg,%fx,%fy)', 'LayoutboxEnd(%fx+30,%fy+25)', 'FrameAlignment(2)',
    'LayoutboxStart(%fg,%fx,%fy)', 'LayoutboxEnd(%fx+20,%fy+15)', 'FrameAlignment(3)', 'FrameAlignment(,,,,,1)']);
  // A line frame starts at the body left plus its distance; a character frame in the middle of its cell.
  assert.ok(apply.includes('%fx=%fx+5')); assert.ok(apply.includes('CursorRight(3)'));
  const read = snapshot('before-save');
  assert.ok(read.some(line => line.includes('GetFrameDecorationShadow()')));
  assert.equal(read.filter(line => line.includes('anchorText')).length, 2, 'the two anchored frames read their paragraph');
  // An old-style frame keeps exactly the macro of 0.26.0: no new calls or getters.
  const old = framesMacro({ text, frames: [frame], q: macroString });
  assert.equal([...old.apply, ...old.snapshot('before-save')].some(line => /^(FrameAlignment|FrameDecoration|BringFrame)\(|GetFrameDecorationLine|GetPosition|anchorText|alignment\.2=/.test(line)), false);
});

test('CR-017: verification asserts placement, wrap, decoration and the anchor mark; layer is recorded, not verified', () => {
  const fixed = { ...frame, border: 1, placement: { anchor: 1, horizontal: { align: 3, distance: 10 }, fromMargin: 1 }, wrap: { mode: 3, gap: 0 }, layer: 6,
    decoration: { line: { top: 1, color: 'R255G0B0' }, corner: { style: 1, radius: 3 }, shadow: { dy: 1 }, background: { color: 'R255G255B0' } } };
  const line = [1, 1, 0, 1, 0, 1, 0.4, 1, 'R255G0B0', 0, 0, 0, 0, 1.5, 1], corner = [1, 1, 1, 1, 1, 3, 1, 1, 5, 10, 10, 10, 1], shadow = [1, 'R128G128B128', 1, 2, 1];
  const good = extendedReadback([fixed], [{ alignment: alignment({ 左右位置: 3, 左右距離: 10, 固定枠ﾏｰｼﾞﾝ基準: 1, 文字配置: 3, 枠余白: 0 }), border: 1, background: 1, line, corner, shadow, backColor: 'R255G255B0' }]);
  const result = verifyFrames(good, { text, frames: [fixed] });
  assert.deepEqual(result.differences, []); assert.equal(result.proof.version, 2);
  assert.deepEqual(result.proof.checks[0].layer, { requested: 6, verified: false, reason: 'no getter for the front/back order (BringFrame)' });
  for (const [key, value] of [['frame.before-save.0.alignment.7', '2'], ['frame.before-save.0.alignment.2', '10.5'], ['frame.before-save.0.line.8', 'R0G0B0'], ['frame.before-save.0.corner.5', '2'],
    ['frame.before-save.0.backColor', 'R255G255B1'], ['frame.before-save.0.decoration.1', '0'], ['frame.reopened.0.alignment.8', '1'], ['frame.reopened.0.shadow.2', '2']])
    assert.equal(verifyFrames({ ...good, [key]: value }, { text, frames: [fixed] }).proof.passed, false, key);
  // An aligned fixed frame is placed by Ichitaro: a moved left edge is recorded, not a difference.
  assert.equal(verifyFrames({ ...good, 'frame.before-save.0.position.1': '170', 'frame.reopened.0.position.1': '170' }, { text, frames: [fixed] }).proof.passed, true);
  // Anchored frames: the anchor mark must sit just before the requested character.
  const charFrame = { name: 'char', width: 20, height: 15, text: '字', placement: { anchor: 3, paragraph: 0, offset: 3, basePosition: 1 } };
  const lineFrame = { name: 'line', width: 30, height: 25, text: '行', placement: { anchor: 2, paragraph: 1, horizontal: { align: 1, distance: 5 } } };
  const anchored = extendedReadback([charFrame, lineFrame], [
    { alignment: alignment({ 基準位置: 3, 文字付き枠ﾍﾞｰｽ位置: 1 }), anchorText: '本文の 第一段落' },
    { alignment: alignment({ 基準位置: 2, 左右距離: 5.6, 上下距離: 0 }), anchorText: ' 本文の第二段落' }]);
  // The character frame's anchor is an empty cursor slot the body walk skipped just before character 3.
  for (const stage of ['before-save', 'reopened']) anchored[`frame.${stage}.bodySkip.0.3`] = '1';
  assert.deepEqual(verifyFrames(anchored, { text, frames: [charFrame, lineFrame] }).differences, []);
  const moved = { ...anchored, 'frame.reopened.bodySkip.0.4': '1' }; delete moved['frame.reopened.bodySkip.0.3'];
  for (const meta of [moved, { ...anchored, 'frame.before-save.0.anchorText': '本文 の第一段落' }, { ...anchored, 'frame.before-save.1.anchorText': '本文の第二段落' },
    { ...anchored, 'frame.before-save.0.alignment.5': '0' }, { ...anchored, 'frame.before-save.1.alignment.2': '8' }, { ...anchored, 'frame.before-save.1.alignment.0': '1' }])
    assert.equal(verifyFrames(meta, { text, frames: [charFrame, lineFrame] }).proof.passed, false);
  // A coarse document grid widens the size tolerance of that axis to one pitch.
  const tall = readback([frame], { 'frame.before-save.0.position.4': '34.6', 'frame.reopened.0.position.4': '34.6' });
  assert.equal(verifyFrames(tall, { text, frames: [frame] }).proof.passed, false);
  assert.equal(verifyFrames(tall, { text, frames: [frame], grid: { x: 3.75, y: 5.925 } }).proof.passed, false, 'the default grid keeps 2mm');
  const coarse = verifyFrames(tall, { text, frames: [frame], grid: { x: 3.75, y: 59.25 } });
  assert.equal(coarse.proof.passed, true); assert.deepEqual(coarse.proof.checks[0].toleranceMm, { x: 2, y: 59.25 });
});

// CR-040: a background gradation (FrameDecorationBackGradation) instead of a flat color.
const gradation = { kind: 1, centerX: 50, centerY: 0, angle: 90, centerColor: 'R255G255B255', endColor: 'R0G0B255' };
test('CR-040: a background gradation validates its values and excludes a flat color', () => {
  const ok = [gradation, { ...gradation, kind: 5, centerX: 0, centerY: 100, angle: 359 },
    { ...gradation, stops: [{ position: 1, color: 'R255G0B0' }, { position: 99, color: 'R0G255B0' }] },
    { ...gradation, stops: Array.from({ length: 30 }, (_, i) => ({ position: i * 3 + 1, color: 'R0G0B0' })) }];
  for (const g of ok) assert.equal(validateFrames([{ ...frame, border: 1, decoration: { background: { gradation: g } } }], text).length, 1, JSON.stringify(g));
  for (const background of [{ color: 'R255G255B0', gradation }, {}, { gradation: { ...gradation, kind: 0 } }, { gradation: { ...gradation, kind: 6 } },
    { gradation: { ...gradation, centerX: 101 } }, { gradation: { ...gradation, centerY: 33.3 } }, { gradation: { ...gradation, angle: 360 } }, { gradation: { ...gradation, angle: -45 } },
    { gradation: { ...gradation, angle: 22.5 } }, { gradation: { ...gradation, endColor: 'blue' } }, { gradation: { ...gradation, direction: 'down' } },
    { gradation: { ...gradation, stops: [] } }, { gradation: { ...gradation, stops: [{ position: 0, color: 'R0G0B0' }] } }, { gradation: { ...gradation, stops: [{ position: 100, color: 'R0G0B0' }] } },
    { gradation: { ...gradation, stops: [{ position: 75, color: 'R0G0B0' }, { position: 25, color: 'R0G0B0' }] } },
    { gradation: { ...gradation, stops: Array.from({ length: 31 }, (_, i) => ({ position: i + 1, color: 'R0G0B0' })) } }])
    assert.throws(() => validateFrames([{ ...frame, border: 1, decoration: { background } }], text), undefined, JSON.stringify(background));
});

test('CR-040: the macro sets background 2 and the gradation, and reads its values and stops; a flat color keeps the macro of 0.40.0', () => {
  const g = { ...gradation, stops: [{ position: 25, color: 'R255G0B0' }, { position: 75, color: 'R255G255B0' }] };
  const { apply, snapshot } = framesMacro({ text, frames: [{ ...frame, border: 1, decoration: { background: { gradation: g } } }], q: macroString });
  assert.deepEqual(apply.filter(line => /^FrameDecoration/.test(line)), ['FrameDecoration(1,2)',
    `FrameDecorationBackGradation(1,50,0,90,${macroString('R255G255B255')},${macroString('R0G0B255')},{25,75},{${macroString('R255G0B0')},${macroString('R255G255B0')}})`]);
  const read = snapshot('reopened');
  assert.ok(read.includes('%fr=GetFrameDecorationBackGradation()'));
  assert.ok(read.some(line => line.includes('frame.reopened.0.gradation.positions=')) && read.some(line => line.includes('frame.reopened.0.gradation.colors=')));
  const plain = framesMacro({ text, frames: [{ ...frame, border: 1, decoration: { background: { color: 'R255G255B0' } } }], q: macroString });
  assert.deepEqual(plain.apply.filter(line => /^FrameDecoration/.test(line)), ['FrameDecoration(1,1)', `FrameDecorationBackColor(${macroString('R255G255B0')})`]);
  assert.equal(plain.snapshot('before-save').some(line => /Gradation|gradation/.test(line)), false);
});

test('CR-040: verification asserts background 2, every gradation value and the stops, before save and after reopen', () => {
  const g = { ...gradation, stops: [{ position: 25, color: 'R255G0B0' }, { position: 75, color: 'R255G255B0' }] };
  const f = { ...frame, border: 1, decoration: { background: { gradation: g } } };
  const line = [1, 1, 1, 1, 1, 1, 0.4, 1, 'R0G0B0', 0, 0, 0, 0, 1.5, 1], corner = [0, 0, 0, 0, 0, 0, 1, 1, 5, 10, 10, 10, 1], shadow = [0, 'R128G128B128', 1, 1, 1];
  const good = extendedReadback([f], [{ alignment: alignment(), border: 1, background: 2, line, corner, shadow, backColor: 'R128G128B128' }]);
  for (const stage of ['before-save', 'reopened']) {
    [1, 50, 0, 90, 'R255G255B255', 'R0G0B255'].forEach((v, n) => { good[`frame.${stage}.0.gradation.${n}`] = String(v); });
    Object.assign(good, { [`frame.${stage}.0.gradation.positions`]: '25;75;', [`frame.${stage}.0.gradation.colors`]: 'R255G0B0;R255G255B0;' });
  }
  const result = verifyFrames(good, { text, frames: [f] });
  assert.deepEqual(result.differences, []);
  for (const [key, value] of [['frame.before-save.0.decoration.1', '1'], ['frame.before-save.0.gradation.3', '91'], ['frame.before-save.0.gradation.5', 'R0G0B254'],
    ['frame.before-save.0.gradation.positions', '25;'], ['frame.reopened.0.gradation.colors', 'R255G0B0;R255G255B1;'], ['frame.reopened.0.gradation.0', '0']])
    assert.equal(verifyFrames({ ...good, [key]: value }, { text, frames: [f] }).proof.passed, false, key);
  // Without stops both joined lists read empty.
  const bare = { ...frame, border: 1, decoration: { background: { gradation } } }, empty = { ...good };
  for (const stage of ['before-save', 'reopened']) { [1, 50, 0, 90, 'R255G255B255', 'R0G0B255'].forEach((v, n) => { empty[`frame.${stage}.0.gradation.${n}`] = String(v); }); empty[`frame.${stage}.0.gradation.positions`] = ''; empty[`frame.${stage}.0.gradation.colors`] = ''; }
  assert.deepEqual(verifyFrames(empty, { text, frames: [bare] }).differences, []);
});
