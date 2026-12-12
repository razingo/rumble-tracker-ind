// The tracker's day: when the save is read, when a backup is written and when not, how the game tables are loaded
// (and read anew when they are damaged), and how the tracker stops. main.mjs puts the parts together and runs the
// timers; the rules are here, with the clock, the waiting and the exit handed in, so the tests play a day without
// starting a tracker.
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { SECOND, HOUR } from '../web/scripts/lib/constants.js';
import { localDay } from '../web/scripts/lib/format.js';

export const SCANS_AFTER_EXIT = 6; // the game may still write its save while closing
export const LAST_READ_AFTER = 5 * SECOND; // one more read this long after the game closed, whatever the ticks did
export const BACKUP_CHECK_MS = HOUR; // how often it is looked whether today's backup was written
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
  // (events this version can't run are left out of the tables; the problem list says which, in one line)
  if (tables.skipped?.length) {
    errors.add('game data', `Left out of the game data, as this version of the tracker can't use them: ${
      tables.skipped.map((s) => `${s.name} (${s.problem})`).join(', ')}`);
  }
}

/**
 * The rules of a running tracker. Handed in:
 *   ctx                the tracker's context (its error log, whether a read runs, the game watch as ctx.game, a
 *                      restore that runs as ctx.restoring, a data file moved aside as damaged as ctx.dataDamaged)
 *   scan()             reads the save
 *   checkGameData()    looks whether the installed game is newer than the game data
 *   writeBackup()      writes today's backup and resolves to its file
 *   flush()            resolves when every queued write of the user's data is done
 *   busy()             the other work that runs now and is waited for before the backup when the tracker stops (a
 *                      round of notifications, a read of the game data), as promises
 *   exit(code)         ends the process
 *   now(), sleep(ms)   the clock and waiting; timers, the setInterval and clearInterval the tracker's timers use
 * Gives { onGame, scanTick, autoBackup, backupIfMissing, repeat, shutdown, backupsPaused(), stopping }.
 */
export function createLifecycle({ ctx, scan, checkGameData, writeBackup, flush, busy = () => [],
  exit = (code) => process.exit(code), now = Date.now, sleep = wait, log = console.log, timers = globalThis }) {
  let scansLeft = 0;
  let stopping = false;
  const running = []; // the tracker's timers, stopped when it stops

  /** Runs `fn` every `ms`, until the tracker stops. */
  function repeat(fn, ms) {
    if (!stopping) running.push(timers.setInterval(fn, ms));
  }

  // Reading the save. It only changes while Warcraft Rumble runs, so it is read at every tick then, a few more
  // times after the game closes, and not at all otherwise. While it isn't known whether the game runs (the watch
  // says neither), it is read all the time.

  /** The game started or closed. */
  function onGame(running) {
    if (stopping) return; // (a game started while the tracker stops is read by the next tracker)
    log(running ? 'Warcraft Rumble started: reading the save' : 'Warcraft Rumble closed: reading paused');
    if (running) scan();
    else {
      scansLeft = SCANS_AFTER_EXIT;
      checkGameData(); // the game may have been patched before this session
      // (the ticks after it may all fall on a read that was still running: this one is not left to them)
      sleep(LAST_READ_AFTER).then(() => { if (!stopping && ctx.game.running() === false) scan(); });
    }
    ctx.bump();
  }

  /**
   * The time for a read has come (every SCAN_MS). Returns whether the save was read. A tick that falls on a read
   * still running, or on a restore, reads nothing and counts for nothing.
   */
  function scanTick() {
    if (stopping || ctx.scan.scanning || ctx.restoring) return false;
    if (ctx.game.running() === false) {
      if (scansLeft <= 0) return false;
      scansLeft--;
    }
    scan();
    return true;
  }

  // Automatic backups, at start, every 24 hours, when the day has none yet (looked at every hour) and when the tracker
  // stops. They pause while a data file is moved aside as damaged, so the damage can't replace the last good backup of
  // the day: until the problems are cleared in Report a problem, or a backup is restored.
  const backupsPaused = () => Boolean(ctx.dataDamaged);
  if (backupsPaused()) log('Automatic backups paused: a data file was damaged at start');
  let lastBackupDay = null;

  /** Writes today's backup. Resolves to its file, or null when backups are paused or it could not be written. */
  async function autoBackup() {
    if (backupsPaused()) return null;
    try {
      const file = await writeBackup();
      lastBackupDay = localDay(new Date(now()));
      log(`Backup: ${path.basename(file)}`);
      return file;
    } catch (e) {
      log(`Backup failed: ${e.message}`);
      ctx.errorLog.add('backup', e.message);
      return null;
    }
  }

  /**
   * Stops the tracker, for Quit on the page or in the tray, Windows shutting down, or an app update. From the first
   * moment it is stopping (ctx.stopping: the server refuses changes) and its timers stop. Once a running read, a
   * restore and the other work that runs are done, today's backup is written, then every queued write is waited for,
   * and the process ends. All of it takes STOP_WITHIN at most: what is not done by then is left. A second call while
   * stopping does nothing.
   */
  async function shutdown(reason, code = 0) {
    if (stopping) return;
    stopping = true;
    ctx.stopping = true;
    log(reason);
    for (const timer of running.splice(0)) timers.clearInterval(timer);
    const deadline = now() + STOP_WITHIN;
    const left = () => sleep(Math.max(0, deadline - now()));
    while (ctx.scan.scanning && now() < deadline) await sleep(100);
    // (a restore writes its files one after another: they are not left half done)
    if (ctx.restoring) await Promise.race([ctx.restoring, left()]);
    await Promise.race([Promise.allSettled(busy()), left()]);
    await Promise.race([autoBackup(), left()]);
    await Promise.race([flush(), left()]);
    exit(code);
  }

  /** Writes today's backup when none was written today (the PC slept through the daily one, say). */
  const backupIfMissing = () => (!stopping && lastBackupDay !== localDay(new Date(now())) ? autoBackup() : null);

  return { onGame, scanTick, autoBackup, backupIfMissing, repeat, shutdown, backupsPaused, stopping: () => stopping };
}
