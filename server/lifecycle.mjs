// The tracker's day: when the save is read, when a backup is written and when not, how the game tables are loaded
// (and read anew when they are damaged), and how the tracker stops. main.mjs puts the parts together and runs the
// timers; the rules are here, with the clock, the waiting and the exit handed in, so the tests play a day without
// starting a tracker.
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { SECOND } from '../web/scripts/lib/constants.js';

export const SCANS_AFTER_EXIT = 6; // the game may still write its save while closing
export const STOP_WITHIN = 15 * SECOND; // a stop that takes longer goes on without what is not done

/**
 * Loads the game tables. When what was read from the game is damaged, it is discarded and read anew, once: a second
 * failure is thrown. `tables` is ctx.tables, `gameData` what createGameData gives, `errors` the error log.
 */
export async function loadTables({ tables, gameData, errors, log = console.log }) {
  try {
    await tables.load();
  } catch (e) {
    log(`The game data could not be loaded (${e.message}); reading it again`);
    errors.add('game data', e.message);
    await gameData.discard();
    await gameData.firstRead();
    await tables.load();
  }
}

/**
 * The rules of a running tracker. Handed in:
 *   ctx                the tracker's context (its error log, whether a read runs, the game watch as ctx.game)
 *   scan()             reads the save
 *   checkGameData()    looks whether the installed game is newer than the game data
 *   writeBackup()      writes today's backup and resolves to its file
 *   flush()            resolves when every queued write of the user's data is done
 *   exit(code)         ends the process
 *   now(), sleep(ms)   the clock and waiting
 * Gives { onGame, scanTick, autoBackup, shutdown, backupsPaused, stopping }.
 */
export function createLifecycle({ ctx, scan, checkGameData, writeBackup, flush, exit = (code) => process.exit(code),
  now = Date.now, sleep = wait, log = console.log }) {
  let scansLeft = 0;
  let stopping = false;

  // Reading the save. It only changes while Warcraft Rumble runs, so it is read at every tick then, a few more
  // times after the game closes, and not at all otherwise. While it isn't known whether the game runs (the watch
  // says neither), it is read all the time.

  /** The game started or closed. */
  function onGame(running) {
    log(running ? 'Warcraft Rumble started: reading the save' : 'Warcraft Rumble closed: reading paused');
    if (running) scan();
    else {
      scansLeft = SCANS_AFTER_EXIT;
      checkGameData(); // the game may have been patched before this session
    }
    ctx.bump();
  }

  /** The time for a read has come (every SCAN_MS). Returns whether the save was read. */
  function scanTick() {
    if (stopping) return false;
    if (ctx.game.running() === false) {
      if (scansLeft <= 0) return false;
      scansLeft--;
    }
    scan();
    return true;
  }

  // Automatic backups, at start, every 24 hours and when the tracker stops. They pause when a data file was damaged
  // at start, so the damage can't replace the last good backup of the day.
  const backupsPaused = ctx.errorLog.list().some((e) => e.source === 'data file');
  if (backupsPaused) log('Automatic backups paused: a data file was damaged at start');

  /** Writes today's backup. Resolves to its file, or null when backups are paused or it could not be written. */
  async function autoBackup() {
    if (backupsPaused) return null;
    try {
      const file = await writeBackup();
      log(`Backup: ${path.basename(file)}`);
      return file;
    } catch (e) {
      log(`Backup failed: ${e.message}`);
      ctx.errorLog.add('backup', e.message);
      return null;
    }
  }

  /**
   * Stops the tracker, for Quit on the page or in the tray, Windows shutting down, or an app update: once a running
   * read is done, today's backup is written, then every queued write is waited for, and the process ends. All of it
   * takes STOP_WITHIN at most: what is not done by then is left. A second call while stopping does nothing.
   */
  async function shutdown(reason, code = 0) {
    if (stopping) return;
    stopping = true;
    log(reason);
    const deadline = now() + STOP_WITHIN;
    const left = () => sleep(Math.max(0, deadline - now()));
    while (ctx.scan.scanning && now() < deadline) await sleep(100);
    // (a restore writes its files one after another: they are not left half done)
    if (ctx.restoring) await Promise.race([ctx.restoring, left()]);
    await Promise.race([autoBackup(), left()]);
    await Promise.race([flush(), left()]);
    exit(code);
  }

  return { onGame, scanTick, autoBackup, shutdown, backupsPaused, stopping: () => stopping };
}
