// Whether the exe runs from a place Windows clears: the temporary folder, which is also where Explorer unpacks a zip
// into when an exe is opened from inside it (a folder named Temp1_<zip's name>.zip). Start with Windows, the Start menu
// shortcut and the notification link would point there, and break when it is cleared. A part of the launcher
// (desktop/launcher.cjs), also used by the server.
'use strict';
const path = require('node:path');

/** What the pop-up says at each start from such a place, and what Settings answers to Start with Windows there. */
const WARNING = { head: 'Keep RumbleTracker.exe in a folder you will not clean up.',
  text: 'It is running from a temporary folder (or from inside a zip), so Start with Windows, the Start menu shortcut and '
    + 'notification clicks are not set up until you move it. Copy RumbleTracker.exe to a folder such as '
    + 'D:\\Games\\RumbleTracker, and start it from there.' };
const SWITCH_REFUSED = 'Not saved. Move RumbleTracker.exe out of the temporary folder first, then turn this on.';

const whole = (p) => path.win32.resolve(String(p)).replace(/[\\/]+$/, '').toLowerCase();

/**
 * Whether `exe` is in a throw-away place. `env` is the environment (TEMP, TMP, LOCALAPPDATA name the temporary
 * folder).
 */
function isThrowAway(exe, env = process.env) {
  const file = whole(exe);
  const temps = [env.TEMP, env.TMP, env.LOCALAPPDATA && path.win32.join(env.LOCALAPPDATA, 'Temp')].filter(Boolean).map(whole);
  if (temps.some((t) => file.startsWith(`${t}\\`))) return true;
  return file.split('\\').some((part) => /^temp\d+_.*\.zip$/.test(part));
}

module.exports = { isThrowAway, WARNING, SWITCH_REFUSED };
