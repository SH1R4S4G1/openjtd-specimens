import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { normalizeEdits, editMacro, editRecords, POSITION, ALIGNMENT } from '../src/resave-edits.mjs';
import { runResaveCatalog, validateResaveCatalog, RESAVE_OUTCOMES } from '../src/resave-catalog.mjs';
import { macroString } from '../src/adapters/macro.mjs';
import { CFB_SIGNATURE } from '../src/cfb.mjs';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const emit = (key, value) => `%result.LinePrint(${macroString(key + '=')} & ${value})`;

test('CR-024: edits normalize to internal codes and refuse ambiguous targets and mixed settings', () => {
  assert.deepEqual(normalizeEdits([{ select: { frameId: 1 }, set: { wrap: { mode: 'left' } } }, { select: { frameName: 'frame-a' }, set: { size: { widthMm: 40, heightMm: 30 }, position: { leftMm: 80, topMm: 90 }, layer: 'back' } },
    { select: { paragraph: 2 }, set: { lineSpacing: { type: '1/2' } } }, { select: { paragraph: 3 }, set: { lineSpacing: { type: 'free', unit: 'mm', amount: 8 } } },
    { select: { frameId: 2 }, set: { alignment: { horizontal: { align: 'right', distanceMm: 10 }, fromMargin: true } } }]), [
    { target: { frameId: 1 }, wrap: { mode: 3 } }, { target: { frameName: 'frame-a' }, position: { page: 1, left: 80, top: 90 }, size: { width: 40, height: 30 }, layer: 2 },
    { target: { paragraph: 2 }, lineSpacing: { type: 3 } }, { target: { paragraph: 3 }, lineSpacing: { type: 100, unit: 1, amount: 8 } },
    { target: { frameId: 2 }, alignment: { horizontal: { align: 3, distance: 10 }, fromMargin: 1 } }]);
  const bad = (edits, pattern) => assert.throws(() => normalizeEdits(edits), pattern);
  bad([{ select: { frameId: 1, paragraph: 2 }, set: { wrap: { mode: 'left' } } }], /select exactly one/);
  bad([{ select: { paragraph: 2 }, set: { wrap: { mode: 'left' } } }], /a paragraph edit sets lineSpacing/);
  bad([{ select: { frameId: 1 }, set: { lineSpacing: { type: '1/2' } } }], /a frame edit sets wrap/);
  bad([{ select: { frameId: 1 }, set: { alignment: { horizontal: { align: 'left' } }, position: { leftMm: 1, topMm: 1 } } }], /alignment or position, not both/);
  bad([{ select: { paragraph: 1 }, set: { lineSpacing: { type: 'free' } } }], /free needs unit and amount/);
});

test('CR-024: the macro reads each target before and after its edit, in a try of its own, and again after reopening', () => {
  const edits = normalizeEdits([{ select: { frameId: 1 }, set: { size: { widthMm: 50, heightMm: 40 }, position: { leftMm: 100, topMm: 120 }, wrap: { mode: 'left', gapMm: 3 } } }, { select: { paragraph: 2 }, set: { lineSpacing: { type: '1/2' } } }]);
  const { before, reopened } = editMacro({ edits, q: macroString, emit });
  const at = s => before.indexOf(s);
  assert.ok(at('ResizeFrameMode(1)') > 0 && at('ResizeFrame(50,40)') === at('ResizeFrameMode(1)') + 1 && at('MoveFrame(1,100,120)') === at('MoveFrameMode()') + 1);
  assert.ok(before.includes('FrameAlignment(,,,,,,,3,3,,1)') && before.includes('ParagraphAttribute(,,,,,,,3)'));
  assert.ok(before.includes('SelectFrameID(1)') && before.some(s => s.includes('%efcheck=%efp(')), 'a missing frame raises an error');
  assert.equal(before.filter(s => s === 'try').length, before.filter(s => s === 'end try').length);
  assert.ok(before.some(s => s.startsWith('%result.LinePrint("edit.0.before.id=')) && before.some(s => s.startsWith('%result.LinePrint("edit.0.after.position.3=')));
  assert.ok(reopened.some(s => s.startsWith('%result.LinePrint("edit.1.reopened.lineSpacingMm=')));
  assert.ok(before.includes('for %efid = 1 to 30') && reopened.includes('for %efid = 1 to 30'));
  assert.ok([...before, ...reopened].every(s => !/[^\x00-\x7f]/.test(s)));
});

// The readback of one frame edit (wrap left) and one paragraph edit (1/2) as the macro prints it.
function meta({ after = 3, reopened = 3, error = null, other = '2' } = {}) {
  const out = {}, frame = (label, wrap, top = '50.72') => { Object.assign(out, { [`${label}.id`]: '1', [`${label}.name`]: 'frame-a' });
    ['1', '60', top, '30', '23.68'].forEach((v, n) => { out[`${label}.position.${n}`] = v; }); ['1', '1', '60', '1', '50.72', '0', '0', String(wrap), '2', '0', '1'].forEach((v, n) => { out[`${label}.alignment.${n}`] = v; }); };
  frame('edit.0.before', 2); if (error) out['edit.0.error'] = error; else { frame('edit.0.after', after); out['edit.0.applied'] = '1'; } frame('edit.0.reopened', reopened);
  const para = (label, type, mm) => { ['', '', '', ''].forEach((v, n) => { out[`${label}.paragraph.${n}`] = n === 0 ? type : v; }); Object.assign(out, { [`${label}.lineSpacingMm`]: mm, [`${label}.page`]: '1', [`${label}.text`]: '丙いうえお' }); };
  para('edit.1.before', '', '5.92'); para('edit.1.after', '3', '2.96'); out['edit.1.applied'] = '1'; para('edit.1.reopened', '3', '2.96');
  const row = (wrap, top) => ['frame-a', '1', '60', top, '30', '23.68', '1', '1', '60', '1', '50.72', '0', '0', String(wrap), '2', '0', '1'].join('|');
  Object.assign(out, { 'frames.before.1': row(2, '50.72'), 'frames.reopened.1': row(3, '50.72'), 'frames.before.2': row(2, '80'), 'frames.reopened.2': row(other, '80') });
  return out;
}
const edits = normalizeEdits([{ select: { frameId: 1 }, set: { wrap: { mode: 'left' } } }, { select: { paragraph: 2 }, set: { lineSpacing: { type: '1/2' } } }]);

test('CR-024: records show what changed, check the requested values and their survival, and list side effects', () => {
  const ok = editRecords(meta(), edits);
  assert.equal(ok.passed, true); assert.deepEqual(ok.edits.map(e => e.status), ['applied', 'applied']);
  assert.deepEqual(ok.edits[0].changed, { 'alignment.文字配置': [2, 3] });
  assert.deepEqual(ok.edits[1].changed, { 'paragraph.改行幅種類': ['', 3], lineSpacingMm: [5.92, 2.96] });
  assert.deepEqual(ok.sideEffects, []);
  assert.equal(POSITION.length, 5); assert.equal(ALIGNMENT.length, 11);
  const lost = editRecords(meta({ reopened: 2 }), edits);
  assert.deepEqual(lost.edits[0].differences.map(d => d.field), ['reopened']);
  const missed = editRecords(meta({ after: 4, reopened: 4 }), edits);
  assert.deepEqual(missed.edits[0].differences.map(d => [d.field, d.expected, d.actual]), [['wrap.mode', 3, 4]]);
  const failed = editRecords(meta({ error: 'データ型が不正です。' }), edits);
  assert.deepEqual(failed.edits[0].differences.map(d => d.field), ['applied']);
  const side = editRecords(meta({ other: '5' }), edits);
  assert.deepEqual(side.sideEffects, [{ frameId: 2, changed: { 'alignment.文字配置': [2, 5] } }]);
});

async function scratch(t) { const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ichitaro-edits-test-')); t.after(() => fs.rm(dir, { recursive: true, force: true })); return dir; }

test('CR-024: the Resave Catalog passes edits, sets EDIT_FAILED or EDIT_MISMATCH, and deletes the files of a private catalog', async t => {
  const dir = await scratch(t), inbox = path.join(dir, 'inbox');
  await fs.mkdir(path.join(inbox, 'inputs'), { recursive: true });
  const documents = [];
  for (const id of ['doc-ok', 'doc-fail', 'doc-miss']) {
    const bytes = Buffer.concat([CFB_SIGNATURE, Buffer.from(' ' + id)]); await fs.writeFile(path.join(inbox, 'inputs', `${id}.jtd`), bytes);
    documents.push({ id, file: `inputs/${id}.jtd`, sha256: sha256(bytes), edits: [{ select: { frameId: 1 }, set: { wrap: { mode: 'left' } } }, { select: { paragraph: 2 }, set: { lineSpacing: { type: '1/2' } } }], pdf: id === 'doc-ok' });
  }
  const catalog = { schemaVersion: 1, kind: 'resave-jtd', id: 'edits-r1', private: true, documents };
  validateResaveCatalog(catalog);
  assert.throws(() => validateResaveCatalog({ ...catalog, documents: [{ ...documents[0], edits: [{ select: { frameId: 1, paragraph: 1 }, set: { layer: 'back' } }] }] }), /documents\[0\]\.edits\[0\]: select exactly one/);
  const calls = [];
  const adapter = { async waitForExit() { return 0; },
    async resaveJtd({ jtd, output, workDir, edits: given }) {
      calls.push(given); const id = path.basename(output, '.jtd'), before = sha256(await fs.readFile(jtd));
      await fs.mkdir(workDir); await fs.writeFile(path.join(workDir, 'runner.txt'), 'fake'); await fs.writeFile(path.join(workDir, 'result.txt'), 'fake');
      const bytes = Buffer.concat([CFB_SIGNATURE, Buffer.from(' resaved ' + id)]); await fs.writeFile(output, bytes, { flag: 'wx' });
      const m = id === 'doc-fail' ? meta({ error: 'データ型が不正です。' }) : id === 'doc-miss' ? meta({ after: 4, reopened: 4 }) : meta();
      return { path: output, bytes: bytes.length, sha256: sha256(bytes), jtdSha256: before, jtdSha256AfterClose: before, jtdUnchanged: true, durationMs: 5, exitWaitMs: 1, savedPath: output,
        documentInformation: { open: { title: '秘密の題' }, saved: {}, changed: [] }, sheets: 1, documentMacros: 0, edits: editRecords(m, given) };
    },
    async exportPdf({ jtd, pdf, workDir }) { await fs.mkdir(workDir); await fs.writeFile(pdf, '%PDF-1.5\n%%EOF\n'); const h = sha256(await fs.readFile(jtd)); return { path: pdf, bytes: 1, sha256: 'x', pages: 1, jtdSha256: h, jtdSha256AfterClose: h, jtdUnchanged: true, durationMs: 1, sheets: 1, documentMacros: 0 }; } };
  const out = path.join(dir, 'out');
  const summary = await runResaveCatalog(catalog, inbox, out, { adapter });
  assert.deepEqual(calls[0], edits);
  assert.deepEqual(summary.results.map(r => [r.documentId, r.outcome, r.reasonCode]), [['doc-ok', 'RESAVED', 'VERIFIED'], ['doc-fail', 'EDIT_FAILED', 'MACRO_ERROR'], ['doc-miss', 'EDIT_MISMATCH', 'NOT_VERIFIED']]);
  assert.equal(RESAVE_OUTCOMES.EDIT_FAILED, 'MACRO_ERROR');
  const ok = summary.results[0];
  assert.equal(ok.private, true); assert.equal(ok.resave.path, null); assert.equal(ok.pdf.path, null); assert.equal(ok.documentInformation, null); assert.deepEqual(ok.macro, []);
  assert.match(ok.resave.sha256, /^[0-9a-f]{64}$/);
  assert.deepEqual(ok.edits.edits[1].before.text, { characters: 5 });
  assert.deepEqual((await fs.readdir(path.join(out, 'jtd'))), []); assert.deepEqual((await fs.readdir(path.join(out, 'resave'))), []); assert.deepEqual((await fs.readdir(path.join(out, 'pdf'))), []);
  assert.equal(JSON.stringify(summary).includes('秘密の題'), false);
});
