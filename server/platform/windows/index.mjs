// What the tracker asks of Windows. platform/index.mjs says what each of these is to do.
import { execFile } from 'node:child_process';
import { access } from 'node:fs/promises';
import { EXPLORER } from './system.mjs';
import { places } from './places.mjs';
import { readRumblePrefs } from './prefs.mjs';
import { watchGame, watchGameFromTray, gameRunningOnce } from './watch.mjs';
import { showToast } from './toast.mjs';
import { readAutostart, setAutostart, refreshAutostart, autostartCommand } from './autostart.mjs';
import { internetProxy } from './proxy.mjs';

export const name = 'windows';
export const readSave = readRumblePrefs;
export { watchGame, watchGameFromTray, gameRunningOnce, places, internetProxy };
export const showNotification = showToast;
export const autostart = { command: autostartCommand, read: readAutostart, set: setAutostart, refresh: refreshAutostart };
/**
 * Shows a folder in Explorer. Explorer answers with an exit code of 1 even when it opened the folder, so only a
 * failure to start it is told of.
 */
export const openFolder = (folder) => {
  execFile(EXPLORER, [folder], (e) => { if (typeof e?.code === 'string') console.log(`Explorer could not be started: ${e.code}`); });
};
/** The disks that can be looked into now, as C:\ and so on (a drive without a disk in it is left out). */
export async function roots() {
  const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((letter) => `${letter}:\\`);
  const there = await Promise.all(letters.map((root) => access(root).then(() => true, () => false)));
  return letters.filter((_, i) => there[i]);
}
