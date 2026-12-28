// The PC's time zone, by the name dates understand ('Europe/Warsaw'). Windows has names of its own for the zones, and
// its calendar (Windows 10 and later) says which IANA zone the PC's is.
import { execFile } from 'node:child_process';
import { POWERSHELL, powershellArgs } from './system.mjs';
import { SECOND } from '../../../web/scripts/lib/constants.js';

const SCRIPT = '[Console]::Out.Write([Windows.Globalization.Calendar, Windows.Globalization, ContentType = WindowsRuntime]'
  + '::new().GetTimeZone())';

/** Asks Windows for the PC's time zone. Resolves to its name, or null without an answer. `run` is given by tests. */
export const timeZone = ({ run = execFile, env = process.env } = {}) => new Promise((resolve) => {
  run(POWERSHELL, powershellArgs(SCRIPT), { windowsHide: true, timeout: 15 * SECOND, env },
    (err, out) => resolve(err ? null : String(out).trim() || null));
});
