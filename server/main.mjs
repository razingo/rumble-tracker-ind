// The tracker's server reads the game's save, keeps its history and serves the page on 127.0.0.1. From source, run
// npm start and open http://localhost:8765. This file puts the parts together and runs their timers; when the save is
// read, when a backup is written and how the tracker stops are the rules in lifecycle.mjs.
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createContext } from './context.mjs';
import { createLifecycle, loadTables, BACKUP_CHECK_MS } from './lifecycle.mjs';
import { host } from './host.mjs';
import throwaway from '../desktop/launcher/throwaway.cjs';
import ports from '../desktop/launcher/ports.cjs';
import { createTables } from './tables.mjs';
import { loadUserData } from './userdata.mjs';
import { readJson, flushWrites } from './store.mjs';
import { platform } from './platform/index.mjs';
import { createScanner } from './scan/scanner.mjs';
import { createGameData } from './gamedata.mjs';
import { createTrackerUpdate } from './update/tracker-update.mjs';
import { endGoals } from './goals.mjs';
import { cleanUpdates } from './update/appupdate.mjs';
import { createNotifier } from './notifications/runner.mjs';
import { createZoneWatch } from './zone.mjs';
import { writeDailyBackup, removeLeftovers } from './backup.mjs';
import { createHttpServer } from './http/server.mjs';
import { listen } from './listen.mjs';
import { startLine } from './report-facts.mjs';
import { DEFAULT_PORT, SECOND, MINUTE, HOUR, DAY, SCAN_MS } from '../web/scripts/lib/constants.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NOTIFY_MS = 30 * SECOND;
const GAME_DATA_CHECK_MS = 30 * MINUTE; // whether the installed game is a newer version than the game data
const ZONE_CHECK_MS = 30 * MINUTE; // whether the PC is in another time zone now
const UPDATE_CHECK_MS = DAY;
const BACKUP_MS = DAY;
// In RumbleTracker.exe the launcher has already attached to host.mjs with its options. From source, environment
// variables and defaults apply.
const STANDALONE = host.attached;
// The tests that start the server set RT_NO_SYSTEM: it then reads no registry, asks GitHub nothing and does not look
// whether the game runs, so a test does not depend on the PC it runs on. The launcher does not pass it on.
const NO_SYSTEM = process.env.RT_NO_SYSTEM === '1';
const system = NO_SYSTEM ? { ...platform, readSave: async () => ({}), watchGame: () => ({ running: () => false }),
  watchGameFromTray: () => ({ running: () => false }), gameRunningOnce: async () => false, timeZone: async () => null } : platform;
if (NO_SYSTEM) console.log("RT_NO_SYSTEM: the game's registry, GitHub and the game check are off");

const PACKAGE = await readJson(path.join(ROOT, 'package.json'), {}).catch(() => ({}));
const ctx = createContext({
  root: ROOT,
  data: path.resolve(host.options.dataDir || process.env.RUMBLE_DATA_DIR || path.join(ROOT, 'data')),
  // (a port is a whole number from 1 to 65535, as in the exe, other text is ignored; from source PORT counts too)
  port: Number(host.options.port) || ports.portOf(process.env.RUMBLE_PORT) || ports.portOf(process.env.PORT) || DEFAULT_PORT,
  standalone: STANDALONE,
  key: host.options.key || null,
  appVersion: PACKAGE.version || null,
});
// a released exe (tools/build-release.mjs marks the ones GitHub builds) may replace itself with a newer release
ctx.official = STANDALONE && PACKAGE.official === true;
ctx.testBuild = STANDALONE && PACKAGE.testBuild === true;
process.on('unhandledRejection', (e) => {
  console.log(`Unexpected error: ${e?.message || e}`);
  ctx.errorLog.add('server', e?.stack || String(e));
});
await mkdir(ctx.paths.STATE, { recursive: true });

// Game data, read from the game install: the first time behind a loading page, later in the background (gamedata.mjs)
ctx.tables = createTables(ctx.paths);
const gameData = await createGameData(ctx);
const checkGameData = () => (NO_SYSTEM ? null : gameData.check());
// A port that is taken (by another copy of the tracker, say) stops it with a plain message, whatever page was on it.
const cannotListen = (e) => {
  const msg = e.code === 'EADDRINUSE'
    ? `Port ${ctx.port} is already in use. Close the program using it, or start the tracker on another port (RUMBLE_PORT).`
    : `The tracker could not start listening: ${e.message}`;
  console.error(msg);
  ctx.errorLog.add('server', msg);
  process.exit(1);
};
await gameData.firstRead().catch((e) => (e.syscall === 'listen' ? cannotListen(e) : Promise.reject(e)));
if (!(await ctx.tables.hasGameData())) {
  console.error(`No game data in ${ctx.paths.GAMEDATA}, and nothing here to read it from the game with.`);
  process.exit(1);
}
await loadTables({ tables: ctx.tables, gameData, errors: ctx.errorLog });

// The user's data
ctx.user = await loadUserData(ctx);
removeLeftovers(ctx.paths.DATA, ctx.paths.BACKUPS).then((gone) => {
  if (gone.length) console.log(`Deleted what earlier versions left: ${gone.join(', ')}`);
});

// Reading the save, the automatic backups and stopping (lifecycle.mjs)
const scanner = createScanner(ctx, { readPrefs: system.readSave });
const { scan } = scanner;
let notifier = null; // (made below; a stop waits for its round of notifications)
// (the history a read changed that waits to be written is written first: scanner.mjs)
const life = createLifecycle({ ctx, scan, checkGameData,
  flush: () => scanner.flush().catch(() => {}).then(flushWrites),
  writeBackup: () => scanner.flush().catch(() => {}).then(() => writeDailyBackup(ctx.paths.BACKUPS, ctx.user.backupFiles())),
  busy: () => [notifier?.busy(), gameData.busy()].filter(Boolean) });
const { shutdown, autoBackup, repeat } = life;
const onGameWatchFailed = (message) => {
  console.log(`Game check: ${message}; reading the save all the time`);
  ctx.errorLog.add('game check', message);
};
// In the exe the tray icon's process reports whether the game runs.
ctx.game = STANDALONE ? system.watchGameFromTray(life.onGame, onGameWatchFailed)
  : system.watchGame(life.onGame, onGameWatchFailed);
const gameRunning = async () => ctx.game.running() ?? system.gameRunningOnce();
host.onQuit((reason) => shutdown(reason));
if (!STANDALONE) for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.on(sig, () => shutdown(`Stopped (${sig})`));
// Closing the window keeps the tracker running in the tray, or quits it when that's the setting. With "Ask me" the page
// asked and saved the answer before the window closed (web/scripts/closing.js); without an answer it stays in the tray.
// (set before the page is served: a window closed during the first read quits too)
if (STANDALONE) host.onWindowClosed(() => { if (ctx.user.appSettings.closeWindow === 'quit') shutdown('Window closed'); });
// An error nothing caught is noted in the log and in Report a problem, and the tracker goes on: one part that failed
// doesn't take the reading of the save and the backups down with it. (In the exe the launcher notes those that come
// before the server is loaded.)
process.on('uncaughtException', (e) => {
  console.log(`Unexpected error: ${e?.stack || e}`);
  ctx.errorLog.add('server', e?.stack || String(e));
});

// Notifications, app updates
notifier = createNotifier(ctx, { gameRunning });
const notify = () => notifier.tick().catch((e) => {
  console.log(`Notifications: ${e.message}`);
  ctx.errorLog.add('notifications', e.message);
});
ctx.appUpdate = createTrackerUpdate(ctx, { onNews: notify, shutdown });
const checkForUpdate = () => (NO_SYSTEM ? null : ctx.appUpdate.check());
const zone = createZoneWatch({ ask: system.timeZone });
const checkZone = async () => { if (await zone.check()) notify(); }; // (quiet hours may be over there)
cleanUpdates(ctx.paths.UPDATE); // a download the launcher already copied into place

// Start with Windows, in the exe only. The Run key always names the exe that is running, and never Node.js itself (the
// tests start the server attached as the exe does: test/fake-launcher.mjs). From a place Windows clears (the temporary
// folder, a zip) it is not written, and not turned on from Settings.
const IN_EXE = STANDALONE && !/^node(\.exe)?$/i.test(path.basename(process.execPath));
const CLEARED = IN_EXE && throwaway.isThrowAway(process.execPath);
const autostart = IN_EXE && platform.autostart ? {
  // (on in the tracker's sense: the entry is there and Windows' own Startup settings have not turned it off)
  get: async () => (await platform.autostart.read()) === platform.autostart.command(process.execPath)
    && !(await platform.autostart.disabledInWindows()),
  disabledInWindows: async () => (await platform.autostart.read()) === platform.autostart.command(process.execPath)
    && platform.autostart.disabledInWindows(),
  set: (on) => platform.autostart.set(on, process.execPath),
  refusal: () => (CLEARED ? throwaway.SWITCH_REFUSED : null),
} : null;
if (autostart && !CLEARED) {
  platform.autostart.refresh(process.execPath).catch((e) => {
    console.log(`Start with Windows: ${e.message}`);
    ctx.errorLog.add('start with Windows', e.message);
  });
}

// The page is served first: the first scan can take a while (it reads the game's registry), and a window that opens
// meanwhile gets the tracker as it is so far, not a refused connection.
const server = createHttpServer(ctx, { shutdown, notifier, gameRunning, autostart, gameData });
// (in the exe a port taken at the last moment is handed to the launcher, which gives the next free one: listen.mjs)
if (!await listen(server, ctx).catch(cannotListen)) await new Promise(() => {}); // (the launcher took over)
console.log(`Rumble Collection Tracker running at http://localhost:${ctx.port}`);
console.log(`The tracker's folder: ${ctx.paths.DATA}`);
console.log(startLine({ version: ctx.appVersion, exe: process.execPath, standalone: STANDALONE,
  gameFound: !!(await gameData.gameFolder().catch(() => '')) }));
// The server failing later, while the tracker runs: it stops the normal way, with its backup and writes.
server.on('error', (e) => {
  console.log(`The server stopped working: ${e.message}`);
  ctx.errorLog.add('server', `The server stopped working: ${e.message}`);
  shutdown('The server stopped working', 1);
});

// Start: the timers first, then the first read. A part of it that fails is noted (in the log, and in Report a problem
// as "start"), and the rest of the tracker keeps running. Once the tracker stops, what is left of it is not begun.
// A reward goal ends with the run of its event it was set in (web/scripts/lib/reward-goal.js).
const endOldGoals = () => endGoals(ctx);
const startPart = async (part) => {
  if (life.stopping()) return; // (the window was closed with "Quit" during the first read)
  try {
    await part();
  } catch (e) {
    console.log(`Part of the start failed: ${e?.stack || e}`);
    ctx.errorLog.add('start', e?.message || String(e));
  }
};
repeat(autoBackup, BACKUP_MS);
repeat(life.backupIfMissing, BACKUP_CHECK_MS);
repeat(life.scanTick, SCAN_MS);
repeat(notify, NOTIFY_MS);
repeat(endOldGoals, HOUR);
repeat(checkForUpdate, UPDATE_CHECK_MS);
repeat(checkGameData, GAME_DATA_CHECK_MS);
repeat(checkZone, ZONE_CHECK_MS);
await startPart(async () => {
  await scan();
  // Only the count, as account names are chosen by the player and the log may be attached to bug reports.
  console.log(`Accounts found: ${ctx.accounts.size}${ctx.scan.lastErrorLog ? ` (error: ${ctx.scan.lastErrorLog})` : ''}`);
});
for (const part of [autoBackup, notify, endOldGoals, checkForUpdate, checkGameData, checkZone]) startPart(part);
