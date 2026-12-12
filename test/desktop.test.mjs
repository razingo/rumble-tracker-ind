// The exe's PowerShell scripts, on Windows only. The window program loads WebView2 (npm run fetch-webview2 puts it in
// desktop/webview2/), compiles its helpers (once, when given a place to keep them), starts its tray icon and reports
// whether the game runs, uninstalling removes what it should, and the integration script's helpers compile.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFile } from 'node:child_process';
import { readFileSync, readdirSync, existsSync, mkdirSync, writeFileSync, symlinkSync, cpSync, utimesSync } from 'node:fs';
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

// The window program in its check mode, with what a test gives it.
const check = (env) => run({ RT_TITLE: 'Test', RT_EXE: process.execPath, RT_PARENT: String(process.pid), RT_CHECK: '1', RT_LIB: LIB,
  ...env });

test('the window loads WebView2 from a folder with brackets in its name', { skip: !windows && 'Windows only', timeout: 90000 },
  async () => {
    const { at, file, cleanup } = scratchDir('rt-window-');
    try {
      // one bracket alone, and a pair beside a folder they would match as a pattern
      file('Games o/Microsoft.Web.WebView2.Core.dll');
      for (const name of ['Games [old', 'Games [o]']) {
        const lib = at(name);
        cpSync(LIB, lib, { recursive: true });
        assert.equal((await check({ RT_LIB: lib })).trim(), 'built', name);
      }
    } finally {
      cleanup();
    }
  });

test('the window opens within the working area of its screen', { skip: !windows && 'Windows only', timeout: 90000 }, async () => {
  // "built" and then "bounds <x> <y> <width> <height> min <width> <height>"
  const bounds = async (area) => (await check({ RT_AREA: area })).split(/\r?\n/).find((l) => l.startsWith('bounds '))
    .match(/-?\d+/g).map(Number);
  // room for it all: 1440 x 900 in the middle, and the page's minimum width (1280) and its scrollbar
  const [x, y, w, h, minW, minH] = await bounds('0,0,1920,1040');
  assert.deepEqual([x, y, w, h, minH], [240, 70, 1440, 900, 600]);
  assert.ok(minW > 1290 && minW < 1330, `the minimum width: ${minW}`);
  // a 1080p laptop at 150%: nothing off screen, so the minimum gives way too (on a second screen, to the right)
  assert.deepEqual(await bounds('1920,0,1280,680'), [1920, 0, 1280, 680, 1280, 600]);
  // a 1366 x 768 screen: as large as it
  assert.deepEqual((await bounds('0,0,1366,728')).slice(0, 4), [0, 0, 1366, 728]);
});

test("the reason WebView2 can't be loaded arrives with its accented letters", { skip: !windows && 'Windows only', timeout: 60000 },
  async () => {
    const { at, cleanup } = scratchDir('rt-window-');
    try {
      assert.match(await check({ RT_LIB: at('Zażółć Ünï') }), /webview: .*Zażółć Ünï/);
    } finally {
      cleanup();
    }
  });

test('the window takes the WebView2 loader of its own processor', { skip: !windows && 'Windows only', timeout: 90000 }, async () => {
  const loader = async (arch) => (await check({ RT_ARCH: arch })).split(/\r?\n/).find((l) => l.startsWith('loader '));
  assert.equal(await loader('X64'), `loader ${LIB}`);
  assert.equal(await loader('Arm64'), `loader ${path.join(LIB, 'arm64')}`);
  // the machine a library is built for is in its PE header: 0x8664 is x64, 0xAA64 is ARM64
  for (const [dir, machine] of [[LIB, 0x8664], [path.join(LIB, 'arm64'), 0xAA64]]) {
    const dll = readFileSync(path.join(dir, 'WebView2Loader.dll'));
    assert.equal(dll.readUInt16LE(dll.readUInt32LE(0x3c) + 4), machine, dir);
  }
});

test('an error inside the window\'s events is told once and the window goes on, up to 10 different ones', {
  skip: !windows && 'Windows only', timeout: 60000,
}, async () => {
  const thrown = ['boom', 'boom', ...Array.from({ length: 11 }, (_, i) => `other ${i}`)];
  const lines = (await check({ RT_THROW: thrown.join('|') })).trim().split(/\r?\n/);
  assert.deepEqual(lines, ['built', 'problem boom', ...Array.from({ length: 9 }, (_, i) => `problem other ${i}`), 'went on']);
});

test('a WebView2 older than 111 gets the help window with its own words, and 111 on gets the window', {
  skip: !windows && 'Windows only', timeout: 90000,
}, async () => {
  const lines = async (version) => (await check({ RT_VERSION: version })).trim().split(/\r?\n/);
  for (const version of ['111.0.1661.41', '111.0.5563.0 beta', '158.0.4370.61']) assert.deepEqual(await lines(version), ['built'], version);
  const old = await lines('109.0.1518.78');
  assert.equal(old[0], 'webview: version 109.0.1518.78 is older than 111');
  assert.deepEqual(old.slice(1, 3), ['help: Your Microsoft Edge WebView2 is too old',
    'help: The tracker needs WebView2 111 or newer to show its window, and this PC has 109.0.1518.78. Update WebView2, then '
    + 'start the tracker again.']);
  assert.deepEqual(old.slice(3), ['help: WebView2 is the free Microsoft part of Windows that shows a web page inside a program window. '
    + 'Closing this window stops the tracker.', 'help: 1. Open this address in your browser:',
    'help: 2. Under Evergreen Bootstrapper, click Download, then run the downloaded file. For a PC with no internet, download '
    + 'the Evergreen Standalone Installer (x64, or ARM64 on an ARM PC) on another PC and run it on this one.',
    'help: 3. Start the tracker again.', "help: If Windows does not let you install it, ask the PC's administrator.",
    'help built']);
  assert.equal((await lines('110.0.1587.69'))[0], 'webview: version 110.0.1587.69 is older than 111');
});

/** What the tray icon's process reports about a game called `name`: its lines, and what it wrote to standard error. */
async function trayReports(name) {
  const child = spawn(POWERSHELL, windowArgs, {
    windowsHide: true,
    // (no window is opened: RT_SHOW unset)
    env: { ...process.env, RT_SCRIPT: path.join(DESKTOP, 'window.ps1'), RT_TITLE: 'Tray test', RT_LOOK: lookForScripts(),
      RT_TALK: talk.talkForScripts(),
      RT_DATA: process.cwd(), RT_EXE: process.execPath,
      RT_PARENT: String(process.pid), RT_GAME: name, RT_LIB: LIB, RT_PROFILE: process.cwd() },
  });
  let out = '', err = '';
  child.stdout.on('data', (c) => { out += c; });
  child.stderr.on('data', (c) => { err += c; });
  try {
    await until(() => /game [01]/.test(out), { tries: 2000, every: 20 });
    return { lines: out.split(/\r?\n/).filter(Boolean), err: err.replace(/^#< CLIXML\s*/, '').trim() };
  } finally {
    child.kill();
  }
}

test('the tray icon reports ready, then the game state', { skip: !windows && 'Windows only', timeout: 60000 }, async () => {
  // A game name that never runs, so the answer is known
  const none = await trayReports('NoSuchGameForTrayTest');
  assert.deepEqual(none.lines, ['game 0'], `stderr: ${none.err}`);
  assert.equal(none.err, '', 'no errors (the shutdown hook compiled)');
  // one that runs, in this session (this test's own program)
  assert.deepEqual((await trayReports('node')).lines, ['game 1']);
});

test('a game of another Windows session (another user\'s, on a shared PC) is not the player\'s game running', {
  skip: !windows && 'Windows only', timeout: 60000 }, async () => {
  // services.exe is only ever in Windows' own session 0, never in the one a player signs in to
  assert.deepEqual((await trayReports('services')).lines, ['game 0']);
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

test('uninstalling ends with a message: all removed, or what is left, one by one, and where the details are', {
  skip: !windows && 'Windows only', timeout: 90000 }, async () => {
  const { dir, file, at, cleanup } = scratchDir('rt-uninstall-msg-');
  const base = { RT_FILES_ONLY: '1', RT_PARENT: '0', RT_NOTE: '', RT_LOCAL: '', RT_TRIES: '1', ...ownTemp(dir) };
  let holder = null;
  mkdirSync(at('temp'));
  try {
    // everything goes: said so
    file('home/RumbleTracker/data/names.json');
    file('zip/RumbleTracker.exe');
    const said = at('said.txt');
    await run({ ...base, RT_HOME: path.join(dir, 'home', 'RumbleTracker'), RT_EXE: path.join(dir, 'zip', 'RumbleTracker.exe'),
      RT_MESSAGE_FILE: said }, 'uninstall.ps1');
    assert.equal(readFileSync(said, 'utf8').replace(/^\uFEFF/, '').trim(), 'The tracker was removed from this PC.');
    // a file another program holds open is left, and named in the message with the log's place
    file('home2/RumbleTracker/data/held.json');
    file('zip2/RumbleTracker.exe');
    const held = path.join(dir, 'home2', 'RumbleTracker', 'data', 'held.json');
    holder = spawn(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command',
      `$f = [IO.File]::Open($env:HELD, 'Open', 'Read', 'None'); 'held'; Start-Sleep -Seconds 60`],
    { windowsHide: true, env: { ...process.env, HELD: held } });
    await new Promise((resolve) => { holder.stdout.once('data', resolve); });
    const said2 = at('said2.txt');
    await run({ ...base, RT_HOME: path.join(dir, 'home2', 'RumbleTracker'), RT_EXE: path.join(dir, 'zip2', 'RumbleTracker.exe'),
      RT_MESSAGE_FILE: said2 }, 'uninstall.ps1');
    const text = readFileSync(said2, 'utf8').replace(/^\uFEFF/, '');
    assert.match(text, /^The tracker was removed, except for these, which another program had open\. You can delete them yourself:/);
    assert.ok(text.includes(path.join(dir, 'home2', 'RumbleTracker')), 'the folder that is left is named');
    assert.match(text, /The details are in .*RumbleTracker-uninstall\.log\./);
    assert.ok(!existsSync(path.join(dir, 'zip2', 'RumbleTracker.exe')), 'what could be removed is');
    assert.match(readFileSync(path.join(dir, 'temp', 'RumbleTracker-uninstall.log'), 'utf8'), /RumbleTracker/);
  } finally {
    holder?.kill();
    await new Promise((resolve) => { setTimeout(resolve, 300); });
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

test('a compile that was cut off leaves nothing behind for long, and helpers that can not be kept are said so', {
  skip: !windows && 'Windows only', timeout: 60000 }, async () => {
  const script = readFileSync(path.join(DESKTOP, 'integration.ps1'), 'utf8');
  const helpersOnly = `${script.slice(0, script.indexOf('\n$exe = $env:RT_EXE'))}\n'compiled'`;
  const { at, cleanup } = scratchDir('rt-helpers-left-');
  const run = (env) => new Promise((resolve, reject) => {
    execFile(POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded(helpersOnly)],
      { windowsHide: true, env: { ...process.env, RT_HELPERS: path.join(DESKTOP, 'helpers.ps1'), ...env } },
      (e, stdout, stderr) => (e ? reject(new Error(stderr || e.message)) : resolve({ stdout, stderr })));
  });
  try {
    const cache = at('cache');
    mkdirSync(cache);
    // what a hard kill left: a half-written copy, from a compile that began long ago, and one that began just now
    const old = path.join(cache, 'integration-0123456789abcdef.dll.4242.tmp');
    const fresh = path.join(cache, 'window-0123456789abcdef.dll.4343.tmp');
    for (const f of [old, fresh]) writeFileSync(f, 'half');
    const long = new Date(Date.now() - 3600 * 1000);
    utimesSync(old, long, long);
    assert.match((await run({ RT_CACHE: cache })).stdout, /compiled/);
    assert.equal(existsSync(old), false, 'the old leftover is gone');
    assert.equal(existsSync(fresh), true, 'one that may be a compile under way is left');
    // a place that can't be made (a file stands where the folder would go): compiled in memory, and said once
    writeFileSync(at('file'), 'x');
    const kept = await run({ RT_CACHE: path.join(at('file'), 'sub') });
    assert.match(kept.stdout, /compiled/);
    assert.match(kept.stderr, new RegExp(/Helpers: the compiled integration helper could not be kept \(.+\), /.source +
      /so it is compiled again at every start\. The window opens 1 to 2 seconds slower\./.source));
    assert.equal(kept.stderr.match(/Helpers:/g).length, 1);
    // no place named at all: nothing was to be kept, nothing is said
    assert.doesNotMatch((await run({ RT_CACHE: '' })).stderr, /Helpers:/);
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
