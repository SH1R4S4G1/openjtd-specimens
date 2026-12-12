// Resave Catalog v1 (CR-014): existing JTD documents that this application did not
// make are opened in Ichitaro one at a time and saved unchanged as a JTD under a new
// name (MacroAdapter.resaveJtd), and, with pdf: true, the resaved JTD is then saved
// as PDF in a separate macro run exactly as a PDF Catalog does (CR-006). Inputs,
// copies, hash checks, the outcomes that stop the batch and resuming follow the PDF
// Catalog. The copy keeps the submitted file's modification time: Ichitaro writes
// the time of the file it opened into the resaved document's summary information.
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { assertSupportedSchema, assertJsonData, validateSchema } from './schema-validation.mjs';
import { APPLICATION_VERSION } from './sample-schema.mjs';
import { readFileRetry, isSharingViolation } from './file-retry.mjs';
import { PDF_OUTCOMES, STOPPING_OUTCOMES, carriedDocuments, readSubmitted, savePdf } from './pdf-catalog.mjs';
import { normalizeEdits } from './resave-edits.mjs';

export const RESAVE_CATALOG_KIND = 'resave-jtd';
export const RESAVE_CATALOG_SCHEMA_PATH = 'schemas/resave-catalog.schema.json';
export const RESAVE_CATALOG_SCHEMA = JSON.parse(readFileSync(new URL(`../${RESAVE_CATALOG_SCHEMA_PATH}`, import.meta.url), 'utf8'));
assertSupportedSchema(RESAVE_CATALOG_SCHEMA);

// The public capability, listed in capabilities.json beside the PDF Catalog.
export const RESAVE_CATALOG_CAPABILITY = Object.freeze({
  id: RESAVE_CATALOG_KIND,
  description: '既存のJTD（このアプリが作っていない文書）を開き、何も変えずに別名のJTDで保存する（無変更の再保存。任意で再保存したJTDのPDFも。Resave Catalog、1カタログ1000件まで）',
  parametersSchema: RESAVE_CATALOG_SCHEMA_PATH,
  catalog: 'Resave Catalog v1',
  limitations: [
    'Separate catalog kind (kind: resave-jtd), not a Sample Catalog document; nothing in the document is read back or verified except the document information below. Up to 1000 documents, processed one at a time.',
    'Inputs are checked and copied as for a PDF Catalog (INPUT_MISMATCH, NOT_ICHITARO_FORMAT, FILE_BUSY; Ichitaro is not started for them). Only the copy is opened; it keeps the modification time of the submitted file, which Ichitaro writes into the resaved document as the last saved time.',
    'One macro run per document: WarningMode(0), OpenDocumentFile, SaveDocument(<new name>,,,0) (format 0, the current Ichitaro format; the title and password are left out, so the document keeps its own), then the document is closed without saving (Close(3)) and Ichitaro quits. Ichitaro asked nothing when opening or saving the documents tried (Ichitaro 9/8 to 2026 files), but WarningMode(0) hides built-in warnings, so what it would have asked is not known.',
    'GetDocumentInformation is read after opening and after saving and both are recorded with the items that changed. The save itself changes the last author (the Windows user), the last saved date and time, the revision count and usually the total editing time; Ichitaro also writes its own version into the summary information. GetSheetCount() and CountMacros(2) are recorded after saving. The copy\'s SHA-256 is compared before opening and after closing (JTD_CHANGED when different).',
    'documents[].edits (0.33.0, CR-024): up to 8 edits applied to the opened copy before it is saved: a frame selected by id or name gets a new wrap, fixed alignment, position (MoveFrame), size (ResizeFrame) or layer; a paragraph selected by its number gets a line spacing. Each edit is read before and after it is applied and again after the resaved JTD is reopened, with every frame listed before and after, so frames that changed without being edited are recorded (sideEffects). A failed edit is EDIT_FAILED (MACRO_ERROR), a missed or lost value EDIT_MISMATCH (NOT_VERIFIED); the batch continues. private: true deletes the files of each document after it is done and keeps only outcomes, hashes, sizes, counts and the edit values without text.',
    'With pdf: true the resaved JTD is saved as PDF in a second macro run, exactly as a PDF Catalog does (document.pdf and one PDF per sheet; pdfOutcome uses the PDF Catalog outcomes and the resaved JTD must be unchanged by it).',
    'A macro that reports an error (OPEN_FAILED, SAVE_FAILED, CLOSE_FAILED; reasonCode MACRO_ERROR) is recorded and the batch continues. An unknown outcome (TIMEOUT_UNKNOWN_OUTCOME with the text of the Ichitaro windows, ICHITARO_STILL_RUNNING) in either run stops the batch with the adapter lock left for a person to look at. A stopped catalog can be resumed as a PDF Catalog can.',
  ],
});

// outcome (fine reason of the resave) -> reasonCode. The PDF of a resaved JTD has
// its own pdfOutcome (PDF_OUTCOMES); a document is VERIFIED when it was RESAVED and,
// with pdf: true, its PDF was saved.
export const RESAVE_OUTCOMES = Object.freeze({
  RESAVED: 'VERIFIED',
  INPUT_MISMATCH: 'NOT_VERIFIED',
  NOT_ICHITARO_FORMAT: 'NOT_VERIFIED',
  OPEN_FAILED: 'MACRO_ERROR',
  SAVE_FAILED: 'MACRO_ERROR',
  CLOSE_FAILED: 'MACRO_ERROR',
  EDIT_FAILED: 'MACRO_ERROR',
  EDIT_MISMATCH: 'NOT_VERIFIED',
  JTD_CHANGED: 'NOT_VERIFIED',
  FILE_BUSY: 'NOT_VERIFIED',
  TIMEOUT_UNKNOWN_OUTCOME: 'TIMEOUT_UNKNOWN_OUTCOME',
  ICHITARO_STILL_RUNNING: 'TIMEOUT_UNKNOWN_OUTCOME',
  EXECUTION_ERROR: 'EXECUTION_ERROR',
});
// MacroAdapter.resaveJtd arguments, for the parameter exposure audit.
export const RESAVE_FIELDS = Object.freeze(['jtd', 'output', 'workDir', 'edits']);

const fail = (location, message) => { throw Object.assign(new Error(`${location}: ${message}`), { code: 'ERR_SAMPLE_SEMANTIC', path: location }); };
const reserved = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const json = value => JSON.stringify(value, null, 2) + '\n';

// CR-024: delete a private document's files and strip what could show its content.
async function privatize(record, files, pdfDirectory, sheetPrefix) {
  for (const file of files) await fs.rm(file, { recursive: true, force: true });
  for (const name of await fs.readdir(pdfDirectory).catch(() => [])) if (name.startsWith(sheetPrefix)) await fs.rm(path.join(pdfDirectory, name), { force: true });
  if (record.resave) record.resave.path = null;
  if (record.pdf) record.pdf.path = null;
  for (const sheet of record.sheetPdfs ?? []) sheet.path = null;
  record.macro = [];
  record.documentInformation = null; record.savedPath = null;
  for (const edit of record.edits?.edits ?? []) for (const key of ['before', 'after', 'reopened']) if (edit[key]?.text !== undefined) edit[key].text = { characters: [...(edit[key].text ?? '')].length };
  record.private = true;
}

export const isResaveCatalog = input => input !== null && typeof input === 'object' && !Array.isArray(input) && input.kind === RESAVE_CATALOG_KIND;

export function validateResaveCatalog(input) {
  assertJsonData(input);
  validateSchema(input, RESAVE_CATALOG_SCHEMA);
  if (reserved.test(input.id)) fail('catalog.id', 'reserved catalog id');
  const ids = new Set(), files = new Set();
  for (const [i, document] of input.documents.entries()) {
    if (reserved.test(document.id) || ids.has(document.id)) fail(`documents[${i}]`, `duplicate or reserved document id ${document.id}`);
    if (files.has(document.file.toLowerCase())) fail(`documents[${i}]`, `duplicate file ${document.file} (case is ignored)`);
    if (document.edits) normalizeEdits(document.edits, (where, message) => fail(`documents[${i}].${where}`, message));
    ids.add(document.id); files.add(document.file.toLowerCase());
  }
  return { ok: true, schemaVersion: input.schemaVersion, kind: input.kind, catalogId: input.id, documentCount: input.documents.length, pdfCount: input.documents.filter(document => document.pdf).length, capabilities: [RESAVE_CATALOG_KIND] };
}

// Macro files are evidence only: one still held after the retry limit is left out.
async function fileRecord(kind, file) {
  try { const bytes = await readFileRetry(file); return { kind, path: file, sha256: sha256(bytes), bytes: bytes.length }; }
  catch (error) { if (error.code === 'ENOENT' || isSharingViolation(error)) return null; throw error; }
}

// Turn one resaveJtd failure into the recorded fields. A failure after the save
// (phase inspect or close) keeps the resaved JTD; a failing count after the save
// (inspect) leaves the document RESAVED with the error recorded.
function resaveOutcome(error) {
  const phase = error.details?.errorPhase ?? null;
  const kept = { resave: error.resave ? { path: error.resave.path, sha256: error.resave.sha256, bytes: error.resave.bytes } : null, savedPath: error.savedPath ?? error.resave?.savedPath ?? null,
    documentInformation: error.documentInformation ?? error.resave?.documentInformation ?? null, sheets: error.sheets ?? error.resave?.sheets ?? null, documentMacros: error.documentMacros ?? error.resave?.documentMacros ?? null };
  const base = { ...kept, jtdSha256AfterClose: error.jtdSha256AfterClose ?? null, macroMs: error.durationMs ?? null, error: { code: error.code ?? null, phase, message: error.message } };
  if (error.code === 'ERR_MACRO_TIMEOUT') return { outcome: 'TIMEOUT_UNKNOWN_OUTCOME', ...base };
  if (error.code === 'ERR_ICHITARO_STILL_RUNNING') return { outcome: 'ICHITARO_STILL_RUNNING', ...base };
  if (isSharingViolation(error)) return { outcome: 'FILE_BUSY', ...base };
  if (error.code === 'ERR_RESAVE_JTD_CHANGED') return { outcome: 'JTD_CHANGED', ...base };
  if (error.code === 'ERR_RESAVE_NOT_WRITTEN') return { outcome: 'SAVE_FAILED', ...base };
  if (error.code !== 'ERR_MACRO_EXECUTION') return { outcome: 'EXECUTION_ERROR', ...base };
  if (phase === 'inspect' && kept.resave) return { outcome: error.jtdSha256AfterClose === error.jtdSha256 ? 'RESAVED' : 'JTD_CHANGED', ...base };
  return { outcome: phase === 'open' ? 'OPEN_FAILED' : phase === 'close' ? 'CLOSE_FAILED' : 'SAVE_FAILED', ...base };
}

/**
 * Run a validated Resave Catalog. inputDirectory holds the catalog's inputs/ files;
 * outputDirectory must not exist. Writes request.json, compilation.json, jtd/ (the
 * copies), resave/ (the resaved JTDs and their macros), pdf/ and
 * execution-results.json, and returns the results. resume: the
 * execution-results.json of a stopped attempt, as for a PDF Catalog.
 */
export async function runResaveCatalog(catalog, inputDirectory, outputDirectory, { adapter, ichitaro = null, windows = () => null, log = () => {}, now = Date.now, resume = null } = {}) {
  validateResaveCatalog(catalog);
  const carried = carriedDocuments(catalog, resume);
  const attempt = resume ? (resume.resumed?.attempt ?? 1) + 1 : 1;
  const destination = path.resolve(outputDirectory), inputs = path.resolve(inputDirectory);
  await fs.mkdir(destination); // exclusive: never overwrite earlier work
  const requestBytes = json(catalog);
  await fs.writeFile(path.join(destination, 'request.json'), requestBytes, { flag: 'wx' });
  const compilation = { schemaVersion: 1, kind: RESAVE_CATALOG_KIND, applicationVersion: APPLICATION_VERSION, catalogId: catalog.id, requestFile: 'request.json', requestSha256: sha256(requestBytes),
    inputDirectory: inputs, documents: catalog.documents.map(({ id, file, sha256: hash, pdf = false }) => ({ documentId: id, file, sha256: hash, copy: `jtd/${id}.jtd`, resave: `resave/${id}.jtd`, pdf })) };
  await fs.writeFile(path.join(destination, 'compilation.json'), json(compilation), { flag: 'wx' });
  for (const dir of ['jtd', 'resave', 'pdf']) await fs.mkdir(path.join(destination, dir));
  const results = [];
  let stopped = null;
  for (const document of catalog.documents) {
    if (carried.has(document.id)) {
      const previous = carried.get(document.id);
      results.push({ ...previous, carriedOver: { fromAttempt: previous.carriedOver?.fromAttempt ?? attempt - 1 } });
      log({ event: 'document-carried', documentId: document.id, outcome: previous.outcome, pdfOutcome: previous.pdfOutcome });
      continue;
    }
    const started = now();
    log({ event: 'document-start', documentId: document.id });
    const copy = path.join(destination, 'jtd', `${document.id}.jtd`), output = path.join(destination, 'resave', `${document.id}.jtd`), workDir = path.join(destination, 'resave', `${document.id}.macro`);
    const record = { documentId: document.id, file: document.file, reasonCode: null, outcome: null, pdfOutcome: null,
      jtd: { submittedSha256: document.sha256, bytes: null, modifiedAt: null, sha256BeforeOpen: null, sha256AfterClose: null, unchanged: null },
      resave: null, savedPath: null, documentInformation: null, sheets: null, documentMacros: null, pdf: null, sheetPdfs: [], durationMs: null, macroMs: null };
    try {
      const { bytes, sha256: hash, outcome, error } = await readSubmitted(inputs, document);
      if (bytes) Object.assign(record.jtd, { bytes: bytes.length, sha256BeforeOpen: hash });
      if (outcome) Object.assign(record, { outcome, error });
      else {
        const { mtime, atime } = await fs.stat(path.join(inputs, ...document.file.split('/')));
        await fs.writeFile(copy, bytes, { flag: 'wx' });
        await fs.utimes(copy, atime, mtime);
        record.jtd.modifiedAt = mtime.toISOString();
        try {
          const resaved = await adapter.resaveJtd({ jtd: copy, output, workDir, context: { catalogId: catalog.id, documentId: document.id }, ...(document.edits ? { edits: normalizeEdits(document.edits) } : {}) });
          // CR-024: an edit that failed is EDIT_FAILED, one that missed its value or did not survive reopening EDIT_MISMATCH.
          const editOutcome = !resaved.edits ? 'RESAVED' : resaved.edits.edits.some(item => item.differences.some(d => d.field === 'applied')) ? 'EDIT_FAILED' : resaved.edits.passed ? 'RESAVED' : 'EDIT_MISMATCH';
          if (resaved.edits) record.edits = resaved.edits;
          Object.assign(record, { outcome: editOutcome, resave: { path: resaved.path, sha256: resaved.sha256, bytes: resaved.bytes }, savedPath: resaved.savedPath, documentInformation: resaved.documentInformation,
            sheets: resaved.sheets, documentMacros: resaved.documentMacros, macroMs: resaved.durationMs ?? null, exitWaitMs: resaved.exitWaitMs ?? null });
          record.jtd.sha256AfterClose = resaved.jtdSha256AfterClose;
        } catch (error) {
          const { jtdSha256AfterClose, ...rest } = resaveOutcome(error);
          Object.assign(record, rest);
          if (error.edits ?? error.resave?.edits) record.edits = error.edits ?? error.resave.edits;
          record.jtd.sha256AfterClose = jtdSha256AfterClose;
          if (rest.outcome === 'TIMEOUT_UNKNOWN_OUTCOME' || rest.outcome === 'ICHITARO_STILL_RUNNING') record.windows = windows();
        }
        record.macro = (await Promise.all([fileRecord('resave-source', path.join(workDir, 'runner.txt')), fileRecord('resave-result', path.join(workDir, 'result.txt'))])).filter(Boolean);
        if (record.jtd.sha256AfterClose) record.jtd.unchanged = record.jtd.sha256AfterClose === record.jtd.sha256BeforeOpen;
        // The PDF is made from the resaved JTD, in a run of its own, as a PDF Catalog does.
        if (document.pdf && ['RESAVED', 'EDIT_FAILED', 'EDIT_MISMATCH'].includes(record.outcome) && record.resave) {
          const { outcome: pdfOutcome, error: pdfError, macro, macroMs, exitWaitMs, jtdSha256AfterClose, sheets, documentMacros, windows: pdfWindows, ...fields } = await savePdf({ adapter, jtd: output,
            pdfPath: path.join(destination, 'pdf', `${document.id}.pdf`), workDir: path.join(destination, 'pdf', `${document.id}.macro`), sheetPdfPrefix: path.join(destination, 'pdf', `${document.id}.sheet-`),
            context: { catalogId: catalog.id, documentId: document.id }, windows });
          Object.assign(record, fields, { pdfOutcome, pdfMacroMs: macroMs, ...(exitWaitMs !== undefined ? { pdfExitWaitMs: exitWaitMs } : {}), ...(pdfError ? { pdfError } : {}), ...(pdfWindows !== undefined ? { windows: pdfWindows } : {}) });
          record.resave.sha256AfterPdf = jtdSha256AfterClose;
          record.macro.push(...macro);
        }
      }
    } catch (error) {
      Object.assign(record, { outcome: 'EXECUTION_ERROR', error: { code: error.code ?? null, phase: null, message: error.message } });
    }
    record.reasonCode = record.outcome !== 'RESAVED' ? RESAVE_OUTCOMES[record.outcome] : record.pdfOutcome && record.pdfOutcome !== 'PDF_SAVED' ? PDF_OUTCOMES[record.pdfOutcome] : 'VERIFIED';
    record.durationMs = now() - started;
    // CR-024: a private document keeps only outcomes, hashes, sizes and counts; its files are deleted.
    if (catalog.private) await privatize(record, [copy, output, path.join(destination, 'pdf', `${document.id}.pdf`), workDir, path.join(destination, 'pdf', `${document.id}.macro`)], path.join(destination, 'pdf'), `${document.id}.sheet-`);
    results.push(record);
    log({ event: 'document-completed', documentId: document.id, outcome: record.outcome, pdfOutcome: record.pdfOutcome, reasonCode: record.reasonCode, durationMs: record.durationMs });
    const stop = [record.outcome, record.pdfOutcome].find(outcome => STOPPING_OUTCOMES.has(outcome));
    if (stop) { stopped = { documentId: document.id, step: stop === record.outcome ? 'resave' : 'pdf', outcome: stop, message: (stop === record.outcome ? record.error : record.pdfError)?.message ?? stop }; break; }
  }
  const tally = key => Object.fromEntries([...new Set(results.map(result => result[key]))].filter(code => code !== null).map(code => [code, results.filter(result => result[key] === code).length]));
  const summary = {
    schemaVersion: 2, kind: RESAVE_CATALOG_KIND,
    ok: !stopped && results.length === catalog.documents.length && results.every(result => result.reasonCode === 'VERIFIED'),
    catalogId: catalog.id, compileDirectory: destination, jobCount: catalog.documents.length,
    application: { version: APPLICATION_VERSION }, ichitaro,
    counts: tally('reasonCode'), outcomeCounts: tally('outcome'), pdfOutcomeCounts: tally('pdfOutcome'), stopped,
    ...(resume ? { resumed: { attempt, carriedOver: carried.size, previousStopped: resume.stopped ?? null } } : {}),
    method: 'Each JTD copy (with the submitted file\'s modification time) opened in a separate macro run with WarningMode(0); SaveDocument format 0 under a new name with the title and password left out; GetDocumentInformation after opening and after saving; closed without saving; SHA-256 of the copy compared before opening and after closing. With pdf: true, the resaved JTD saved as PDF in another macro run as a PDF Catalog does',
    results,
  };
  await fs.writeFile(path.join(destination, 'execution-results.json'), json(summary), { flag: 'wx' });
  return summary;
}
