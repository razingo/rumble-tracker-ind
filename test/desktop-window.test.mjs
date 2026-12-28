// The window (desktop/window.ps1) in its check mode, on Windows only: it loads WebView2 (npm run fetch-webview2 puts it
// in desktop/webview2/), is built and never shown, and compiles its helpers (once, when given a place to keep them).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync, cpSync } from 'node:fs';
import path from 'node:path';
import { LIB, run } from './desktop-scripts.mjs';
import { windows, scratchDir } from './helpers.mjs';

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
