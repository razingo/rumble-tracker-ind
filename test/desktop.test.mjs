// The exe's PowerShell scripts, on Windows only. The window program loads WebView2 (npm run fetch-webview2 puts it in
// desktop/webview2/), compiles its helpers (once, when given a place to keep them), starts its tray icon and reports
// whether the game runs, uninstalling removes what it should, and the integration script's helpers compile.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFile } from 'node:child_process';
import { readFileSync, readdirSync, existsSync, mkdirSync, writeFileSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { POWERSHELL } from '../server/platform/windows/system.mjs';
import look from '../desktop/look.cjs';
import picker from '../desktop/picker.cjs';
import talk from '../desktop/talk.cjs';
import { DESKTOP, windows, scratchDir, until } from './helpers.mjs';

const { lookForScripts } = look;

const encoded = (script) => Buffer.from(script, 'utf16le').toString('base64');
const LIB = path.join(DESKTOP, 'webview2');
// As the launcher starts the window program: a short command that runs the file in RT_SCRIPT (desktop/launcher.cjs)
const windowArgs = ['-NoProfile', '-NonInteractive', '-Sta', '-ExecutionPolicy', 'Bypass', '-EncodedCommand',
  encoded('. ([ScriptBlock]::Create([IO.File]::ReadAllText($env:RT_SCRIPT)))')];
const run = (env, script = 'window.ps1') => new Promise((resolve, reject) => {
  execFile(POWERSHELL, windowArgs, { windowsHide: true, env: { ...process.env, RT_SCRIPT: path.join(DESKTOP, script),
    RT_LOOK: lookForScripts(), RT_PICKER: picker.pickerForScripts(), RT_TALK: talk.talkForScripts(), ...env } },
    (e, stdout, stderr) => (e ? reject(new Error(stderr || e.message)) : resolve(stdout)));
});

test("the window builds with WebView2 and keeps its compiled helpers, and says why it can't without WebView2", {
  skip: !windows && 'Windows only', timeout: 60000 }, async () => {
  assert.ok(existsSync(path.join(LIB, 'WebView2Loader.dll')), 'the WebView2 libraries are missing: npm run fetch-webview2');
  const scratch = scratchDir('rt-helpers-');
  try {
    const env = { RT_TITLE: 'Test', RT_EXE: process.execPath, RT_PARENT: String(process.pid), RT_CHECK: '1', RT_LIB: LIB,
      RT_CACHE: scratch.at('helpers') };
    assert.equal((await run(env)).trim(), 'built');
    const kept = readdirSync(env.RT_CACHE);
    assert.equal(kept.filter((f) => /^window-[0-9a-f]{16}\.dll$/.test(f)).length, 1, 'compiled into RT_CACHE');
    assert.ok(kept.some((f) => f.endsWith('.dll.sha256')), 'with the checksum it had');
    // loaded from there the next time, here without the libraries
    const without = await run({ ...env, RT_LIB: path.join(LIB, 'missing') });
    assert.match(without, /^webview: /);
    assert.match(without, /help built/, 'the window saying how to install WebView2');
  } finally {
    scratch.cleanup();
  }
});

test('the tray icon reports ready, then the game state', { skip: !windows && 'Windows only', timeout: 60000 }, async () => {
  const child = spawn(POWERSHELL, windowArgs, {
    windowsHide: true,
    // A game name that never runs, so the answer is known; no window is opened (RT_SHOW unset).
    env: { ...process.env, RT_SCRIPT: path.join(DESKTOP, 'window.ps1'), RT_TITLE: 'Tray test', RT_LOOK: lookForScripts(),
      RT_TALK: talk.talkForScripts(),
      RT_DATA: process.cwd(), RT_EXE: process.execPath,
      RT_PARENT: String(process.pid), RT_GAME: 'NoSuchGameForTrayTest', RT_LIB: LIB, RT_PROFILE: process.cwd() },
  });
  let out = '', err = '';
  child.stdout.on('data', (c) => { out += c; });
  child.stderr.on('data', (c) => { err += c; });
  try {
    await until(() => /game [01]/.test(out), { tries: 2000, every: 20 });
    assert.deepEqual(out.split(/\r?\n/).filter(Boolean), ['game 0'], `stderr: ${err}`);
    assert.equal(err.replace(/^#< CLIXML\s*/, '').trim(), '', 'no errors (the shutdown hook compiled)');
  } finally {
    child.kill();
  }
});

// A temporary folder of the test's own: the uninstall removes the tracker's folders in it, and must not touch those of
// a tracker running on this PC.
const ownTemp = (dir) => ({ TEMP: path.join(dir, 'temp'), TMP: path.join(dir, 'temp') });

test("uninstalling removes the data, the program files and the zip's files, and nothing else", {
  skip: !windows && 'Windows only', timeout: 60000 }, async () => {
  const { dir, file, cleanup } = scratchDir('rt-uninstall-');
  try {
    for (const f of ['appdata/RumbleTracker/location.json', 'local/RumbleTracker/window/left.txt',
      'picked/RumbleTracker/data/names.json',
      'picked/RumbleTracker/data/backups/b.json', 'picked/RumbleTracker/app/v/x.mjs', 'picked/mine.txt',
      'zip/RumbleTracker.exe', 'zip/README.md', 'zip/THIRD-PARTY-NOTICES/Node.js-LICENSE.txt', 'other/RumbleTracker.exe',
      'other/mine.txt', 'other/README.md', 'custom/names.json', 'old/RumbleTracker/data/state/s.json',
      'old/RumbleTracker/webview2/c', 'old/keep.txt', 'old2/RumbleTracker/Saves/my.txt']) file(f);
    // (what a move left in the old folder is in the note; only what is in a RumbleTracker folder goes)
    writeFileSync(path.join(dir, 'appdata', 'RumbleTracker', 'location.json'), JSON.stringify({ folder: 'x', clear: [
      path.join(dir, 'old', 'RumbleTracker', 'data', 'state'), path.join(dir, 'old', 'RumbleTracker', 'webview2'),
      path.join(dir, 'old', 'keep.txt'), path.join(dir, 'old2', 'RumbleTracker', 'Saves', 'my.txt')] }));
    // the tracker's folder in the one the player picked, and the note of where it is
    const env = { RT_FILES_ONLY: '1', RT_PARENT: '0', RT_HOME: path.join(dir, 'picked', 'RumbleTracker'), ...ownTemp(dir) };
    for (const f of ['temp/RumbleTracker-helpers/window-x.dll', 'temp/RumbleTracker-launcher/popup-x/popup.ps1', 'temp/other.txt']) {
      file(f);
    }
    // (the usual place in %LOCALAPPDATA% goes too, with what an earlier version left there)
    await run({ ...env, RT_NOTE: path.join(dir, 'appdata', 'RumbleTracker'), RT_LOCAL: path.join(dir, 'local', 'RumbleTracker'),
      RT_EXE: path.join(dir, 'zip', 'RumbleTracker.exe') }, 'uninstall.ps1');
    assert.deepEqual(['appdata/RumbleTracker', 'local/RumbleTracker', 'picked/RumbleTracker', 'zip', 'temp/RumbleTracker-helpers',
      'temp/RumbleTracker-launcher'].filter((f) => existsSync(path.join(dir, f))), [], 'all removed');
    assert.ok(existsSync(path.join(dir, 'temp', 'other.txt')), 'the rest of the temporary folder stays');
    assert.deepEqual([existsSync(path.join(dir, 'old', 'RumbleTracker')), existsSync(path.join(dir, 'old', 'keep.txt'))],
      [false, true], 'what a move left behind goes with its folder, and nothing outside a RumbleTracker folder');
    assert.ok(existsSync(path.join(dir, 'old2', 'RumbleTracker', 'Saves', 'my.txt')), 'nor a folder the player made in one');
    // (run again with nothing there: none of the folders has to exist)
    await run({ ...env, RT_NOTE: path.join(dir, 'appdata', 'RumbleTracker'), RT_LOCAL: path.join(dir, 'local', 'RumbleTracker'),
      RT_EXE: path.join(dir, 'zip', 'RumbleTracker.exe') }, 'uninstall.ps1');
    assert.ok(existsSync(path.join(dir, 'picked', 'mine.txt')), 'what else is in the picked folder stays');
    // next to the exe, the player's own files stay, and so does their folder; a folder under another name stays too
    await run({ ...env, RT_HOME: path.join(dir, 'custom'), RT_NOTE: '', RT_LOCAL: '',
      RT_EXE: path.join(dir, 'other', 'RumbleTracker.exe') }, 'uninstall.ps1');
    assert.ok(!existsSync(path.join(dir, 'other', 'RumbleTracker.exe')) && existsSync(path.join(dir, 'other', 'mine.txt')));
    assert.ok(existsSync(path.join(dir, 'other', 'README.md')), 'a README beside an exe with no notices folder stays');
    assert.ok(existsSync(path.join(dir, 'custom', 'names.json')), 'only a folder named RumbleTracker is removed whole');
  } finally {
    cleanup();
  }
});

test('uninstalling removes a junction inside the tracker\'s folder as a link, and never what it points to', {
  skip: !windows && 'Windows only', timeout: 60000 }, async () => {
  const { dir, file, cleanup } = scratchDir('rt-uninstall-');
  try {
    file('picked/RumbleTracker/data/names.json');
    file('precious/keep.txt');
    symlinkSync(path.join(dir, 'precious'), path.join(dir, 'picked', 'RumbleTracker', 'data', 'link'), 'junction');
    file('zip/RumbleTracker.exe');
    await run({ RT_FILES_ONLY: '1', RT_PARENT: '0', RT_HOME: path.join(dir, 'picked', 'RumbleTracker'), RT_NOTE: '', RT_LOCAL: '',
      RT_EXE: path.join(dir, 'zip', 'RumbleTracker.exe'), ...ownTemp(dir) }, 'uninstall.ps1');
    assert.ok(!existsSync(path.join(dir, 'picked', 'RumbleTracker')), 'the tracker\'s folder is gone');
    assert.ok(existsSync(path.join(dir, 'precious', 'keep.txt')), 'what the junction pointed to is not touched');
  } finally {
    cleanup();
  }
});

test('the integration script\'s helpers compile, and are kept where it is told', {
  skip: !windows && 'Windows only', timeout: 60000 }, async () => {
  // Only the helpers, as running the rest would create a shortcut and register a link type.
  const script = readFileSync(path.join(DESKTOP, 'integration.ps1'), 'utf8');
  const cut = script.indexOf('\n$exe = $env:RT_EXE');
  assert.ok(cut > 0, 'the script has changed: where its helpers end is not found');
  const helpersOnly = `${script.slice(0, cut)}\n[RtIntegration].Assembly.Location; 'compiled'`;
  const RT_HELPERS = path.join(DESKTOP, 'helpers.ps1');
  const { at, cleanup } = scratchDir('rt-helpers-');
  const run = (env) => new Promise((resolve, reject) => {
    execFile(POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded(helpersOnly)],
      { windowsHide: true, env: { ...process.env, RT_HELPERS, ...env } }, (e, stdout, stderr) => (e ? reject(new Error(stderr || e.message))
        : resolve(stdout)));
  });
  try {
    // (a folder with brackets in its name, which Add-Type can't write to by itself)
    const cache = at('a [b]');
    assert.match(await run({ RT_CACHE: '' }), /compiled/, 'without a place to keep them');
    assert.match(await run({ RT_CACHE: cache }), /compiled/);
    const dll = readdirSync(cache).find((f) => /^integration-[0-9a-f]{16}\.dll$/.test(f));
    assert.ok(dll, 'compiled into RT_CACHE');
    // (by the file's name: Windows may spell the temporary folder another way; helpers compiled in memory have no file)
    assert.ok((await run({ RT_CACHE: cache })).includes(dll), 'loaded from there the next time');
    // one that was changed since is not loaded: it is compiled again
    const changed = readFileSync(path.join(cache, dll));
    changed[changed.length - 1] ^= 1;
    writeFileSync(path.join(cache, dll), changed);
    assert.match(await run({ RT_CACHE: cache }), /compiled/);
    assert.notDeepEqual(readFileSync(path.join(cache, dll)), changed, 'compiled again over the changed one');
  } finally {
    cleanup();
  }
});

test('the launcher\'s pop-ups build, the question of the folder with the tracker\'s own folder picker', {
  skip: !windows && 'Windows only', timeout: 60000 }, async () => {
  // (named in full: where the temporary folder is given in Windows' short form, the pop-up names the long one)
  const { dir, cleanup } = scratchDir('rt-popup-');
  try {
    for (const name of ['Games', 'Apps', '$RECYCLE.BIN']) mkdirSync(path.join(dir, name));
    writeFileSync(path.join(dir, 'notes.txt'), 'x');
    const env = { RT_TITLE: 'Test', RT_HEAD: 'Where should the tracker keep its files?', RT_TEXT: 'One folder.', RT_CHECK: '1' };
    // (how a folder is listed, Windows' own and files left out, is pickers.test.mjs's: here, where the picker opens)
    // a folder that is not there yet, in a folder that is: that folder
    assert.equal(await run({ ...env, RT_KIND: 'ask', RT_FOLDER: path.join(dir, 'RumbleTracker') }, 'popup.ps1'),
      `built 2 folders in ${dir}`);
    // a folder that is not there, nor the one it would be in: the disks
    const nowhere = await run({ ...env, RT_KIND: 'ask', RT_FOLDER: path.join(dir, 'no', 'such') }, 'popup.ps1');
    assert.match(nowhere, /^built [1-9]\d* folders in $/);
    assert.equal(await run({ ...env, RT_KIND: 'message', RT_BUTTONS: 'Yes|No' }, 'popup.ps1'), 'built');
    assert.equal(await run({ ...env, RT_KIND: 'wait' }, 'popup.ps1'), 'built');
    // (Windows' own folder picker is left to the plain pop-up the launcher falls back on)
    assert.doesNotMatch(readFileSync(path.join(DESKTOP, 'popup.ps1'), 'utf8'), /FolderBrowserDialog/);
  } finally {
    cleanup();
  }
});
