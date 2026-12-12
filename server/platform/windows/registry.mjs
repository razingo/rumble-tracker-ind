// Reading the registry with reg.exe. It prints in the console's code page (437 or 850 on most PCs), which has no room
// for many letters: "Zoë" came out as another character and Polish letters as plain ones, and read as UTF-8 that was
// wrong either way. So a read runs through cmd with the UTF-8 code page switched on for that one command (the PC's own
// setting is not changed), and what comes back is UTF-8. Writes need none of this, as the arguments reach reg.exe
// whole.
import { execFile } from 'node:child_process';
import { CMD, REG } from './system.mjs';
import { SECOND } from '../../../web/scripts/lib/constants.js';

/**
 * Runs `reg` with `args` (a write, or a command whose output isn't read): resolves to { ok, out }.
 * `exec` is child_process.execFile (the tests hand in another).
 */
export const reg = (args, exec = execFile) => new Promise((resolve) => {
  exec(REG, args, { windowsHide: true, timeout: 10 * SECOND }, (err, out) => resolve({ ok: !err, out: out || '' }));
});

/** One argument as cmd reads it. Only keys, value names and the like come here, never text of a user's. */
const quoted = (arg) => `"${String(arg).replace(/"/g, '')}"`;

/** `reg query` with `args` (a key, and /v and a name, say), as { ok, out } with the output as it is, in UTF-8. */
export const regQuery = (args, exec = execFile) => new Promise((resolve) => {
  const line = `chcp 65001>nul & ${quoted(REG)} query ${args.map(quoted).join(' ')}`;
  exec(CMD, ['/d', '/s', '/c', `"${line}"`], { windowsHide: true, timeout: 10 * SECOND, windowsVerbatimArguments: true,
    encoding: 'utf8' }, (err, out) => resolve({ ok: !err, out: out || '' }));
});
