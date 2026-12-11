// What the tracker reads from and writes to the Windows registry (server/platform/windows/autostart.mjs, places.mjs),
// against a scratch key of its own in the real registry, removed afterwards. Windows only. The names have accented and
// Polish letters, which the console's code page can't hold: reg.exe printed those wrongly and the tracker read them so.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { windows } from './helpers.mjs';
import { createAutostart, autostartCommand } from '../server/platform/windows/autostart.mjs';
import { readPlaces } from '../server/platform/windows/places.mjs';
import { REG } from '../server/platform/windows/system.mjs';

const ROOT = `HKCU\\Software\\RumbleTrackerTest-${process.pid}`;
const reg = (...args) => execFileSync(REG, args, { windowsHide: true, stdio: 'pipe' });
const EXE = 'C:\\Users\\Zoë Zażółć\\Games\\RumbleTracker.exe';

/** A scratch key for the test, gone when it ends. */
function scratch(t) {
  reg('add', ROOT, '/f');
  t.after(() => { try { reg('delete', ROOT, '/f'); } catch { /* it was not made */ } });
  return { run: `${ROOT}\\Run`, approved: `${ROOT}\\StartupApproved`, shell: `${ROOT}\\Shell` };
}

test('the Start with Windows entry of an exe with accented letters reads back as it was written', { skip: !windows }, async (t) => {
  const keys = scratch(t);
  const start = createAutostart({ key: keys.run, approvedKey: keys.approved });
  assert.equal(await start.set(true, EXE), true);
  assert.equal(await start.read(), autostartCommand(EXE));
  // (so the start-up refresh finds it right and leaves it alone)
  reg('add', keys.run, '/v', 'Other', '/t', 'REG_SZ', '/d', 'x', '/f');
  await start.refresh(EXE);
  assert.equal(await start.read(), autostartCommand(EXE));
});

test('the user\'s folders with accented letters are read from the registry as Windows has them', { skip: !windows }, async (t) => {
  const keys = scratch(t);
  reg('add', keys.shell, '/v', 'Personal', '/t', 'REG_SZ', '/d', 'C:\\Users\\Zoë\\OneDrive\\Dokumenty', '/f');
  reg('add', keys.shell, '/v', 'My Pictures', '/t', 'REG_SZ', '/d', 'C:\\Users\\Zażółć\\Obrazy', '/f');
  const found = await readPlaces(keys.shell, {}, 'C:\\Users\\Jo');
  assert.equal(found.find((p) => p.name === 'Documents').path, 'C:\\Users\\Zoë\\OneDrive\\Dokumenty');
  assert.equal(found.find((p) => p.name === 'Pictures').path, 'C:\\Users\\Zażółć\\Obrazy');
});

test('Start with Windows is off when Windows\' own Startup settings turned it off, ' +
  'and switching it on clears that', { skip: !windows }, async (t) => {
  const keys = scratch(t);
  const start = createAutostart({ key: keys.run, approvedKey: keys.approved });
  await start.set(true, EXE);
  assert.equal(await start.disabledInWindows(), false);
  // what Task Manager and Settings write when the entry is turned off: a first byte of 3
  reg('add', keys.approved, '/v', 'RumbleCollectionTracker', '/t', 'REG_BINARY', '/d', '030000000000000000000000', '/f');
  assert.equal(await start.disabledInWindows(), true);
  // the start-up refresh moves the path but does not turn it on again behind Windows' back
  await start.refresh('C:\\Games\\RumbleTracker.exe');
  assert.equal(await start.read(), autostartCommand('C:\\Games\\RumbleTracker.exe'));
  assert.equal(await start.disabledInWindows(), true);
  // switched on in the tracker's own Settings, it clears the mark
  assert.equal(await start.set(true, EXE), true);
  assert.equal(await start.disabledInWindows(), false);
  // and an even first byte (2, 6) is Windows' "enabled"
  reg('add', keys.approved, '/v', 'RumbleCollectionTracker', '/t', 'REG_BINARY', '/d', '020000000000000000000000', '/f');
  assert.equal(await start.disabledInWindows(), false);
});

test('switching Start with Windows off removes the entry, and is fine when there was none', { skip: !windows }, async (t) => {
  const keys = scratch(t);
  const start = createAutostart({ key: keys.run, approvedKey: keys.approved });
  assert.equal(await start.set(false, EXE), true);
  await start.set(true, EXE);
  assert.equal(await start.set(false, EXE), true);
  assert.equal(await start.read(), null);
});
