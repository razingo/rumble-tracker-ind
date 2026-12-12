// The server's shared state. Every module gets this one object, so the tests can build one from temporary folders.
import path from 'node:path';
import { createErrorLog } from './report.mjs';
import { readJson, isRecord } from './store.mjs';
import { host as appHost } from './host.mjs';
import { DEFAULT_PORT } from '../web/scripts/lib/constants.js';

/**
 * `root` is the app folder (server/, web/, gamedata/) and `data` the user's data folder. Returns the context, to which
 * main.mjs (and the tests' testContext) sets `tables` and `user` once they are loaded.
 */
export function createContext({ root, data, port = DEFAULT_PORT, standalone = false, appVersion = null, key = null,
  host = appHost }) {
  const errorLog = createErrorLog();
  const ctx = {
    paths: {
      ROOT: root,
      DATA: data,
      STATE: path.join(data, 'state'),         // scan snapshots per account
      PUBLIC: path.join(root, 'web'),
      GAMEDATA: path.join(data, 'gamedata'),   // game data read from the game install, served as /static/
      STATIC: path.join(root, 'gamedata'),     // the same from npm run build-gamedata, used where GAMEDATA has none
      UPDATE: path.join(data, 'update'),       // a downloaded app update
      BACKUPS: path.join(data, 'backups'),     // automatic backups
    },
    port, standalone, appVersion,
    host, // what only the launcher can do (host.mjs); a test gives a host of its own
    key, // the exe's window key: the API answers only requests that carry it (guard.mjs); null from source
    // Recent errors for Report a problem, without personal details and kept in memory only.
    errorLog,
    // The revision of what the page shows. It starts from the clock, so a restarted server never repeats one.
    rev: Date.now(),
    bump() { ctx.rev++; },
    tables: null,
    user: null,
    accounts: new Map(), // account id -> { snapshot, events, activeEvents, shop, pvp, … } (state/<id>.json)
    scan: { lastScan: null, lastError: null, lastErrorLog: null, gameBuild: null, scanning: false },
    // Reading the game data from the game install (gamedata.mjs): whether this tracker can, whether a read runs in
    // the background now (forTracker: because the tracker changed, not the game), and why the last one failed.
    gameData: { canBuild: false, reading: false, forTracker: false, error: null, folderWrong: false },
    // A newer version of the tracker (update/tracker-update.mjs; main.mjs makes the one that notifies and stops)
    appUpdate: null,
    official: false, // a released exe, which may replace itself with a newer release
    testBuild: false, // an exe built for trying the update by hand (update/tracker-update.mjs, updateSources)
    // A file of the player's was moved aside as damaged: automatic backups pause until the problems are cleared or a
    // backup is restored (lifecycle.mjs).
    dataDamaged: false,
    restoring: null, // a restore that runs: a promise (http/handlers.mjs)
    // Whether Warcraft Rumble runs, or null while that isn't known.
    game: { running: () => null },
    /**
     * Reads one of the player's files. A damaged file is moved aside and reported instead of stopping the tracker, and
     * so is one that holds something else than `shape(value)` passes (an object with named parts, unless given).
     * Such a file of the player's (not `scanFile`, one the next read rebuilds) pauses the automatic backups.
     */
    readUserJson: (p, fallback, shape = isRecord, { scanFile = false } = {}) => readJson(p, fallback, {
      shape,
      onCorrupt: (file, moved) => {
        const msg = `${path.basename(file)} was damaged and could not be read. It was moved to ${path.basename(moved)} `
          + 'in the tracker\'s folder. The tracker started without it. To get your data back, open Backup, then Restore an '
          + 'automatic backup.';
        console.log(msg);
        errorLog.add('data file', msg);
        if (!scanFile) ctx.dataDamaged = true;
      },
    }),
  };
  return ctx;
}
