import test from 'node:test';
import os from 'node:os';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { ichitaroBuild } from '../src/ichitaro-build.mjs';
import { summaryVersionString } from '../src/summary-version.mjs';
import { createRun, startSample, saveMacroEvidence, finalizeSample, verifyRun } from '../src/evidence.mjs';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
async function scratch(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ichitaro-version-test-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}
const powershell = (command, { env = {}, windowsHide = true } = {}) => spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], { encoding: 'utf8', windowsHide, env: { ...process.env, ...env } });
// The output code page of the console this process shares with its children (chcp shows the input one).
const codePage = () => powershell('[Console]::OutputEncoding.CodePage', { windowsHide: false }).stdout.trim();

// A small DLL with a Japanese product name stands in for taro36.exe, so the
// encoding is checked through the real PowerShell without an Ichitaro.
test('CR-012: VERSIONINFO reaches the record as UTF-8, with the strings and the fixed versions apart', { skip: process.platform !== 'win32' && 'Windows only' }, async t => {
  const dir = await scratch(t), dll = path.join(dir, "版の記録 ('x').dll");
  const source = '[assembly: System.Reflection.AssemblyProduct("一太郎2026")] [assembly: System.Reflection.AssemblyFileVersion("1.0.1.181")] [assembly: System.Reflection.AssemblyInformationalVersion("1.0")] public class VersionRecordProbe {}';
  const built = powershell('$ErrorActionPreference = "Stop"; Add-Type -TypeDefinition $env:PROBE_SOURCE -OutputAssembly $env:PROBE_DLL', { env: { PROBE_SOURCE: source, PROBE_DLL: dll } });
  assert.equal(built.status, 0, built.stderr);
  const bytes = await fs.readFile(dll), before = codePage();
  assert.deepEqual(await ichitaroBuild(dll), {
    exe: dll, productName: '一太郎2026', fileVersion: '1.0.1.181', productVersion: '1.0', fixedFileVersion: '1.0.1.181', fixedProductVersion: '1.0.0.0',
    sha256: sha256(bytes), bytes: bytes.length, modifiedAt: (await fs.stat(dll)).mtime.toISOString(),
  });
  assert.equal(codePage(), before, 'the console of the caller keeps its code page');
});

test('CR-012: a file without VERSIONINFO, or no file, has null versions and not guesses', { skip: process.platform !== 'win32' && 'Windows only' }, async t => {
  const dir = await scratch(t), file = path.join(dir, 'plain.exe');
  await fs.writeFile(file, 'plain');
  const none = { productName: null, fileVersion: null, productVersion: null, fixedFileVersion: null, fixedProductVersion: null };
  assert.deepEqual(await ichitaroBuild(file), { exe: file, ...none, sha256: sha256('plain'), bytes: 5, modifiedAt: (await fs.stat(file)).mtime.toISOString() });
  assert.deepEqual(await ichitaroBuild(path.join(dir, 'missing.exe')), { exe: path.join(dir, 'missing.exe'), ...none });
});

// A synthetic compound file with one 4096-byte stream (no application output):
// sector 0 the FAT, 1 the directory, 2..9 the stream.
function compound(name, content) {
  const SECTOR = 512, END = 0xfffffffe, FREE = 0xffffffff, b = Buffer.alloc(11 * SECTOR), u32 = (at, value) => b.writeUInt32LE(value, at);
  Buffer.from('d0cf11e0a1b11ae1', 'hex').copy(b);
  b.writeUInt16LE(3, 26); b.writeUInt16LE(0xfffe, 28); b.writeUInt16LE(9, 30); b.writeUInt16LE(6, 32);
  u32(44, 1); u32(48, 1); u32(56, 4096); u32(60, END); u32(64, 0); u32(68, END);
  b.fill(255, 76, SECTOR); u32(76, 0);
  b.fill(255, SECTOR, 2 * SECTOR); u32(SECTOR, 0xfffffffd); u32(SECTOR + 4, END);
  for (let i = 2; i < 10; i++) u32(SECTOR + i * 4, i === 9 ? END : i + 1);
  for (const [index, [entry, type, child, start, size]] of [['Root Entry', 5, 1, END, 0], [name, 2, FREE, 2, 4096]].entries()) {
    const at = 2 * SECTOR + index * 128;
    b.write(entry, at, 'utf16le'); b.writeUInt16LE((entry.length + 1) * 2, at + 64); b[at + 66] = type;
    u32(at + 68, FREE); u32(at + 72, FREE); u32(at + 76, child); u32(at + 116, start); u32(at + 120, size);
  }
  content.copy(b, 3 * SECTOR);
  return b;
}
// The property set of /\x05SummaryInformation: the code page and the comments (6).
function summary(comments, { id = 6, type = 30 } = {}) {
  const b = Buffer.alloc(48 + 24 + 8 + 8 + comments.length), section = 48;
  b.writeUInt16LE(0xfffe, 0); b.writeUInt32LE(1, 24); b.writeUInt32LE(section, 44);
  b.writeUInt32LE(b.length - section, section); b.writeUInt32LE(2, section + 4);
  b.writeUInt32LE(1, section + 8); b.writeUInt32LE(24, section + 12); b.writeUInt32LE(id, section + 16); b.writeUInt32LE(32, section + 20);
  b.writeUInt32LE(2, section + 24); b.writeUInt16LE(932, section + 28);
  b.writeUInt32LE(type, section + 32); b.writeUInt32LE(comments.length, section + 36); comments.copy(b, section + 40);
  return b;
}
const STREAM = '\x05SummaryInformation';
const ICHITARO = Buffer.from('88ea91be985920', 'hex'), DOCUMENT = Buffer.from('2095b68f9100', 'hex'), COMPRESSED = Buffer.from('2088b38f6b95b68f9100', 'hex'); // Shift_JIS
const jtd = (version, closing = DOCUMENT, options) => compound(STREAM, summary(Buffer.concat([ICHITARO, Buffer.from(version, 'latin1'), closing]), options));

test('CR-012: the version text of a saved JTD is read as it is, and null when it is not there', () => {
  assert.equal(summaryVersionString(jtd('2026-8/Pro/Government')), '2026-8/Pro/Government');
  assert.equal(summaryVersionString(jtd('9/8')), '9/8');
  assert.equal(summaryVersionString(jtd('2026-11/Pro/Government', COMPRESSED)), '2026-11/Pro/Government');
  for (const [label, bytes] of [
    ['another property', jtd('2026-8', DOCUMENT, { id: 2 })],
    ['another type', jtd('2026-8', DOCUMENT, { type: 31 })],
    ['other words', jtd('2026-8', Buffer.from('\0'))],
    ['no comments', compound(STREAM, summary(Buffer.from('\0')))],
    ['another stream', compound('Data', Buffer.alloc(0))],
    ['an empty stream', compound(STREAM, Buffer.alloc(0))],
    ['a damaged offset', (() => { const b = jtd('2026-8'); b.writeUInt32LE(0x7fffffff, 3 * 512 + 44); return b; })()],
    ['a truncated file', jtd('2026-8').subarray(0, 4000)],
    ['not a compound file', Buffer.from('fake JTD')],
  ]) assert.equal(summaryVersionString(bytes), null, label);
});

test('CR-012: the package has summaryVersionString for each readable JTD, and an older record still passes unchanged', async t => {
  const dir = await scratch(t), source = path.join(dir, 'out'), target = path.join(dir, 'package');
  await fs.mkdir(source);
  const results = [];
  for (const [id, bytes] of [['readable', jtd('2026-8/Pro/Government')], ['opaque', Buffer.from('opaque application output')]]) {
    const run = await createRun({ outputRoot: path.join(dir, 'runs'), experiment: id, source: { kind: 'legitimate-application-ui' } });
    const sample = await startSample(run, { id, requested: {} });
    await fs.writeFile(sample.documentPath, bytes);
    for (const phase of ['before-save', 'reopened']) await saveMacroEvidence(sample, { phase, label: phase, macroSource: 'Getter();\r\n', resultBytes: Buffer.from('\ufeffok', 'utf16le'), observed: {}, verification: { passed: phase === 'reopened', reopened: phase === 'reopened', method: 'macro-getter' } });
    await finalizeSample(sample);
    assert.equal((await verifyRun(run.dir)).ok, true);
    results.push({ sampleId: id, reasonCode: 'VERIFIED', runDir: run.dir, document: { path: sample.documentPath, sha256: sha256(bytes), bytes: bytes.length } });
  }
  // The record of 0.58.1 and earlier: a garbled name and no productVersion.
  const ichitaro = { exe: 'C:/taro36.exe', productName: '\ufffd\ua47e\ufffdY2026', fileVersion: '1.0', sha256: 'dc89fd38', bytes: 3328432, modifiedAt: '2025-12-08T11:31:26.000Z' };
  await fs.writeFile(path.join(source, 'request.json'), '{}');
  await fs.writeFile(path.join(source, 'compilation.json'), JSON.stringify({ requestSha256: sha256('{}') }));
  await fs.writeFile(path.join(source, 'execution-results.json'), JSON.stringify({ schemaVersion: 2, catalogId: 'versions', application: { version: '0.58.1' }, ichitaro, results }));
  const packaged = spawnSync(process.execPath, ['bin/ichitaro-package.mjs', source, target], { encoding: 'utf8' });
  assert.equal(packaged.status, 0, packaged.stderr);
  const manifest = JSON.parse(await fs.readFile(path.join(target, 'package-manifest.json'), 'utf8'));
  assert.deepEqual(manifest.ichitaro, ichitaro);
  assert.deepEqual(manifest.runs.map(run => [run.sampleId, run.verifyRun.ok, run.summaryVersionString, Object.hasOwn(run, 'summaryVersionString')]),
    [['readable', true, '2026-8/Pro/Government', true], ['opaque', true, undefined, false]]);
});
