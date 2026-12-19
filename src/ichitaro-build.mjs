import * as fs from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

// VERSIONINFO of the executable, read without starting it, as one line of UTF-8
// JSON (CR-012; until 0.58.1 the Shift_JIS output was read as UTF-8 and
// productName was garbled). The strings are as the file has them; the fixed
// versions are the four numbers of VS_FIXEDFILEINFO.
const VERSION_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$v = (Get-Item -LiteralPath $env:ICHITARO_VERSION_EXE).VersionInfo
ConvertTo-Json -Compress -InputObject ([ordered]@{
  productName = $v.ProductName
  fileVersion = $v.FileVersion
  productVersion = $v.ProductVersion
  fixedFileVersion = @($v.FileMajorPart, $v.FileMinorPart, $v.FileBuildPart, $v.FilePrivatePart) -join '.'
  fixedProductVersion = @($v.ProductMajorPart, $v.ProductMinorPart, $v.ProductBuildPart, $v.ProductPrivatePart) -join '.'
})
`;
const NO_VERSION = { productName: null, fileVersion: null, productVersion: null, fixedFileVersion: null, fixedProductVersion: null };
function versionInfo(exe) {
  // windowsHide gives PowerShell a console of its own; without it the UTF-8
  // setting would stay on the caller's console after the run.
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', VERSION_SCRIPT], { encoding: 'utf8', windowsHide: true, env: { ...process.env, ICHITARO_VERSION_EXE: exe } });
  if (result.status !== 0) return NO_VERSION;
  const version = JSON.parse(result.stdout.trim());
  // A file without a version resource has no strings and reads as 0.0.0.0.
  return Object.fromEntries(Object.entries(version).map(([name, value]) => [name, value === '0.0.0.0' ? null : value?.trim() || null]));
}

// The executable's FileVersion and ProductVersion are both 1.0 (the fixed
// versions are finer), so the build is identified by its hash.
export async function ichitaroBuild(exe) {
  const version = versionInfo(exe);
  try { const bytes = await fs.readFile(exe); const stat = await fs.stat(exe); return { exe, ...version, sha256: createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length, modifiedAt: stat.mtime.toISOString() }; }
  catch { return { exe, ...version }; }
}

// Read-only snapshot of the top-level windows of a running Ichitaro (for
// example a dialog that kept a macro from finishing), through UI Automation.
// Nothing is clicked or closed. The main window's own contents are not walked;
// other windows (dialogs) list up to 40 named elements each (text and buttons).
const WINDOW_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$name = $env:ICHITARO_WINDOW_PROCESS
$ids = @(Get-Process -Name $name -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
$A = [System.Windows.Automation.AutomationElement]
$scope = [System.Windows.Automation.TreeScope]
$all = [System.Windows.Automation.Condition]::TrueCondition
$out = @()
foreach ($w in $A::RootElement.FindAll($scope::Children, $all)) {
  if ($ids -notcontains $w.Current.ProcessId) { continue }
  $texts = @()
  if ($w.Current.ClassName -eq '#32770' -or $w.Current.ControlType.ProgrammaticName -ne 'ControlType.Window' -or $w.FindAll($scope::Children, $all).Count -lt 30) {
    foreach ($e in $w.FindAll($scope::Descendants, $all)) {
      # Ichitaro's message boxes expose their text as Pane elements of class Static.
      if ($e.Current.Name) { $texts += [pscustomobject]@{ type = $e.Current.ControlType.ProgrammaticName.Substring(12); className = $e.Current.ClassName; name = $e.Current.Name } }
      if ($texts.Count -ge 40) { break }
    }
  }
  $out += [pscustomobject]@{ title = $w.Current.Name; className = $w.Current.ClassName; texts = $texts }
}
ConvertTo-Json -InputObject @($out) -Depth 5 -Compress
`;
export function ichitaroWindows(exe, { timeoutMs = 30000 } = {}) {
  const processName = exe.replace(/^.*[\\/]/, '').replace(/\.exe$/i, '');
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', WINDOW_SCRIPT], { encoding: 'utf8', timeout: timeoutMs, windowsHide: true, env: { ...process.env, ICHITARO_WINDOW_PROCESS: processName } });
  if (result.status !== 0) return { error: (result.stderr || result.error?.message || `exit ${result.status}`).trim().slice(0, 500) };
  try { return { windows: JSON.parse(result.stdout.replace(/^﻿/, '').trim() || '[]') }; }
  catch (error) { return { error: `unreadable window list: ${error.message}` }; }
}
