// The PC's time zone, by the name dates understand ('Europe/Warsaw'). Windows has names of its own for the zones, and
// its calendar (Windows 10 and later) says which IANA zone the PC's is.
import { execFile } from 'node:child_process';
import { POWERSHELL, powershellArgs } from './system.mjs';
import { SECOND } from '../../../web/scripts/lib/constants.js';

// (also whether "Adjust for daylight saving time automatically" is off, and the minutes from the PC's time to UTC)
const SCRIPT = `$zone = [Windows.Globalization.Calendar, Windows.Globalization, ContentType = WindowsRuntime]::new().GetTimeZone()
$pc = Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\TimeZoneInformation'
[Console]::Out.Write("$zone $([int]$pc.DynamicDaylightTimeDisabled) $($pc.Bias)")`;

/**
 * The zone in what the script wrote, or null. A PC kept off summer time goes by a fixed zone ('Etc/GMT-1'), as Node.js
 * does when it starts there; it has none for an offset of half an hour, and Node.js then goes by the zone's name too.
 * (The registry holds the minutes as 32 bits without a sign: 4294967236 is -60.)
 */
function zoneIn(out) {
  const [name, fixed, bias] = out.trim().split(' ');
  const hours = bias ? (Number(bias) | 0) / 60 : NaN;
  if (fixed !== '1' || !Number.isInteger(hours)) return name || null;
  return hours === 0 ? 'Etc/UTC' : `Etc/GMT${hours > 0 ? '+' : ''}${hours}`;
}

/** Asks Windows for the PC's time zone. Resolves to its name, or null without an answer. `run` is given by tests. */
export const timeZone = ({ run = execFile, env = process.env } = {}) => new Promise((resolve) => {
  run(POWERSHELL, powershellArgs(SCRIPT), { windowsHide: true, timeout: 15 * SECOND, env },
    (err, out) => resolve(err ? null : zoneIn(String(out))));
});
