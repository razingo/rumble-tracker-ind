// The parts that differ by system (server/platform): Windows and a system without code of its own offer the same,
// and where Windows notes the user's folders.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { autostartCommand } from '../server/platform/windows/autostart.mjs';
import { platform } from '../server/platform/index.mjs';
import * as windows from '../server/platform/windows/index.mjs';
import * as none from '../server/platform/none.mjs';
import { parsePlaces } from '../server/platform/windows/places.mjs';
import { own } from './helpers.mjs';

test('every system offers the same things', () => {
  const names = Object.keys(windows).sort();
  assert.deepEqual(Object.keys(none).sort(), names);
  for (const name of names) {
    if (name === 'name' || name === 'autostart') continue;
    assert.equal(typeof windows[name], 'function', name);
    assert.equal(typeof none[name], 'function', name);
  }
  assert.deepEqual(Object.keys(windows.autostart).sort(), ['command', 'disabledInWindows', 'read', 'refresh', 'set']);
  assert.equal(platform, process.platform === 'win32' ? windows : none);
});

test('a system without code of its own reads no save and shows nothing, and says so', async () => {
  await assert.rejects(none.readSave(), /can't read the game's saved data on this system/);
  assert.equal(none.watchGame(() => {}).running(), null);
  assert.equal(none.watchGameFromTray(() => {}).running(), null);
  assert.equal(await none.gameRunningOnce(), false);
  assert.equal(await none.showNotification('a', 'b'), false);
  assert.equal(none.autostart, null);
});

test('the user\'s own folders are where Windows notes them, and where they are at first when it notes nothing', () => {
  const env = { USERPROFILE: 'C:\\Users\\Jo', OneDrive: 'D:\\Cloud' };
  const home = 'C:\\Users\\Jo';
  const out = ['', 'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\User Shell Folders',
    '    Desktop    REG_EXPAND_SZ    %USERPROFILE%\\Desktop',
    '    Personal    REG_EXPAND_SZ    %onedrive%\\My    Documents', // (moved, and with spaces in its name)
    '    {374DE290-123F-4565-9164-39C4925E467B}    REG_SZ    E:\\Downloads\\',
    '    My Pictures    REG_EXPAND_SZ    %NOSUCH%\\Pictures',
    '    My Music    REG_DWORD    0x1', ''].join('\r\n');
  assert.deepEqual(parsePlaces(out, env, home), [
    { name: 'Desktop', path: 'C:\\Users\\Jo\\Desktop' },
    { name: 'Documents', path: 'D:\\Cloud\\My    Documents' },
    { name: 'Downloads', path: 'E:\\Downloads\\' },
    { name: 'Pictures', path: 'C:\\Users\\Jo\\Pictures' }, // a name that can't be filled in: the usual place
    { name: 'Music', path: 'C:\\Users\\Jo\\Music' },
    { name: 'Videos', path: 'C:\\Users\\Jo\\Videos' },
  ]);
  // nothing read at all
  assert.deepEqual(parsePlaces('', env, home).map((p) => p.path), ['Desktop', 'Documents', 'Downloads', 'Pictures', 'Music',
    'Videos'].map((name) => `C:\\Users\\Jo\\${name}`));
});

test('Start with Windows runs the exe in quotes with the flag the launcher starts without a window for', () => {
  // (the launcher is one file of the exe, which can't be loaded here: its source is read for the flag)
  const cmd = autostartCommand('C:\\Users\\Some One\\Rumble Tracker\\RumbleTracker.exe');
  assert.equal(cmd, '"C:\\Users\\Some One\\Rumble Tracker\\RumbleTracker.exe" --background');
  const flag = cmd.split(' ').pop();
  assert.match(readFileSync(own('desktop/launcher.cjs'), 'utf8'), new RegExp(`args\\.has\\('${flag}'\\)`), 'the launcher reads the flag');
});

test('Explorer is opened for a folder, and a failure to start it is said in a sentence', async () => {
  const exec = (code) => (file, args, done) => done(code === null ? null : Object.assign(new Error('x'), { code }));
  assert.equal(await windows.openFolder('D:\\Games', exec(null)), true);
  // (Explorer answers with an exit code of 1 when it opened the folder: that is no failure)
  assert.equal(await windows.openFolder('D:\\Games', exec(1)), true);
  await assert.rejects(windows.openFolder('D:\\Games', exec('ENOENT')),
    /Explorer could not be opened\. Open the folder yourself: D:\\Games/);
  await assert.rejects(windows.openStartupSettings(exec('ENOENT')), /Startup settings could not be opened/);
  assert.equal(await windows.openStartupSettings(exec(null)), true);
  await assert.rejects(none.openStartupSettings(), /no Startup settings/);
});
