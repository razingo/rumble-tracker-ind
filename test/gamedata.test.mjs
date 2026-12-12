// Reading the game data from the game install: the game's folder given by hand, the first start's loading page, and
// the read in the background after a game patch or a tracker update.
import os from 'node:os';
import talk from '../desktop/talk.cjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { givenGameFolder, setGameFolder } from '../server/game/folder.mjs';
import { createGameData } from '../server/gamedata.mjs';
import { findGame } from '../tools/gamedata/build.mjs';
import { esc } from '../web/scripts/lib/format.js';
import { testContext, fakeGame, freePort, until } from './helpers.mjs';

test('keeps a game folder given by hand, and refuses one that is not the game', async () => {
  const { ctx, dir, cleanup } = await testContext();
  try {
    const game = await fakeGame(dir);
    assert.equal(await givenGameFolder(ctx), '');
    // as pasted from Explorer: in quotes, with a slash at its end
    assert.equal(await setGameFolder(ctx, ` "${game}${path.sep}" `), game);
    assert.equal(await givenGameFolder(ctx), game);
    assert.equal(findGame(await givenGameFolder(ctx)), game);
    await assert.rejects(setGameFolder(ctx, dir), /not the game's folder/);
    // the message says the folder holds the exe and Data, so a folder with Data and no exe is refused too
    await rm(path.join(game, 'WarcraftRumble.exe'));
    await assert.rejects(setGameFolder(ctx, game), /it should be the one that holds WarcraftRumble\.exe and the Data folder\.$/);
    await writeFile(path.join(game, 'WarcraftRumble.exe'), 'x');
    await assert.rejects(setGameFolder(ctx, 'Warcraft Rumble'), /whole path/);
    await assert.rejects(setGameFolder(ctx, String.raw`\\server\share\Warcraft Rumble`), /network folder can't be used/);
    assert.equal(await givenGameFolder(ctx), game, 'a refused folder changes nothing');
    // other settings in the file stay
    const file = path.join(ctx.paths.DATA, 'config.json');
    await writeFile(file, JSON.stringify({ gameFolder: game, other: 1 }));
    assert.equal(await setGameFolder(ctx, ''), '');
    assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { other: 1 });
    // a file that was cut off counts as empty, and the next folder given is kept
    await writeFile(file, '{"gameFolder": "D:');
    assert.equal(await givenGameFolder(ctx), '');
    assert.equal(await setGameFolder(ctx, game), game);
    assert.equal(await givenGameFolder(ctx), game);
  } finally {
    await cleanup();
  }
});

/** A stand-in for tools/gamedata/build.mjs: "reads" a made-up game of the given version, or fails. */
function fakeBuilder(game) {
  const b = {
    BuildError: class extends Error {}, builds: 0, version: '2.0.0.1', fail: null,
    findGame: () => game,
    gameVersion: () => b.version,
    due: [], // what the last build was asked for
    stepsDue: (g, stamp) => (!stamp || (!!g && stamp.gameBuild !== b.version) ? 'all' : b.changed),
    changed: [],
    async buildGameData({ out, due }) {
      b.builds++;
      b.due = due;
      b.onBuild?.();
      if (b.fail) throw new b.BuildError(b.fail);
      await mkdir(out, { recursive: true });
      await writeFile(path.join(out, 'rules.json'), JSON.stringify({ rarities: [], marker: b.version }));
      await writeFile(path.join(out, 'minis.json'), JSON.stringify({ minis: [{ slug: 'new-mini', name: 'New' }] }));
      await writeFile(path.join(out, 'gamedata.json'), JSON.stringify({ gameBuild: b.version }));
      return { gameBuild: b.version, steps: ['Minis'] };
    },
  };
  return b;
}

test('game data is read again in the background when the game is another version', async () => {
  const { ctx, cleanup } = await testContext();
  try {
    const builder = fakeBuilder('C:\\game');
    const gameData = await createGameData(ctx, { builder });
    assert.equal(ctx.gameData.canBuild, true);
    await gameData.firstRead(); // there is data already (the test's own): nothing to do
    assert.equal(builder.builds, 0);
    const rev = ctx.rev;
    const forTracker = []; // while each read runs: is it the tracker that changed, not the game?
    builder.onBuild = () => forTracker.push(ctx.gameData.reading && ctx.gameData.forTracker);
    const reading = gameData.check();
    await gameData.check(); // a second one while the first runs does nothing
    await reading;
    assert.equal(builder.builds, 1);
    assert.equal(ctx.tables.gameData.gameBuild, '2.0.0.1');
    assert.equal(ctx.tables.rules.marker, '2.0.0.1', 'the tables in use are the new ones');
    assert.ok(ctx.tables.slugs.has('new-mini'));
    assert.deepEqual(ctx.gameData, { canBuild: true, reading: false, forTracker: false, error: null, folderWrong: false });
    assert.ok(ctx.rev > rev, 'the page is told');
    assert.equal(builder.due, 'all');
    await gameData.check(); // the same version: nothing to do
    assert.equal(builder.builds, 1);
    // a new version of the tracker changed one step: only that is asked for, on the data there is
    builder.changed = ['Store'];
    await gameData.check();
    assert.equal(builder.builds, 2);
    assert.deepEqual(builder.due, ['Store']);
    // data from before steps had versions is read anew in full, and that is the tracker's doing too
    await writeFile(path.join(ctx.paths.GAMEDATA, 'gamedata.json'), JSON.stringify({ gameBuild: '2.0.0.1' }));
    await ctx.tables.load();
    builder.stepsDue = () => 'all';
    await gameData.check();
    assert.deepEqual(forTracker, [false, true, true], 'the banner blames the game only for the first read');
  } finally {
    await cleanup();
  }
});

test('a failed read in the background leaves the game data as it was, and is not tried again at once', async () => {
  const { ctx, cleanup } = await testContext();
  try {
    const builder = fakeBuilder('C:\\game');
    builder.fail = 'The game is being updated.';
    const gameData = await createGameData(ctx, { builder });
    await gameData.check();
    assert.equal(ctx.tables.gameData.gameBuild, '1.0.0.1');
    assert.equal(ctx.gameData.error, 'The game is being updated.');
    assert.equal(ctx.errorLog.list()[0].source, 'game data');
    builder.fail = null;
    await gameData.check();
    assert.equal(builder.builds, 1);
    // a change that may be what it wanted (the game's folder, in Settings) has it tried again at once
    await gameData.check({ retry: true });
    assert.equal(builder.builds, 2);
    assert.equal(ctx.tables.gameData.gameBuild, '2.0.0.1');
    assert.equal(ctx.gameData.error, null);
  } finally {
    await cleanup();
  }
});

test('the first start shows a loading page, which asks for the game folder when the game is not found', async () => {
  const { ctx, dir, cleanup } = await testContext();
  try {
    await rm(ctx.paths.STATIC, { recursive: true }); // no game data yet
    ctx.port = await freePort();
    const builder = fakeBuilder(null);
    builder.findGame = (given) => given || null;
    const read = builder.buildGameData;
    builder.buildGameData = async (o) => {
      if (!o.game) throw Object.assign(new builder.BuildError('Warcraft Rumble was not found on this PC.'), { needsFolder: true });
      return read(o);
    };
    // (as in the exe, where a second start asks the running tracker for its window)
    ctx.standalone = true;
    let shown = 0;
    const gameData = await createGameData(ctx, { builder, showWindow: () => { shown++; } });
    const reading = gameData.firstRead();
    const base = `http://localhost:${ctx.port}`;
    const page = async () => (await fetch(base)).text();
    const give = (folder, headers = {}) => fetch(`${base}/game-folder`, { method: 'POST', redirect: 'manual',
      headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers }, body: new URLSearchParams({ dir: folder }) });
    let html = '';
    await until(async () => (html = await page().catch(() => '')).includes('was not found'), { every: 20 });
    assert.match(html, /Warcraft Rumble was not found on this PC/);
    assert.match(html, /action="\/game-folder"/, 'the page asks for the folder');
    // (this page has a form to type in: it doesn't follow the progress, or reload by itself)
    assert.doesNotMatch(html, /<script|http-equiv="refresh"/);
    const progress = await fetch(`${base}/first-start.json`);
    assert.match((await progress.json()).state, /^error/, 'the progress says what the page shows');
    assert.match((await fetch(base)).headers.get('content-security-policy') || '',
      /script-src 'sha256-[\w+/=]+'; connect-src 'self'/, 'a script is allowed by its hash only');
    // (and it carries what the tracker's own pages do: no frames, no referrer, no sniffing, on its other answers too)
    const framed = await fetch(base);
    assert.match(framed.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    for (const r of [framed, progress]) {
      assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(r.headers.get('referrer-policy'), 'no-referrer');
    }
    // a folder that is not the game's is refused, with the reason on the page
    assert.equal((await give(dir)).status, 303);
    assert.match(await page(), /is not the game(&#39;|')s folder/);
    // the folders of this PC, to find the game's without typing it: links from the disks down, and the open one to give
    assert.match(await page(), /href="\/browse"/);
    // these pages have the tracker's look: its style sheet, which this server gives too, and no color of their own
    assert.match(await page(), /<link rel="stylesheet" href="\/styles\/look\.css">/);
    assert.match(await (await fetch(`${base}/styles/look.css`)).text(), /--panel: #232842;/);
    const browse = async (folder) => (await fetch(`${base}/browse${folder === undefined ? ''
      : `?dir=${encodeURIComponent(folder)}`}`)).text();
    assert.match(await browse(), /<b>This PC<\/b>/);
    assert.match(await browse(), /<button disabled /, 'the disks are no folder to give');
    const inDir = await browse(path.dirname(dir));
    assert.ok(inDir.includes(`href="/browse?dir=${encodeURIComponent(dir)}"`), 'a folder in it is a link');
    assert.ok(inDir.includes(`name="dir" value="${esc(path.dirname(dir))}"`), 'the open folder is the one given');
    assert.match(await browse(path.join(dir, 'no', 'such')), /There is no folder/);
    assert.equal((await fetch(`${base}/browse`, { headers: { origin: 'http://evil.example' } })).status, 403);
    // What the tracker's server answers at every stage (server/http/basics.mjs) it answers here too. The exe
    // started a second time during the first read: the window comes to the front.
    const json = { 'content-type': 'application/json' };
    const show = (headers) => fetch(`${base}/api/show-window`, { method: 'POST', headers, body: '{}' });
    assert.deepEqual([(await show(json)).status, shown], [200, 1]);
    assert.deepEqual([(await show({ ...json, origin: 'http://evil.example' })).status, shown], [403, 1], 'not for another site');
    assert.deepEqual([(await show({ 'content-type': 'text/plain' })).status, shown], [403, 1], 'nor for a form');
    assert.deepEqual(await (await fetch(`${base}/api/report`)).json(), { repo: 'razingo/rumble-tracker-ind', appVersion: ctx.appVersion,
      owner: talk.ownerOf(os.homedir(), process.execPath), starting: true }, 'a second start is told a tracker runs here, and whose');
    assert.equal((await fetch(`${base}/fonts/no-such-font.woff2`)).status, 404);
    // another site's form is not taken
    const game = await fakeGame(dir);
    assert.equal((await give(game, { origin: 'http://evil.example' })).status, 403);
    assert.equal(await givenGameFolder(ctx), '');
    assert.equal((await give(game)).status, 303);
    await reading; // read from that folder at once, and the page is gone
    assert.equal(await givenGameFolder(ctx), game);
    assert.equal(await ctx.tables.hasGameData(), true);
    await assert.rejects(fetch(base));
  } finally {
    await cleanup();
  }
});

test('a first read that fails for no reason the player can fix says where the log is and how to open it', async () => {
  const { ctx, cleanup } = await testContext();
  try {
    await rm(ctx.paths.STATIC, { recursive: true });
    ctx.port = await freePort();
    const builder = fakeBuilder('a-game');
    const read = builder.buildGameData;
    builder.buildGameData = async (o) => {
      if (builder.crash) throw new Error('EBUSY: a file in use');
      return read(o);
    };
    builder.crash = true;
    const gameData = await createGameData(ctx, { builder, retryMs: 5, showWindow: () => {} });
    const reading = gameData.firstRead();
    const base = `http://localhost:${ctx.port}`;
    let html = '';
    await until(async () => (html = await (await fetch(base).catch(() => ({ text: async () => '' }))).text()).includes('stopped trying'),
      { every: 20 });
    assert.match(html, /The game data could not be read\./);
    assert.match(html.replaceAll('&#39;', "'"),
      /The details are in tracker\.log, in the tracker's folder\. Open it from the tray icon: right-click it, then Open the tracker's /);
    builder.crash = false;
    await fetch(`${base}/retry`, { method: 'POST', redirect: 'manual' });
    await reading;
  } finally {
    await cleanup();
  }
});

test('a check without the game fails as a read does, and a retry asked for during a check follows it', async () => {
  const { ctx, cleanup } = await testContext();
  try {
    // data from before steps had versions, and the game gone: everything is due, and there is no version to read
    const builder = fakeBuilder(null);
    builder.stepsDue = () => 'all';
    builder.gameVersion = () => { throw new TypeError('no folder to read the version from'); };
    builder.fail = 'Warcraft Rumble was not found on this PC.';
    const gameData = await createGameData(ctx, { builder });
    await gameData.check(); // (does not throw)
    assert.equal(ctx.gameData.error, 'Warcraft Rumble was not found on this PC.');
    assert.deepEqual(ctx.gameData.reading, false);

    // the game's version can't be read just now (a patch is rewriting it): nothing is built, and it is no error
    const patching = fakeBuilder('C:\\game');
    patching.stepsDue = () => { throw new Error('EBUSY: .build.info'); };
    const errors = ctx.errorLog.list().length;
    await (await createGameData(ctx, { builder: patching })).check();
    assert.equal(patching.builds, 0);
    assert.equal(ctx.errorLog.list().length, errors);

    // a retry asked for while a check runs: the running one looked before the change, so another follows
    const slow = fakeBuilder('C:\\game');
    let looked = 0;
    const due = slow.stepsDue;
    slow.stepsDue = (...a) => { looked++; return due(...a); };
    const read = slow.buildGameData;
    // the read waits for the test, so the retry surely comes while the check runs
    let started, release;
    const building = new Promise((r) => { started = r; });
    const gate = new Promise((r) => { release = r; });
    slow.buildGameData = async (o) => { started(); await gate; return read(o); };
    const second = await createGameData(ctx, { builder: slow });
    const running = second.check();
    await building;
    second.check({ retry: true });
    release();
    await running;
    await second.check(); // (joins the check that follows)
    assert.ok(looked >= 2, 'the game was looked at again after the running check');
    assert.equal(slow.builds, 1, 'and nothing more was due');
  } finally {
    await cleanup();
  }
});

test('a builder that is not in the app folder builds nothing quietly, one that is broken says so in the log', async () => {
  const { ctx, cleanup } = await testContext();
  const log = console.log;
  const said = [];
  console.log = (line) => said.push(String(line));
  try {
    await createGameData(ctx);
    assert.equal(ctx.gameData.canBuild, false);
    assert.deepEqual(said, [], 'no builder, nothing to say');
    await mkdir(path.join(ctx.paths.ROOT, 'tools', 'gamedata'), { recursive: true });
    await writeFile(path.join(ctx.paths.ROOT, 'tools', 'gamedata', 'build.mjs'), 'export const = ;');
    await createGameData(ctx);
    assert.equal(ctx.gameData.canBuild, false);
    assert.match(said.join('\n'), /The game data builder could not be loaded/);
    assert.ok(ctx.errorLog.list().some((e) => /builder could not be loaded/.test(e.message)));
  } finally {
    console.log = log;
    await cleanup();
  }
});
