// Where the running exe is right now. A running exe can be moved or renamed; the path the program started with
// (process.execPath, and what PowerShell's Get-Process says) is then a file that is not there, while Windows still
// knows the real one (QueryFullProcessImageName). Asked right before an update and before an uninstall, which act on
// the exe's own files. A part of the launcher (desktop/launcher.cjs) that the tests load by itself.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { psArgs, PS_RUN_FILE } = require('./popup.cjs');

/**
 * The path of the exe of process `pid` as it is now, or `started` (the path it started with) when Windows does not say
 * or says a path that is no file. `run(args, options)` runs PowerShell and resolves to { err, out } (the launcher's).
 * `script` is the path of desktop/fresh-exe.ps1 (checked right before, as the launcher does with its scripts).
 */
async function freshExePath({ pid, started, run, script, env = process.env }) {
  try {
    const { err, out } = await run(psArgs(PS_RUN_FILE), { windowsHide: true, timeout: 15000,
      env: { ...env, RT_PID: String(pid), RT_SCRIPT: script } });
    const found = String(out || '').trim();
    if (!err && path.isAbsolute(found) && fs.statSync(found).isFile()) return found;
  } catch {
    // the path it started with stays
  }
  return started;
}

module.exports = { freshExePath };
