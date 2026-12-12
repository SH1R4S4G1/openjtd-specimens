import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import zlib from 'node:zlib';
import { MacroAdapter } from '../src/adapters/macro.mjs';
import { CFB_SIGNATURE } from '../src/cfb.mjs';
import { REFERENCE_KINDS, normalizeReferences, referenceMacro, referenceRecords, sniff, imageSize, zipMimetype } from '../src/references.mjs';
import { compileCatalog, writeCompilation } from '../src/sample-catalog.mjs';
import { runPdfCatalog, validatePdfCatalog, PDF_OUTCOMES } from '../src/pdf-catalog.mjs';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const utf16 = value => Buffer.from('\uFEFF' + value, 'utf16le');
const fail = (where, message) => { throw new Error(`${where}: ${message}`); };
async function scratch(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ichitaro-references-test-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}
const png = (width, height) => { const b = Buffer.alloc(33); Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(b); b.writeUInt32BE(width, 16); b.writeUInt32BE(height, 20); return b; };
const gif = (width, height) => { const b = Buffer.alloc(13); b.write('GIF89a', 0, 'latin1'); b.writeUInt16LE(width, 6); b.writeUInt16LE(height, 8); return b; };
const jpeg = (width, height) => { const b = Buffer.from('ffd8ffe000104a46494600010100000100010000ffc0001108000000000301220002110103110100', 'hex'); b.writeUInt16BE(height, 25); b.writeUInt16BE(width, 27); return b; };
// A zip with a central directory; entries [name, content, deflate?] in this order.
const zip = entries => {
  const locals = [], centrals = []; let offset = 0;
  for (const [name, content, deflate] of entries) {
    const raw = Buffer.from(content, 'latin1'), data = deflate ? zlib.deflateRawSync(raw) : raw, nameBytes = Buffer.from(name, 'latin1');
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(deflate ? 8 : 0, 8);
    local.writeUInt32LE(data.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(deflate ? 8 : 0, 10);
    central.writeUInt32LE(data.length, 20); central.writeUInt32LE(raw.length, 24); central.writeUInt16LE(nameBytes.length, 28); central.writeUInt32LE(offset, 42);
    locals.push(local, nameBytes, data); centrals.push(central, nameBytes); offset += 30 + nameBytes.length + data.length;
  }
  const directory = Buffer.concat(centrals), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
};
// As Ichitaro writes it: Configurations2/ first, mimetype (stored) sixth.
const odt = () => zip([['Configurations2/', ''], ['content.xml', '<office:document-content/>', true], ['META-INF/', ''], ['META-INF/manifest.xml', '<manifest/>', true], ['meta.xml', '<meta/>', true], ['mimetype', 'application/vnd.oasis.opendocument.text'], ['styles.xml', '<styles/>', true]]);
const CONTENT = { 20: Buffer.from('{\\rtf1\\ansi word}'), 22: odt(), 15: Buffer.from('{\\rtf1\\ansi rtf}'), 16: Buffer.from('\uFEFF<HTML><BODY>x</BODY></HTML>'), 10: Buffer.from('\uFEFFtext'),
  70: Buffer.concat([CFB_SIGNATURE, Buffer.from(' ver7')]), 60: Buffer.from('444f430000000000ff', 'hex'), 50: Buffer.from('444f430000000000ff', 'hex'), 40: Buffer.from('444f430000000000ff', 'hex') };

// A fake Ichitaro that runs the reference macro: every SaveDocument writes CONTENT of its format
// (refused: formats listed in refuse), every SaveAsImageHTML makes its folder with `pages` pages.
function referenceLaunch({ refuse = {}, pages = 2, touch = null, status = 'ok' } = {}) {
  const seen = [];
  const launch = async (_exe, macroPath) => {
    const source = await fs.readFile(macroPath, 'ascii'); seen.push(source);
    const nonce = /nonce=([0-9a-f-]{36})/.exec(source)[1], lines = [`nonce=${nonce}`];
    let kind = null;
    for (const line of source.split('\r\n')) {
      const phase = /^%phase="([a-z0-9-]+)"$/.exec(line); if (phase) kind = phase[1];
      const save = /^SaveDocument\("([^"]+)","","",(\d+)/.exec(line);
      if (save) { if (refuse[save[2]]) lines.push(`${kind}.error=${refuse[save[2]]}`); else { await fs.writeFile(save[1], CONTENT[save[2]]); lines.push(`${kind}.saved=1`); } }
      const image = /^%ok=SaveAsImageHTML\("([^"]+)","",(\d+),0,1,(\d),"UTF-8",,0\)$/.exec(line);
      if (image) {
        await fs.mkdir(image[1]);
        const scale = Number(image[2]) / 100, [make, ext] = { 3: [png, 'png'], 2: [jpeg, 'jpg'], 1: [gif, 'gif'] }[image[3]];
        for (let p = 1; p <= pages; p++) { await fs.writeFile(path.join(image[1], `page00${p}.${ext}`), make(Math.round(794 * scale), Math.round(1123 * scale))); await fs.writeFile(path.join(image[1], `page00${p}.htm`), '<HTML></HTML>'); }
        lines.push(`${kind}.return=TRUE`, `${kind}.saved=1`);
      }
    }
    if (touch) await fs.appendFile(touch, 'changed');
    lines.push(status === 'ok' ? 'status=ok' : 'status=error');
    await fs.writeFile(path.join(path.dirname(macroPath), 'result.txt'), utf16(lines.join('\r\n') + '\r\n'));
    await fs.writeFile(path.join(path.dirname(macroPath), 'done.txt'), nonce);
    return { pid: 1 };
  };
  return { launch, seen };
}

test('CR-023: references normalize to kinds with page-image defaults and refuse unknown, repeated and misplaced options', () => {
  assert.deepEqual(normalizeReferences(['word', 'page-images', 'jtd-ver7'], fail), [{ kind: 'word' }, { kind: 'page-images', scalePercent: 100, format: 'png' }, { kind: 'jtd-ver7' }]);
  assert.deepEqual(normalizeReferences([{ kind: 'page-images', scalePercent: 200, format: 'jpeg' }], fail), [{ kind: 'page-images', scalePercent: 200, format: 'jpeg' }]);
  assert.throws(() => normalizeReferences(['docx'], fail), /unknown reference "docx"; supported: word, odt/);
  assert.throws(() => normalizeReferences(['page-images', { kind: 'page-images', scalePercent: 50 }], fail), /references\[1\]: reference page-images is asked for twice/);
  assert.throws(() => normalizeReferences([{ kind: 'odt', scalePercent: 50 }], fail), /only page-images takes options/);
  assert.throws(() => normalizeReferences([{ kind: 'page-images', scalePercent: 401 }], fail), /scalePercent must be an integer 25\.\.400/);
});

test('CR-023: the macro opens the JTD again for every reference and writes each into its own folder, each step in its own try', () => {
  const literal = value => `"${value}"`;
  const lines = referenceMacro({ jtd: 'C:\\w\\a.jtd', directory: 'C:\\w\\refs', references: normalizeReferences(['word', 'text-utf8', { kind: 'page-images', scalePercent: 150, format: 'gif' }, 'jtd-ver4'], fail), literal });
  assert.equal(lines.filter(line => line === 'OpenDocumentFile("C:\\w\\a.jtd")').length, 4);
  assert.equal(lines.filter(line => line === 'WarningMode(0)').length, 4);
  assert.equal(lines.filter(line => line === '%doc.Close(3)').length, 4);
  assert.ok(lines.includes('SaveDocument("C:\\w\\refs\\word\\document.doc","","",20)'));
  assert.ok(lines.includes('SaveDocument("C:\\w\\refs\\text-utf8\\document.txt","","",10,,,,,,"UTF8")'));
  assert.ok(lines.includes('%ok=SaveAsImageHTML("C:\\w\\refs\\page-images","",150,0,1,1,"UTF-8",,0)'));
  assert.ok(lines.includes('SaveDocument("C:\\w\\refs\\jtd-ver4\\document.jsw","","",40)'));
  // Every exception part has its case else (Ichitaro refuses a nested try without one).
  assert.equal(lines.filter(line => line === 'exception').length, lines.filter(line => line === 'case else').length);
  assert.equal(lines.filter(line => line === 'try').length, 8);
  assert.ok(lines.every(line => !/[^\x00-\x7f]/.test(line)));
  for (const definition of Object.values(REFERENCE_KINDS)) if (!definition.image) assert.match(definition.file, /^document\.[a-z]+$/);
});

test('CR-023: first bytes and image sizes are read from the files', () => {
  assert.equal(sniff(CONTENT[20]), 'rtf'); assert.equal(sniff(odt()), 'odt');
  // The mimetype entry is found wherever it is, stored or deflated; another zip is just a zip.
  assert.equal(zipMimetype(zip([['a.txt', 'x'], ['mimetype', 'application/vnd.oasis.opendocument.text', true]])), 'application/vnd.oasis.opendocument.text');
  assert.equal(sniff(zip([['word/document.xml', '<w/>', true]])), 'zip'); assert.equal(zipMimetype(Buffer.from('PK broken')), null); assert.equal(sniff(CONTENT[16]), 'html'); assert.equal(sniff(CONTENT[10]), 'text');
  assert.equal(sniff(CONTENT[70]), 'cfb'); assert.equal(sniff(CONTENT[60]), 'doc'); assert.equal(sniff(Buffer.alloc(0)), 'empty');
  assert.deepEqual(imageSize(png(794, 1123)), { widthPx: 794, heightPx: 1123 });
  assert.deepEqual(imageSize(gif(198, 281)), { widthPx: 198, heightPx: 281 });
  assert.deepEqual(imageSize(jpeg(1587, 2245)), { widthPx: 1587, heightPx: 2245 });
  assert.equal(imageSize(Buffer.from('not an image')), null);
});

test('CR-023: records say saved or failed per reference, with hashes, content and the resolution of page images', async t => {
  const dir = await scratch(t);
  const references = normalizeReferences(['odt', 'rtf', 'jtd-ver6', 'page-images'], fail);
  await fs.mkdir(path.join(dir, 'odt')); await fs.writeFile(path.join(dir, 'odt', 'document.odt'), odt());
  await fs.mkdir(path.join(dir, 'rtf')); await fs.writeFile(path.join(dir, 'rtf', 'document.rtf'), Buffer.from('plain words'));
  await fs.mkdir(path.join(dir, 'jtd-ver6'));
  await fs.mkdir(path.join(dir, 'page-images')); await fs.writeFile(path.join(dir, 'page-images', 'page001.png'), png(794, 1123)); await fs.writeFile(path.join(dir, 'page-images', 'page001.htm'), '<HTML></HTML>');
  const meta = { 'odt.saved': '1', 'rtf.saved': '1', 'jtd-ver6.error': '固定枠または余白配置可能な行付き枠があるため、指定した形式では保存できません。', 'page-images.return': 'TRUE', 'page-images.saved': '1' };
  const [o, r, v, p] = await referenceRecords(meta, dir, references);
  assert.deepEqual([o.status, o.content, o.files.map(file => file.path)], ['saved', 'odt', ['odt/document.odt']]);
  assert.equal(o.files[0].sha256, sha256(odt()));
  assert.deepEqual([r.status, r.message], ['failed', 'document.rtf holds text, not rtf.']);
  assert.deepEqual([v.status, v.files], ['failed', []]); assert.match(v.message, /固定枠/);
  assert.deepEqual([p.status, p.dpi, p.files.map(file => file.path)], ['saved', 96, ['page-images/page001.htm', 'page-images/page001.png']]);
  assert.deepEqual(p.pages, [{ page: 1, path: 'page-images/page001.png', widthPx: 794, heightPx: 1123, content: 'png', paperMm: { width: 210.1, height: 297.1 } }]);
  const [none] = await referenceRecords({ 'page-images.return': 'FALSE', 'page-images.saved': '1' }, path.join(dir, 'absent'), normalizeReferences(['page-images'], fail));
  assert.deepEqual([none.status, none.message], ['failed', 'SaveAsImageHTML returned FALSE.']);
});

test('CR-023: exportReferences writes every reference in one run, keeps the JTD unchanged and records a refused export', async t => {
  const dir = await scratch(t), exe = path.join(dir, 'fake.exe'), jtd = path.join(dir, 'a.jtd');
  await fs.writeFile(exe, 'fake'); await fs.writeFile(jtd, Buffer.concat([CFB_SIGNATURE, Buffer.from(' jtd')]));
  const fake = referenceLaunch({ refuse: { 40: '固定枠または余白配置可能な行付き枠があるため、指定した形式では保存できません。' } });
  const adapter = new MacroAdapter({ exe, lockPath: path.join(dir, 'runner.lock'), launch: fake.launch, timeoutMs: 1000 });
  const value = await adapter.exportReferences({ jtd, directory: path.join(dir, 'refs'), references: ['word', 'odt', 'html', 'text-sjis', { kind: 'page-images', scalePercent: 200 }, 'jtd-ver7', 'jtd-ver4'], workDir: path.join(dir, 'refs.macro') });
  assert.equal(value.jtdUnchanged, true);
  assert.deepEqual(value.items.map(item => [item.kind, item.status]), [['word', 'saved'], ['odt', 'saved'], ['html', 'saved'], ['text-sjis', 'saved'], ['page-images', 'saved'], ['jtd-ver7', 'saved'], ['jtd-ver4', 'failed']]);
  assert.equal(value.items[0].content, 'rtf');
  assert.deepEqual(value.items[4].pages.map(page => [page.widthPx, page.heightPx, page.paperMm.width]), [[1588, 2246, 210.1], [1588, 2246, 210.1]]);
  assert.equal(value.items[4].dpi, 192);
  assert.match(fake.seen[0], /SaveDocument\(".*text-sjis\\document\.txt","","",10,,,,,,"ShiftJIS"\)/);
  await assert.rejects(fs.access(path.join(dir, 'runner.lock')));
  // A second run into the same folder is refused before Ichitaro starts.
  await assert.rejects(adapter.exportReferences({ jtd, directory: path.join(dir, 'refs'), references: ['odt'], workDir: path.join(dir, 'refs2.macro') }), /EEXIST/);
  await fs.rm(path.join(dir, 'runner.lock'), { force: true });
  // A JTD that changed during the run is an error that carries the records.
  const touched = new MacroAdapter({ exe, lockPath: path.join(dir, 'runner2.lock'), launch: referenceLaunch({ touch: jtd }).launch, timeoutMs: 1000 });
  const error = await touched.exportReferences({ jtd, directory: path.join(dir, 'refs3'), references: ['odt'], workDir: path.join(dir, 'refs3.macro') }).catch(caught => caught);
  assert.equal(error.code, 'ERR_REFERENCES_JTD_CHANGED'); assert.equal(error.references.items[0].status, 'saved');
});

const textSample = (id, extra = {}) => ({ id, title: id, purpose: 'reference exports', feature: 'plain-text', expected: [{ property: 'text', value: '本文の確かめ' }], document: { kind: 'text', text: '本文の確かめ' }, ...extra });
const catalogOf = samples => ({ schemaVersion: 1, id: 'references-r1', samples });

test('CR-023: a sample\'s references go on its job, not in its Recipe; samples without them compile as before', async t => {
  const plain = compileCatalog(catalogOf([textSample('plain')]));
  const asked = compileCatalog(catalogOf([textSample('asked', { references: ['odt', { kind: 'page-images', format: 'gif' }] })]));
  assert.equal('references' in plain.jobs[0], false);
  assert.deepEqual(asked.jobs[0].references, [{ kind: 'odt' }, { kind: 'page-images', scalePercent: 100, format: 'gif' }]);
  assert.equal(JSON.stringify(asked.jobs[0].recipe).replace(/asked/g, 'plain'), JSON.stringify(plain.jobs[0].recipe));
  assert.throws(() => compileCatalog(catalogOf([textSample('docx', { references: ['docx'] })])), /references\[0\]: unknown value "docx"; supported: word, odt, rtf, html/);
  assert.throws(() => compileCatalog(catalogOf([textSample('twice', { references: ['page-images', { kind: 'page-images', scalePercent: 50 }] })])), /twice: references\[1\]: reference page-images is asked for twice/);
  const dir = await scratch(t);
  const written = await writeCompilation(catalogOf([textSample('asked', { references: ['rtf'] })]), path.join(dir, 'compile'));
  const manifest = JSON.parse(await fs.readFile(written.manifestPath, 'utf8'));
  assert.deepEqual(manifest.jobs[0].references, [{ kind: 'rtf' }]);
});

test('CR-023: a PDF Catalog document\'s references run after its PDF; a refused one is REFERENCE_FAILED and the batch goes on', async t => {
  const dir = await scratch(t), inbox = path.join(dir, 'inbox');
  await fs.mkdir(path.join(inbox, 'inputs'), { recursive: true });
  const documents = [];
  for (const id of ['doc-a', 'doc-b']) {
    const bytes = Buffer.concat([CFB_SIGNATURE, Buffer.from(` ${id}`)]); await fs.writeFile(path.join(inbox, 'inputs', `${id}.jtd`), bytes);
    documents.push({ id, file: `inputs/${id}.jtd`, sha256: sha256(bytes), references: id === 'doc-a' ? ['odt', 'jtd-ver4'] : ['rtf'] });
  }
  const catalog = { schemaVersion: 1, kind: 'pdf-from-jtd', id: 'references-pdf', documents };
  validatePdfCatalog(catalog);
  assert.throws(() => validatePdfCatalog({ ...catalog, documents: [{ ...documents[0], references: ['odt', 'odt'] }] }), /items must be unique/);
  const calls = [];
  const adapter = { async waitForExit() { return 0; },
    async exportPdf(args) { await fs.mkdir(args.workDir); await fs.writeFile(args.pdf, '%PDF-1.5\n%%EOF\n'); const hash = sha256(await fs.readFile(args.jtd)); return { path: args.pdf, bytes: 1, sha256: 'x', pages: 1, jtdSha256: hash, jtdSha256AfterClose: hash, jtdUnchanged: true, durationMs: 1, sheets: 1, documentMacros: 0 }; },
    async exportReferences(args) {
      calls.push(args); const hash = sha256(await fs.readFile(args.jtd));
      const items = normalizeReferences(args.references, fail).map(({ kind }) => kind === 'jtd-ver4' ? { kind, status: 'failed', files: [], message: '固定枠があるため保存できません。' } : { kind, status: 'saved', files: [] });
      return { directory: args.directory, items, jtdSha256: hash, jtdSha256AfterClose: hash, jtdUnchanged: true };
    } };
  const summary = await runPdfCatalog(catalog, inbox, path.join(dir, 'out'), { adapter });
  assert.deepEqual(calls.map(call => [path.basename(call.jtd), path.relative(path.join(dir, 'out'), call.directory)]), [['doc-a.jtd', path.join('references', 'doc-a')], ['doc-b.jtd', path.join('references', 'doc-b')]]);
  assert.deepEqual(summary.results.map(result => [result.documentId, result.outcome, result.reasonCode]), [['doc-a', 'REFERENCE_FAILED', 'MACRO_ERROR'], ['doc-b', 'PDF_SAVED', 'VERIFIED']]);
  assert.equal(PDF_OUTCOMES.REFERENCE_FAILED, 'MACRO_ERROR');
  assert.match(summary.results[0].error.message, /jtd-ver4: 固定枠/);
  assert.equal(summary.ok, false);
  assert.equal(summary.results[1].jtd.unchanged, true);
});

test('CR-023: a wrong page-images object is reported at its place with the object branch\'s error', () => {
  const sample = textSample('bad', { references: [{ kind: 'page-images', scalePercent: 500 }] });
  assert.throws(() => compileCatalog(catalogOf([sample])), /\$\.samples\[0\]\.references\[0\]\.scalePercent: must be between 25 and 400 \(got 500\)/);
  sample.references = [{ kind: 'odt' }];
  assert.throws(() => compileCatalog(catalogOf([sample])), /\$\.samples\[0\]\.references\[0\]\.kind: must equal "page-images"/);
});
