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
    // (it says when it runs, so the test moves it only then, however busy the PC is)
    child = spawn(started, ['-e', "console.log('running'); setTimeout(() => {}, 30000)"], { stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true });
    await new Promise((resolve, reject) => {
      child.stdout.once('data', resolve);
      child.once('error', reject);
      child.once('exit', () => reject(new Error('the program ended before it ran')));
    });
    fs.mkdirSync(s.at('after'));
    const moved = s.at('after', 'moved.exe');
    // (a virus scanner can still hold a file that was just made: the move is tried until it is let go)
    await until(() => {
      try {
        fs.renameSync(started, moved);
        return true;
      } catch (e) {
        if (e.code === 'EBUSY' || e.code === 'EPERM') return false;
        throw e;
      }
    }, { tries: 200, every: 50 });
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
