// The tracker's server reads the game's save, keeps its history and serves the page on 127.0.0.1. From source, run
// npm start and open http://localhost:8765. This file puts the parts together and runs their timers; when the save is
// read, when a backup is written and how the tracker stops are the rules in lifecycle.mjs.
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createContext } from './context.mjs';
import { createLifecycle, loadTables, BACKUP_CHECK_MS } from './lifecycle.mjs';
import { host } from './host.mjs';
import { createTables } from './tables.mjs';
import { loadUserData } from './userdata.mjs';
import { readJson, flushWrites } from './store.mjs';
import { platform } from './platform/index.mjs';
import { createScanner } from './scan/scanner.mjs';
import { createGameData } from './gamedata.mjs';
import { createTrackerUpdate } from './update/tracker-update.mjs';
import { goalOver } from '../web/scripts/lib/reward-goal.js';
import { cleanUpdates } from './update/appupdate.mjs';
import { createNotifier } from './notifications/runner.mjs';
import { writeDailyBackup, removeLeftovers } from './backup.mjs';
import { createHttpServer } from './http/server.mjs';
import { DEFAULT_PORT, SECOND, MINUTE, HOUR, DAY, SCAN_MS } from '../web/scripts/lib/constants.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NOTIFY_MS = 30 * SECOND;
const GAME_DATA_CHECK_MS = 30 * MINUTE; // whether the installed game is a newer version than the game data
const UPDATE_CHECK_MS = DAY;
const BACKUP_MS = DAY;
// In RumbleTracker.exe the launcher has already attached to host.mjs with its options. From source, environment
// variables and defaults apply.
const STANDALONE = host.attached;

const PACKAGE = await readJson(path.join(ROOT, 'package.json'), {}).catch(() => ({}));
const ctx = createContext({
  root: ROOT,
  data: path.resolve(host.options.dataDir || process.env.RUMBLE_DATA_DIR || path.join(ROOT, 'data')),
  port: Number(host.options.port || process.env.RUMBLE_PORT || process.env.PORT || DEFAULT_PORT),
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
const scanner = createScanner(ctx, { readPrefs: platform.readSave });
const { scan } = scanner;
// (the history a read changed that waits to be written is written first: scanner.mjs)
const life = createLifecycle({ ctx, scan, checkGameData: () => gameData.check(),
  flush: () => scanner.flush().catch(() => {}).then(flushWrites),
  writeBackup: () => scanner.flush().catch(() => {}).then(() => writeDailyBackup(ctx.paths.BACKUPS, ctx.user.backupFiles())) });
const { shutdown, autoBackup } = life;
const onGameWatchFailed = (message) => {
  console.log(`Game check: ${message}; reading the save all the time`);
  ctx.errorLog.add('game check', message);
};
// In the exe the tray icon's process reports whether the game runs.
ctx.game = STANDALONE ? platform.watchGameFromTray(life.onGame, onGameWatchFailed)
  : platform.watchGame(life.onGame, onGameWatchFailed);
const gameRunning = async () => ctx.game.running() ?? platform.gameRunningOnce();
host.onQuit((reason) => shutdown(reason));
if (!STANDALONE) for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.on(sig, () => shutdown(`Stopped (${sig})`));

// Notifications, app updates
const notifier = createNotifier(ctx, { gameRunning });
const notify = () => notifier.tick().catch((e) => {
  console.log(`Notifications: ${e.message}`);
  ctx.errorLog.add('notifications', e.message);
});
ctx.appUpdate = createTrackerUpdate(ctx, { onNews: notify, shutdown });
const checkForUpdate = () => ctx.appUpdate.check();
cleanUpdates(ctx.paths.UPDATE); // a download the launcher already copied into place

// Start with Windows, in the exe only. The Run key always names the exe that is running.
const autostart = STANDALONE && platform.autostart ? {
  get: async () => (await platform.autostart.read()) === platform.autostart.command(process.execPath),
  set: (on) => platform.autostart.set(on, process.execPath),
} : null;
if (autostart) {
  platform.autostart.refresh(process.execPath).catch((e) => {
    console.log(`Start with Windows: ${e.message}`);
    ctx.errorLog.add('start with Windows', e.message);
  });
}

// The page is served first: the first scan can take a while (it reads the game's registry), and a window that opens
// meanwhile gets the tracker as it is so far, not a refused connection.
const server = createHttpServer(ctx, { shutdown, notifier, gameRunning, autostart, gameData });
server.on('error', cannotListen);
server.listen(ctx.port, '127.0.0.1', () => {
  console.log(`Rumble Collection Tracker running at http://localhost:${ctx.port}`);
  console.log(`Data folder: ${ctx.paths.DATA}`);
});

// Start
await scan();
// Only the count, as account names are chosen by the player and the log may be attached to bug reports.
console.log(`Accounts found: ${ctx.accounts.size}${ctx.scan.lastErrorLog ? ` (error: ${ctx.scan.lastErrorLog})` : ''}`);
autoBackup();
setInterval(autoBackup, BACKUP_MS);
setInterval(life.backupIfMissing, BACKUP_CHECK_MS);
setInterval(life.scanTick, SCAN_MS);
setInterval(notify, NOTIFY_MS);
notify();
// A reward goal ends with the run of its event it was set in (web/scripts/lib/reward-goal.js).
const endGoals = () => ctx.user.dropPlans((id, goal) => {
  const events = ctx.tables.events?.events;
  return goalOver(goal, events?.find?.((e) => e.id === id), Date.now(), events);
});
endGoals();
setInterval(endGoals, HOUR);
checkForUpdate();
setInterval(checkForUpdate, UPDATE_CHECK_MS);
gameData.check();
setInterval(() => gameData.check(), GAME_DATA_CHECK_MS);

// Closing the window keeps the tracker running in the tray, or quits it when that's the setting. With "Ask me" the page
// asked and saved the answer before the window closed (web/scripts/closing.js); without an answer it stays in the tray.
if (STANDALONE) host.onWindowClosed(() => { if (ctx.user.appSettings.closeWindow === 'quit') shutdown('Window closed'); });
