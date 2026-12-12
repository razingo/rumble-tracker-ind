// The tracker reads its game data from the Warcraft Rumble installed on this PC (tools/gamedata/build.mjs).
//   The first time, there is nothing to show yet: a page on the tracker's port has a bar that fills with each finished
//   step, and the tracker starts when it is done. What the player can fix is shown there and tried again every 15
//   seconds; when the game is not found, the page asks for its folder (game/folder.mjs).
//   Later, it is read again when the installed game is another version than the one it was read from. After a new
//   version of the tracker, only the steps that changed are run again, and the ones after them whose input came out
//   different. Either happens in the background, at low priority, while the tracker shows what it has; the new data
//   takes the old one's place once it is whole, and the open page loads it.
// A build goes into a folder beside the data and replaces it at the end, so a failed one leaves the data as it was.
import path from 'node:path';
import { rm, cp, stat, rename, readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { briefError } from './report.mjs';
import { createFirstStartPage } from './first-start.mjs';
import { replaceFolder } from './store.mjs';
import { createTables } from './tables.mjs';
import { host } from './host.mjs';
import { listen } from './listen.mjs';
import { givenGameFolder, setGameFolder } from './game/folder.mjs';
import { SECOND, HOUR } from '../web/scripts/lib/constants.js';

const RETRY_MS = 15 * SECOND;
// The first start stops trying by itself after this many failed reads in a row, and waits for its Try again button
// (or a folder given): a read that fails for a reason nobody fixes would go on for ever.
export const FIRST_READ_TRIES = 3;
const AFTER_FAILURE_MS = HOUR; // a background read that failed is not tried again sooner
// What a failed read tells the player, where the reason is not one they can fix themselves: after a game patch, the
// game's files may be in a form this version of the tracker does not know yet. What went wrong is in the log: Report a
// problem can't be reached from the first start's page, so it says where. (The banner has its own words.)
const UNREAD = 'The game data could not be read. If this started with a game patch, a newer version of the tracker '
  + 'may be able to read it. The details are in tracker.log, in the tracker\'s folder. Open it from the tray icon: right-click '
  + 'it, then Open the tracker\'s folder.';

/**
 * The game data's part of the tracker: firstRead() before the tables are loaded, check() whenever a newer game may be
 * there. `builder` is tools/gamedata/build.mjs (given by tests; an app folder without it, as in tests, builds nothing);
 * `showWindow` brings the exe's window to the front (given by tests); `retryMs`, the first start's wait between reads;
 * `quit` stops the tracker from the first start's Quit button (given by tests).
 * ctx.gameData tells the page what is going on: { canBuild, reading, forTracker, error, folderWrong }.
 */
export async function createGameData(ctx, { builder, showWindow, retryMs = RETRY_MS, quit = quitNow } = {}) {
  const { paths, errorLog } = ctx;
  // (an app folder without the builder builds nothing; one whose builder fails to load says why, in the log)
  builder ??= await import(pathToFileURL(path.join(paths.ROOT, 'tools', 'gamedata', 'build.mjs')).href).catch((e) => {
    if (e?.code !== 'ERR_MODULE_NOT_FOUND' || !String(e.message).includes('build.mjs')) {
      console.log(`The game data builder could not be loaded: ${e?.message || e}`);
      errorLog.add('game data', `The game data builder could not be loaded: ${e?.message || e}`);
    }
    return null;
  });
  const out = paths.GAMEDATA, stage = `${out}-new`, work = path.join(paths.DATA, 'gamedata-build');
  const status = ctx.gameData;
  status.canBuild = !!builder;
  await recover(out, stage);
  let reported = null; // the last failure noted in the problem list, so a read that keeps failing is noted once
  const findGame = async () => builder.findGame(await givenGameFolder(ctx));
  let failedAt = 0;

  /**
   * Reads the game data from `game` and puts it in place. `due` is 'all', or the steps to run again (stepsDue): those
   * are run on a copy of the data there is.
   */
  async function build(game, due = 'all', onStep) {
    await rm(stage, { recursive: true, force: true });
    if (due !== 'all' && await stat(path.join(out, 'gamedata.json')).catch(() => null)) await cp(out, stage, { recursive: true });
    else due = 'all';
    const r = await builder.buildGameData({ game, out: stage, work, due, log: console.log, onStep });
    // (the new data is loaded where it was built before it takes the old one's place, and once more in its place:
    // the old data is only let go of once the tracker has the new one)
    await createTables({ GAMEDATA: stage, STATIC: paths.STATIC }).load();
    await replaceFolder(stage, out, { check: loaded });
    console.log(`Game data read for ${r.gameBuild} (${r.steps.length} steps)${r.missing?.length
      ? `; ${r.missing.length} images the game files did not have` : ''}`);
    return r;
  }

  /** The first read, behind the loading page. Returns at once when there is game data, or nothing to build it with. */
  async function firstRead() {
    if (!builder || await ctx.tables.hasGameData()) return;
    // noGame: the game was not found, so the page asks for its folder; folderError: what was wrong with the one given;
    // stopped: it failed FIRST_READ_TRIES times in a row and waits for Try again
    const page = { done: 0, total: 0, label: '', error: null, noGame: false, folderError: '', stopped: false };
    let game = await findGame();
    let retryNow = () => {}; // cuts the wait before the next try short
    let tries = 0; // failed reads in a row
    const boot = createFirstStartPage(ctx, { page, showWindow, onRetry: () => retryNow(), onQuit: quit, onFolder: async (dir) => {
      game = await setGameFolder(ctx, dir) || await findGame();
      tries = 0;
      retryNow();
    } });
    if (!await listen(boot, ctx)) return new Promise(() => {}); // (the launcher took over, and this process ends)
    console.log('First start: reading the game data from the game install');
    for (;;) {
      try {
        await build(game, 'all', (done, total, label) => Object.assign(page, { done, total, label }));
        break;
      } catch (e) {
        console.log(`Reading the game data failed: ${e.message}`);
        note(e);
        page.error = e instanceof builder.BuildError ? e.message : UNREAD;
        page.noGame = !!e.needsFolder;
        // (a game not found waits for its folder, and looks again every 15 seconds all the same)
        page.stopped = !page.noGame && ++tries >= FIRST_READ_TRIES;
        const wait = new AbortController();
        retryNow = () => wait.abort();
        await (page.stopped ? new Promise((resolve) => wait.signal.addEventListener('abort', resolve))
          : sleep(retryMs, null, { signal: wait.signal }).catch(() => {}));
        if (page.stopped) tries = 0;
        if (page.noGame || page.stopped) game = await findGame();
        Object.assign(page, { done: 0, total: 0, label: '', error: null, noGame: false, stopped: false });
      }
    }
    await new Promise((resolve) => {
      boot.close(resolve);
      boot.closeAllConnections();
    });
  }

  /**
   * Reads the game data again in the background when the installed game is another version than the data's, or the
   * steps a new version of the tracker changed. One at a time: a check asked for while one runs joins it. Resolves
   * once the check, and the read it started, are over.
   */
  let checking = null, again = false;
  function check({ retry = false } = {}) {
    if (retry) {
      failedAt = 0; // something changed that a failed read may have wanted (the game's folder)
      again = !!checking; // (a check that runs now looked before the change: another follows it)
    }
    checking ??= run().finally(() => {
      checking = null;
      if (again) {
        again = false;
        check();
      }
    });
    return checking;
  }
  async function run() {
    if (!builder || Date.now() - failedAt < AFTER_FAILURE_MS) return;
    const game = await findGame();
    // (the game's folder given, or found, holds no game: the banner sends the player to Settings for it. A version
    // file that is there but can't be read is a game being patched, not a wrong folder.)
    let wrong = !game;
    try {
      if (game) builder.gameVersion(game);
    } catch (e) {
      wrong = e?.code === 'ENOENT';
    }
    if (wrong !== !!status.folderWrong) {
      status.folderWrong = wrong;
      ctx.bump();
    }
    let due;
    try {
      due = builder.stepsDue(game, ctx.tables.gameData);
    } catch (e) {
      // (the game's version file can't be read while a patch rewrites it: the next check looks again)
      console.log(`Game data: the game's version could not be read (${e.message})`);
      return;
    }
    if (!due.length) return;
    // (the same game as the data's: it is the tracker that changed, whether it reads some steps anew or all of them.
    // Where the game is not found, there is no version to read: the build below says what is wrong.)
    let version = null;
    try {
      version = builder.gameVersion(game);
    } catch {
      // no game here
    }
    const sameGame = version !== null && ctx.tables.gameData?.gameBuild === version;
    // (data of this game that was read in part, some of the game's files being held then: read again quietly)
    const partial = sameGame && !!ctx.tables.gameData?.partial;
    Object.assign(status, { reading: !partial, forTracker: sameGame, error: null });
    ctx.bump();
    console.log(partial ? 'Game data: reading again what could not be read last time'
      : !sameGame ? `Game data: reading it for the game's version ${version ?? '(not found)'}`
        : `Game data: this version of the tracker reads ${due === 'all' ? 'all of it' : due.join(', ')} anew`);
    try {
      await build(game, due);
      reported = null;
    } catch (e) {
      failedAt = Date.now();
      status.error = e instanceof builder.BuildError ? e.message : briefError(e);
      console.log(`Reading the game data failed: ${e.message}`);
      note(e);
    }
    Object.assign(status, { reading: false, forTracker: false });
    ctx.bump();
  }

  /** Notes a failed read in the problem list, as one line, and only when it is not the one noted last. */
  function note(e) {
    const line = String(e.message).split(/\r?\n/).find((l) => l.trim()) || 'The game data could not be read.';
    if (line === reported) return;
    reported = line;
    errorLog.add('game data', line);
  }

  /** Loads the tables from the data just put in place (throws when they can't be: the old data goes back). */
  async function loaded() {
    if (await ctx.tables.hasGameData()) await ctx.tables.load();
  }

  /** Forgets data that could not be loaded, so firstRead() reads it anew. */
  const discard = () => rm(out, { recursive: true, force: true });

  /** The game's folder in use, or '' when the game is not found. */
  const gameFolder = async () => (builder ? await findGame() || '' : '');

  /** The check (and read) that runs now, if any (waited for when the tracker stops: server/lifecycle.mjs). */
  const busy = () => checking;

  return { firstRead, check, discard, gameFolder, busy };
}

/**
 * Stops the tracker during the first start, as Quit in the tray does then: nothing of the player's is open yet, so
 * there is nothing to finish first.
 */
function quitNow() {
  if (!host.quit('Quit from the first start')) {
    console.log('Quit from the first start');
    process.exit(0);
  }
}

/** Whether `dir` holds game data that was read whole: its stamp, gamedata.json, which a read writes last. */
const whole = async (dir) => {
  try {
    const stamp = JSON.parse(await readFile(path.join(dir, 'gamedata.json'), 'utf8'));
    return !!(stamp?.gameBuild && stamp.steps);
  } catch {
    return false;
  }
};

/**
 * Puts the game data back where a read left it out of its place (the tracker stopped between the moves of a swap):
 * the new data when it is whole, else the old data. Data that is in place is left as it is.
 */
export async function recover(out, stage) {
  if (await whole(out)) return;
  for (const from of [stage, `${out}-old`]) {
    if (!(await whole(from))) continue;
    await rm(out, { recursive: true, force: true });
    await rename(from, out);
    console.log(`Game data: put back from ${path.basename(from)}`);
    return;
  }
}
