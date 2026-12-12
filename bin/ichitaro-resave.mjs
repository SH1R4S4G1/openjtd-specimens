#!/usr/bin/env node
// Save existing JTD documents unchanged under a new name (Resave Catalog v1, CR-014), one at a time.
//
//   node bin/ichitaro-resave.mjs <resave-catalog.json> <input-directory> <new-output-directory> [--resume <execution-results.json>] [--exe <taro36.exe>] [--allow-running-ichitaro]
//
// <input-directory> holds the catalog's inputs/<name>.jtd files. The JTDs are copied into the output
// directory and only the copies are opened; each is saved as resave/<document-id>.jtd and, with
// pdf: true, the resaved JTD is also saved as PDF as a PDF Catalog does. A document that cannot be
// opened or saved is recorded and the batch continues; a timeout (unknown outcome) or an unexpected
// error stops it. The results are execution-results.json in the output directory; hand them over
// with node bin/ichitaro-package.mjs <output-directory> <new-package-directory>. --resume and the
// Ichitaro options work as for bin/ichitaro-pdf.mjs.
import path from 'node:path';
import * as fs from 'node:fs/promises';
import { loadCatalog } from '../src/sample-catalog.mjs';
import { MacroAdapter } from '../src/adapters/macro.mjs';
import { takeIchitaroOptions, ICHITARO_OPTIONS_USAGE } from '../src/ichitaro-options.mjs';
import { runResaveCatalog } from '../src/resave-catalog.mjs';
import { ichitaroBuild, ichitaroWindows } from '../src/ichitaro-build.mjs';

const log = event => process.stderr.write(JSON.stringify(event) + '\n');
try {
  const usage = () => Object.assign(new Error(`Usage: node bin/ichitaro-resave.mjs <resave-catalog.json> <input-directory> <new-output-directory> [--resume <execution-results.json>] ${ICHITARO_OPTIONS_USAGE}`), { code: 'ERR_CLI_USAGE' });
  let options;
  try { options = takeIchitaroOptions(process.argv.slice(2)); } catch { throw usage(); }
  const { args } = options;
  const resumeAt = args.indexOf('--resume');
  const resumePath = resumeAt >= 0 ? args.splice(resumeAt, 2)[1] : null;
  if (args.length !== 3 || args.some(arg => arg.startsWith('--')) || (resumeAt >= 0 && !resumePath)) throw usage();
  const resume = resumePath ? JSON.parse((await fs.readFile(path.resolve(resumePath), 'utf8')).replace(/^﻿/, '')) : null;
  const [catalogPath, inputDirectory, outputDirectory] = args;
  const catalog = await loadCatalog(path.resolve(catalogPath));
  const adapter = new MacroAdapter({ exe: options.exe, allowRunning: options.allowRunning });
  await adapter.connect(); // a missing executable stops here, before the output directory is made
  const summary = await runResaveCatalog(catalog, inputDirectory, outputDirectory, { adapter, ichitaro: await ichitaroBuild(adapter.exe), windows: () => ichitaroWindows(adapter.exe), log, resume });
  process.stdout.write(JSON.stringify({ ok: summary.ok, compileDirectory: summary.compileDirectory, counts: summary.counts, outcomeCounts: summary.outcomeCounts, pdfOutcomeCounts: summary.pdfOutcomeCounts, stopped: summary.stopped, resumed: summary.resumed ?? null,
    documents: summary.results.map(({ documentId, outcome, pdfOutcome, reasonCode, resave, pdf, error, pdfError }) => ({ documentId, outcome, pdfOutcome, reasonCode, resave: resave?.sha256 ?? null, pdf: pdf?.sha256 ?? null, ...(error ? { error: error.message } : {}), ...(pdfError ? { pdfError: pdfError.message } : {}) })) }, null, 2) + '\n');
  if (!summary.ok) process.exitCode = 1;
} catch (error) {
  process.stdout.write(JSON.stringify({ ok: false, error: { code: error.code ?? null, message: error.message } }, null, 2) + '\n');
  process.exitCode = error.code === 'ERR_CLI_USAGE' ? 2 : 1;
}
