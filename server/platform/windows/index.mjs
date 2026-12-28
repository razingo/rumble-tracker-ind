// What the tracker asks of Windows. platform/index.mjs says what each of these is to do.
import { execFile } from 'node:child_process';
import { access } from 'node:fs/promises';
import { EXPLORER, DRIVE_WAIT_MS } from './system.mjs';
import { places } from './places.mjs';
import { readRumblePrefs } from './prefs.mjs';
import { watchGame, watchGameFromTray, gameRunningOnce } from './watch.mjs';
import { showToast } from './toast.mjs';
import { readAutostart, setAutostart, refreshAutostart, autostartCommand, disabledInWindows } from './autostart.mjs';
import { internetProxy } from './proxy.mjs';
import { timeZone as askZone } from './zone.mjs';

export const name = 'windows';
export const readSave = readRumblePrefs;
export { watchGame, watchGameFromTray, gameRunningOnce, places, internetProxy };
export const timeZone = () => askZone();
export const showNotification = showToast;
export const autostart = {
  command: autostartCommand, read: readAutostart, set: setAutostart, refresh: refreshAutostart, disabledInWindows,
};
/**
 * Shows a folder in Explorer. Explorer answers with an exit code of 1 even when it opened the folder, so only a
 * failure to start it is told of: the promise rejects with a sentence for the player then (`exec` is execFile, unless a
 * test gives its own).
 */
export const openFolder = (folder, exec = execFile) => new Promise((resolve, reject) => {
  exec(EXPLORER, [folder], (e) => {
    if (typeof e?.code !== 'string') return resolve(true);
    console.log(`Explorer could not be started: ${e.code}`);
    reject(new Error(`Explorer could not be opened. Open the folder yourself: ${folder}`));
  });
});
/** Windows' own Startup apps page, where an entry that is turned off can be turned on. */
export const openStartupSettings = (exec = execFile) => new Promise((resolve, reject) => {
  exec(EXPLORER, ['ms-settings:startupapps'], (e) => {
    if (typeof e?.code !== 'string') return resolve(true);
    console.log(`Windows' Startup settings could not be opened: ${e.code}`);
    reject(new Error('Windows\' Startup settings could not be opened. Open Settings, Apps, then Startup yourself.'));
  });
});
/**
 * The disks that can be looked into now, as C:\ and so on (a drive without a disk in it is left out, and so is one that
 * does not answer within DRIVE_WAIT_MS: a network drive whose server is gone can take minutes to say so). `access` and
 * `wait` (ms) are what looks and how long, unless a test gives its own.
 */
export async function roots({ access: look = access, wait = DRIVE_WAIT_MS } = {}) {
  const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((letter) => `${letter}:\\`);
  const there = await Promise.all(letters.map((root) => new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), wait);
    look(root).then(() => true, () => false).then((ok) => { clearTimeout(timer); resolve(ok); });
  })));
  return letters.filter((_, i) => there[i]);
}
