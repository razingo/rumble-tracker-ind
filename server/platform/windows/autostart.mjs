// Start with Windows adds a value to the current user's Run key, which starts the exe in the tray without a window.
// Windows keeps a second note for each entry (StartupApproved\Run), where Task Manager, Windows' Startup settings and
// cleaners record that it is turned off; an entry that is there but turned off there starts nothing, so it counts as
// off. Running from source has no exe, so the option isn't offered there.
import { reg, regQuery } from './registry.mjs';

const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const APPROVED_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run';
const NAME = 'RumbleCollectionTracker';

/** The command Windows runs at sign-in. */
export const autostartCommand = (exe) => `"${exe}" --background`;

/**
 * Start with Windows as the keys name it (the tests give keys of their own): { read(), disabledInWindows(), set(on,
 * exe), refresh(exe) }.
 */
export function createAutostart({ key = RUN_KEY, approvedKey = APPROVED_KEY } = {}) {
  /** The registered command, or null. */
  async function read() {
    const r = await regQuery([key, '/v', NAME]);
    const m = r.ok && /REG_SZ\s+(.*)$/m.exec(r.out);
    return m ? m[1].trim() : null;
  }

  /**
   * Whether Windows' own Startup settings have it turned off: the first byte of the note is odd (3) then, even (2, 6)
   * if on.
   */
  async function disabledInWindows() {
    const r = await regQuery([approvedKey, '/v', NAME]);
    const m = r.ok && /REG_BINARY\s+([0-9a-f]{2})/i.exec(r.out);
    return m ? (parseInt(m[1], 16) & 1) === 1 : false;
  }

  const writeRun = (exe) => reg(['add', key, '/v', NAME, '/t', 'REG_SZ', '/d', autostartCommand(exe), '/f']);

  /**
   * Turns it on (for this exe) or off. Resolves to true on success. Turning it on also clears Windows' "turned off"
   * note.
   */
  async function set(on, exe) {
    if (on) {
      if (!(await writeRun(exe)).ok) return false;
      if (await disabledInWindows()) await reg(['delete', approvedKey, '/v', NAME, '/f']);
      return true;
    }
    if (!(await read())) return true;
    return (await reg(['delete', key, '/v', NAME, '/f'])).ok;
  }

  /**
   * If it is on but names another exe (the tracker was moved), points it at this one; a note of "off" stays as it is.
   */
  async function refresh(exe) {
    const cmd = await read();
    if (cmd && cmd !== autostartCommand(exe)) await writeRun(exe);
  }

  return { read, disabledInWindows, set, refresh };
}

export const { read: readAutostart, disabledInWindows, set: setAutostart, refresh: refreshAutostart } = createAutostart();
