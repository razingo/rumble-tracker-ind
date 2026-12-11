// Where the running exe is right now (desktop/launcher/fresh-exe.cjs). A running exe can be moved or renamed, and the
// path the program started with (process.execPath) then names a file that is not there; Windows still knows the real
// one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawn, execFile } from 'node:child_process';
import freshExe from '../desktop/launcher/fresh-exe.cjs';
import { POWERSHELL } from '../server/platform/windows/system.mjs';
import { scratchDir, until, windows, DESKTOP } from './helpers.mjs';
import path from 'node:path';

const runPowerShell = (args, options) => new Promise((resolve) => {
  execFile(POWERSHELL, args, options, (err, out) => resolve({ err, out }));
});

test('what Windows answers is the path, unless it is no file; then the path the program started with stays', async () => {
  const s = scratchDir('rt-fresh-');
  try {
    const started = s.file('RumbleTracker.exe', 'x'), moved = s.file('elsewhere/RumbleTracker.exe', 'x');
    const says = (out, err = null) => async () => ({ err, out });
    assert.equal(await freshExe.freshExePath({ pid: 1, started, script: 'x.ps1', run: says(`${moved}\r\n`) }), moved);
    assert.equal(await freshExe.freshExePath({ pid: 1, started, script: 'x.ps1', run: says('') }), started, 'no answer');
    const fresh = (run) => freshExe.freshExePath({ pid: 1, started, script: 'x.ps1', run });
    assert.equal(await fresh(says(s.at('gone.exe'))), started, 'not a file');
    assert.equal(await fresh(says(moved, new Error('exit 1'))), started, 'it failed');
    assert.equal(await fresh(says('relative\\path.exe')), started, 'not a whole path');
  } finally {
    s.cleanup();
  }
});

test('a running program that was moved is found where it is now', { skip: !windows && 'Windows only', timeout: 60000 }, async () => {
  const s = scratchDir('rt-fresh-run-');
  let child;
  try {
    const started = s.file('before/n.exe', '');
    fs.copyFileSync(process.execPath, started);
    child = spawn(started, ['-e', 'setTimeout(() => {}, 30000)'], { stdio: 'ignore', windowsHide: true });
    await until(() => child.pid && fs.existsSync(started));
    await new Promise((r) => { setTimeout(r, 500); }); // (it has started to run)
    fs.mkdirSync(s.at('after'));
    const moved = s.at('after', 'moved.exe');
    fs.renameSync(started, moved);
    const found = await freshExe.freshExePath({ pid: child.pid, started, script: path.join(DESKTOP, 'fresh-exe.ps1'),
      run: (args, options) => runPowerShell(args, options) });
    assert.equal(found.toLowerCase(), moved.toLowerCase());
  } finally {
    if (child) {
      const ended = new Promise((r) => { child.once('exit', r); });
      child.kill();
      await ended; // (the folder can't be removed while the program runs from it)
    }
    s.cleanup();
  }
});
