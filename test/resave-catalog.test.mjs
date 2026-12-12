import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { MacroAdapter, DOCUMENT_INFORMATION, documentInformation } from '../src/adapters/macro.mjs';
import { CFB_SIGNATURE } from '../src/cfb.mjs';
import { RESAVE_OUTCOMES, runResaveCatalog, validateResaveCatalog } from '../src/resave-catalog.mjs';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const readJson = async file => JSON.parse(await fs.readFile(file, 'utf8'));
const utf16 = value => Buffer.from('﻿' + value, 'utf16le');
const jtdBytes = name => Buffer.concat([CFB_SIGNATURE, Buffer.from(` fake JTD ${name}`)]);

async function scratch(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ichitaro-resave-test-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}
const catalogOf = (documents, id = 'existing-resave') => ({ schemaVersion: 1, kind: 'resave-jtd', id, documents });
async function inputsOf(dir, names) {
  await fs.mkdir(path.join(dir, 'inputs'), { recursive: true });
  const documents = [];
  for (const name of names) {
    const bytes = jtdBytes(name);
    await fs.writeFile(path.join(dir, 'inputs', `${name}.jtd`), bytes);
    documents.push({ id: `doc-${name}`, file: `inputs/${name}.jtd`, sha256: sha256(bytes) });
  }
  return documents;
}

test('Resave Catalog validation: schema, pdf flag, unique ids and files, and the CLI dispatch', async t => {
  const doc = (id, extra = {}) => ({ id, file: `inputs/${id}.jtd`, sha256: 'a'.repeat(64), ...extra });
  assert.deepEqual(validateResaveCatalog(catalogOf([doc('a1'), doc('b2', { pdf: true })])), { ok: true, schemaVersion: 1, kind: 'resave-jtd', catalogId: 'existing-resave', documentCount: 2, pdfCount: 1, capabilities: ['resave-jtd'] });
  for (const [documents, pattern] of [
    [[doc('a1'), doc('a1')], /duplicate or reserved document id/],
    [[doc('a1'), { ...doc('b2'), file: 'inputs/A1.JTD' }], /duplicate file/],
    [[doc('a1', { pdf: 'yes' })], /pdf/],
    [[doc('a1', { title: 'x' })], /unknown field/],
    [[], /array length 0 is outside 1\.\.1000/],
  ]) assert.throws(() => validateResaveCatalog(catalogOf(documents)), pattern);
  assert.throws(() => validateResaveCatalog({ ...catalogOf([doc('a1')]), kind: 'pdf-from-jtd' }), /must equal/);
  const dir = await scratch(t);
  await fs.writeFile(path.join(dir, 'resave.json'), JSON.stringify(catalogOf([doc('a1')])));
  const cli = spawnSync(process.execPath, ['bin/ichitaro.mjs', 'validate', path.join(dir, 'resave.json')], { encoding: 'utf8' });
  assert.equal(cli.status, 0, cli.stdout);
  assert.equal(JSON.parse(cli.stdout).kind, 'resave-jtd');
  const compile = spawnSync(process.execPath, ['bin/ichitaro.mjs', 'compile', path.join(dir, 'resave.json'), path.join(dir, 'out')], { encoding: 'utf8' });
  assert.notEqual(compile.status, 0);
  assert.match(compile.stdout + compile.stderr, /ichitaro-resave\.mjs/);
  assert.equal(spawnSync(process.execPath, ['bin/ichitaro-resave.mjs', path.join(dir, 'resave.json')], { encoding: 'utf8' }).status, 2);
});

test('document information: items by name, a failed read, and the items the save changed', () => {
  const lines = label => Object.fromEntries(DOCUMENT_INFORMATION.map((name, i) => [`${label}.${i + 1}`, name === 'revisions' ? (label === 'open' ? '4' : '5') : name === 'fileName' ? `${label}.jtd` : `v-${name}`]));
  const both = documentInformation({ ...lines('open'), ...lines('saved') });
  assert.equal(both.open.revisions, '4'); assert.equal(both.saved.revisions, '5');
  assert.deepEqual(both.changed, ['revisions']); // fileName and folder name the file and are not compared
  const failed = documentInformation({ ...lines('open'), 'saved.error': 'fake failure' });
  assert.equal(failed.saved, null); assert.equal(failed.savedError, 'fake failure'); assert.equal(failed.changed, null);
});

// A launch that plays Ichitaro for resaveJtd: it reads the nonce and the output path
// from runner.txt, writes the resaved JTD and the UTF-16 result, then the marker.
function resaveLaunch({ status = 'ok', phase = null, write = true, touch = null, never = false } = {}) {
  const seen = [];
  const launch = async (_exe, macroPath) => {
    const source = await fs.readFile(macroPath, 'ascii');
    seen.push(source);
    if (never) return { pid: 1 };
    const dir = path.dirname(macroPath), nonce = /nonce=([0-9a-f-]{36})/.exec(source)[1];
    const output = /^SaveDocument\("(.*?)",,,0\)$/m.exec(source)[1];
    if (write) await fs.writeFile(output, Buffer.concat([CFB_SIGNATURE, Buffer.from(' resaved')]));
    if (touch) await fs.appendFile(touch, 'changed');
    const info = (label, revisions) => DOCUMENT_INFORMATION.map((name, i) => `${label}.${i + 1}=${name === 'revisions' ? revisions : name === 'lastAuthor' ? (label === 'open' ? 'someone' : 'user') : `v-${name}`}`);
    const lines = [`nonce=${nonce}`, ...info('open', '4'), `savedPath=${output}`, ...(status === 'ok' || phase === 'close' ? [...info('saved', '5'), 'sheets=1', 'documentMacros=0'] : []),
      ...(status === 'ok' ? ['status=ok'] : ['status=error', `errorPhase=${phase}`, 'errorMessage=fake failure'])];
    await fs.writeFile(path.join(dir, 'result.txt'), utf16(lines.join('\r\n') + '\r\n'));
    await fs.writeFile(path.join(dir, 'done.txt'), nonce);
    return { pid: 1 };
  };
  return { launch, seen };
}

test('resaveJtd turns off warnings, saves format 0 keeping the title and password, reads the document information and reports coded outcomes', async t => {
  const dir = await scratch(t), exe = path.join(dir, 'fake.exe'), jtd = path.join(dir, 'a.jtd');
  await fs.writeFile(exe, 'fake'); await fs.writeFile(jtd, jtdBytes('a'));
  const lockPath = path.join(dir, 'runner.lock');
  const run = async (name, options) => {
    const fake = resaveLaunch(options);
    const adapter = new MacroAdapter({ exe, lockPath, launch: fake.launch, timeoutMs: 1000 });
    try { return { value: await adapter.resaveJtd({ jtd, output: path.join(dir, `${name}.jtd`), workDir: path.join(dir, name) }), adapter, fake }; }
    catch (error) { return { error, adapter, fake }; }
  };
  const ok = await run('ok', {});
  assert.equal(ok.value.warningMode, 0); assert.equal(ok.value.jtdUnchanged, true); assert.equal(ok.value.jtdSha256, sha256(jtdBytes('a')));
  assert.equal(ok.value.sheets, 1); assert.equal(ok.value.documentMacros, 0);
  assert.deepEqual(ok.value.documentInformation.changed, ['lastAuthor', 'revisions']);
  assert.equal(ok.value.savedPath, path.join(dir, 'ok.jtd'));
  const source = ok.fake.seen[0];
  const at = text => source.indexOf(text);
  assert.ok(at('WarningMode(0)') >= 0 && at('WarningMode(0)') < at('OpenDocumentFile('));
  // The title and password are left out (the document keeps its own); format 0 is the normal save.
  assert.ok(source.split('\r\n').some(line => /^SaveDocument\(".*",,,0\)$/.test(line)));
  assert.ok(at('OpenDocumentFile(') < at('GetDocumentInformation()') && at('SaveDocument(') < at('GetSheetCount()') && at('CountMacros(2)') < at('%doc.Close(3)'));
  assert.equal(source.split('GetDocumentInformation()').length - 1, 2);
  const open = await run('open', { status: 'error', phase: 'open', write: false });
  assert.equal(open.error.code, 'ERR_MACRO_EXECUTION'); assert.equal(open.error.details.errorPhase, 'open'); assert.equal(open.error.resave, null); assert.equal(open.adapter.uncertain, false);
  const close = await run('close', { status: 'error', phase: 'close' });
  assert.equal(close.error.details.errorPhase, 'close'); assert.ok(close.error.resave.sha256); assert.equal(close.error.documentInformation.saved.revisions, '5');
  const missing = await run('missing', { write: false });
  assert.equal(missing.error.code, 'ERR_RESAVE_NOT_WRITTEN');
  const changed = await run('changed', { touch: jtd });
  assert.equal(changed.error.code, 'ERR_RESAVE_JTD_CHANGED'); assert.notEqual(changed.error.jtdSha256AfterClose, changed.error.jtdSha256); assert.ok(changed.error.resave.sha256);
  await assert.rejects(fs.access(lockPath)); // every completed resave released the lock
  assert.match((await run('ok', {})).error.message, /Refusing to overwrite a JTD/); // never overwrites a resaved JTD
  const timeout = await run('timeout', { never: true });
  assert.equal(timeout.error.code, 'ERR_MACRO_TIMEOUT'); assert.equal(timeout.adapter.uncertain, true);
  await fs.access(lockPath); // an unknown outcome keeps the lock for a person to inspect
});

// An adapter that plays the two runs: resaveJtd writes the resaved JTD unless the
// document is in openFail, and exportPdf fails for the documents in pdfFail or times
// out for timeout.
function fakeAdapter({ openFail = [], pdfFail = [], timeout = null } = {}) {
  const calls = [];
  return { calls,
    async resaveJtd({ jtd, output, workDir }) {
      const id = path.basename(output, '.jtd'), before = sha256(await fs.readFile(jtd));
      calls.push(['resave', id]);
      await fs.mkdir(workDir); await fs.writeFile(path.join(workDir, 'runner.txt'), 'fake'); await fs.writeFile(path.join(workDir, 'result.txt'), 'fake');
      if (id === timeout) throw Object.assign(new Error('Resave timed out; inspect the application before recovery.'), { code: 'ERR_MACRO_TIMEOUT' });
      if (openFail.includes(id)) throw Object.assign(new Error('fake open failure'), { code: 'ERR_MACRO_EXECUTION', details: { errorPhase: 'open' }, resave: null, jtdSha256: before, jtdSha256AfterClose: before });
      const bytes = Buffer.concat([CFB_SIGNATURE, Buffer.from(' resaved ' + id)]);
      await fs.writeFile(output, bytes, { flag: 'wx' });
      return { path: output, bytes: bytes.length, sha256: sha256(bytes), jtdSha256: before, jtdSha256AfterClose: before, jtdUnchanged: true, durationMs: 5, exitWaitMs: 1,
        savedPath: output, documentInformation: { open: { revisions: '1' }, saved: { revisions: '2' }, changed: ['revisions'] }, sheets: 1, documentMacros: 0 };
    },
    async exportPdf({ jtd, pdf, workDir }) {
      const id = path.basename(pdf, '.pdf'), before = sha256(await fs.readFile(jtd));
      calls.push(['pdf', id, path.basename(path.dirname(jtd))]);
      await fs.mkdir(workDir); await fs.writeFile(path.join(workDir, 'runner.txt'), 'fake pdf');
      if (pdfFail.includes(id)) throw Object.assign(new Error('fake pdf failure'), { code: 'ERR_MACRO_EXECUTION', details: { errorPhase: 'pdf' }, jtdSha256: before, jtdSha256AfterClose: before });
      const bytes = Buffer.from('%PDF-1.7 fake');
      await fs.writeFile(pdf, bytes);
      return { path: pdf, bytes: bytes.length, sha256: sha256(bytes), pages: 1, jtdSha256: before, jtdSha256AfterClose: before, jtdUnchanged: true, sheets: 1, documentMacros: 0, sheetPdfs: [], durationMs: 3, exitWaitMs: 1, macro: {} };
    } };
}

test('runResaveCatalog: resave, PDF of the resaved JTD, input checks, a PDF failure that continues, the copy keeps the file time', async t => {
  const dir = await scratch(t);
  const documents = await inputsOf(dir, ['a', 'b', 'c', 'd', 'e']);
  documents[1].pdf = true; documents[3].pdf = true;
  documents[2].sha256 = 'f'.repeat(64); // INPUT_MISMATCH: Ichitaro is not started
  await fs.utimes(path.join(dir, 'inputs', 'a.jtd'), new Date('2020-01-02T03:04:05Z'), new Date('2020-01-02T03:04:05Z'));
  const adapter = fakeAdapter({ openFail: ['doc-e'], pdfFail: ['doc-d'] });
  const summary = await runResaveCatalog(catalogOf(documents), dir, path.join(dir, 'out'), { adapter });
  const by = Object.fromEntries(summary.results.map(result => [result.documentId, result]));
  assert.deepEqual(summary.results.map(result => [result.outcome, result.pdfOutcome, result.reasonCode]),
    [['RESAVED', null, 'VERIFIED'], ['RESAVED', 'PDF_SAVED', 'VERIFIED'], ['INPUT_MISMATCH', null, 'NOT_VERIFIED'], ['RESAVED', 'PDF_FAILED', 'MACRO_ERROR'], ['OPEN_FAILED', null, 'MACRO_ERROR']]);
  assert.equal(summary.ok, false); assert.equal(summary.stopped, null);
  assert.deepEqual(summary.counts, { VERIFIED: 2, NOT_VERIFIED: 1, MACRO_ERROR: 2 });
  assert.deepEqual(summary.pdfOutcomeCounts, { PDF_SAVED: 1, PDF_FAILED: 1 });
  // The PDF is made from the resaved JTD, after its resave, and only when asked.
  assert.deepEqual(adapter.calls, [['resave', 'doc-a'], ['resave', 'doc-b'], ['pdf', 'doc-b', 'resave'], ['resave', 'doc-d'], ['pdf', 'doc-d', 'resave'], ['resave', 'doc-e']]);
  assert.equal(by['doc-a'].jtd.modifiedAt, '2020-01-02T03:04:05.000Z');
  assert.equal((await fs.stat(path.join(dir, 'out', 'jtd', 'doc-a.jtd'))).mtime.toISOString(), '2020-01-02T03:04:05.000Z');
  assert.equal(by['doc-a'].jtd.unchanged, true); assert.deepEqual(by['doc-a'].documentInformation.changed, ['revisions']);
  assert.deepEqual(by['doc-a'].macro.map(file => file.kind), ['resave-source', 'resave-result']);
  assert.ok(by['doc-b'].pdf.sha256); assert.equal(by['doc-b'].resave.sha256AfterPdf, by['doc-b'].resave.sha256);
  assert.deepEqual(by['doc-b'].macro.map(file => file.kind), ['resave-source', 'resave-result', 'macro-source']);
  assert.equal(by['doc-d'].pdfError.phase, 'pdf'); assert.ok(by['doc-d'].resave.sha256); // the resaved JTD is kept
  assert.equal(by['doc-e'].resave, null); assert.equal(by['doc-e'].error.phase, 'open');
  assert.equal(RESAVE_OUTCOMES[by['doc-e'].outcome], 'MACRO_ERROR');
  const written = await readJson(path.join(dir, 'out', 'execution-results.json'));
  assert.equal(written.kind, 'resave-jtd');
  // The submitted JTDs are not changed.
  for (const document of documents.filter(item => item.id !== 'doc-c')) assert.equal(sha256(await fs.readFile(path.join(dir, document.file))), document.sha256);
  // The package hands back the resaved JTDs, the PDFs and the macros; not the submitted JTDs.
  const packaged = spawnSync(process.execPath, ['bin/ichitaro-package.mjs', path.join(dir, 'out'), path.join(dir, 'package')], { encoding: 'utf8' });
  assert.equal(packaged.status, 0, packaged.stderr);
  const manifest = await readJson(path.join(dir, 'package', 'package-manifest.json'));
  assert.equal(manifest.kind, 'resave-jtd'); assert.deepEqual(manifest.runs, []);
  assert.deepEqual(manifest.files.filter(file => file.path.endsWith('.jtd')).map(file => file.path), ['documents/doc-a/resave.jtd', 'documents/doc-b/resave.jtd', 'documents/doc-d/resave.jtd']);
  const b = manifest.documents.find(item => item.documentId === 'doc-b');
  assert.deepEqual([b.outcome, b.pdfOutcome, b.resave.path, b.pdf.path], ['RESAVED', 'PDF_SAVED', 'documents/doc-b/resave.jtd', 'documents/doc-b/document.pdf']);
  assert.equal(b.jtd.modifiedAt, by['doc-b'].jtd.modifiedAt);
});

test('runResaveCatalog: a timeout stops the batch and a resumed run carries over the finished documents', async t => {
  const dir = await scratch(t);
  const documents = await inputsOf(dir, ['a', 'b', 'c']);
  const first = await runResaveCatalog(catalogOf(documents), dir, path.join(dir, 'out-1'), { adapter: fakeAdapter({ timeout: 'doc-b' }), windows: () => ['dialog text'] });
  assert.deepEqual(first.stopped, { documentId: 'doc-b', step: 'resave', outcome: 'TIMEOUT_UNKNOWN_OUTCOME', message: 'Resave timed out; inspect the application before recovery.' });
  assert.equal(first.results.length, 2); assert.deepEqual(first.results[1].windows, ['dialog text']);
  const adapter = fakeAdapter();
  const second = await runResaveCatalog(catalogOf(documents), dir, path.join(dir, 'out-2'), { adapter, resume: first });
  assert.deepEqual(adapter.calls, [['resave', 'doc-b'], ['resave', 'doc-c']]);
  assert.equal(second.ok, true); assert.deepEqual(second.results[0].carriedOver, { fromAttempt: 1 });
  assert.deepEqual(second.resumed, { attempt: 2, carriedOver: 1, previousStopped: first.stopped });
  await assert.rejects(runResaveCatalog(catalogOf(documents, 'other'), dir, path.join(dir, 'out-3'), { adapter, resume: first }), { code: 'ERR_RESUME_MISMATCH' });
});
