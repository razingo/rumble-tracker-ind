// Game data that is never left half done: a swap the tracker stopped in the middle of, new data that can't be loaded,
// a first start that stops trying after a few failures, a read that keeps failing noted once, a wrong game folder, and
// the builder's own checks (tools/gamedata/build.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createGameData, recover, FIRST_READ_TRIES } from '../server/gamedata.mjs';
import { replaceFolder } from '../server/store.mjs';
import { findGame, gameVersion, checkImages, stepsDue, runScript, BuildError } from '../tools/gamedata/build.mjs';
import { testContext, scratchDir, fakeGame, freePort, until } from './helpers.mjs';

const stamp = (build) => JSON.stringify({ gameBuild: build, steps: { Minis: 1 }, hashes: {} });

test('a swap the tracker stopped in the middle of is put right at the next start', async () => {
  const d = scratchDir();
  try {
    const out = d.at('gamedata'), stage = `${out}-new`, old = `${out}-old`;
    // the old data moved aside, the new one not in place yet: the new one, as it is whole
    d.file('gamedata-new/gamedata.json', stamp('2'));
    d.file('gamedata-old/gamedata.json', stamp('1'));
    await recover(out, stage);
    assert.equal(JSON.parse(d.read('gamedata', 'gamedata.json')).gameBuild, '2');
    // a new one that was not whole yet: the old one goes back
    d.cleanup();
    d.file('gamedata-new/rules.json', '{}');
    d.file('gamedata-old/gamedata.json', stamp('1'));
    await recover(out, stage);
    assert.equal(JSON.parse(d.read('gamedata', 'gamedata.json')).gameBuild, '1');
    // data in place is left alone
    d.file('gamedata-new/gamedata.json', stamp('3'));
    await recover(out, stage);
    assert.equal(JSON.parse(d.read('gamedata', 'gamedata.json')).gameBuild, '1');
    assert.equal(existsSync(old), false);
  } finally {
    d.cleanup();
  }
});

test('a folder that fails its check after the swap goes back, and the old one with it', async () => {
  const d = scratchDir();
  try {
    d.file('new/a.txt', 'new');
    d.file('live/a.txt', 'old');
    await assert.rejects(replaceFolder(d.at('new'), d.at('live'), { check: async () => { throw new Error('no'); } }), /no/);
    assert.equal(d.read('live', 'a.txt'), 'old');
    assert.equal(d.read('new', 'a.txt'), 'new');
    assert.equal(d.has('live-old'), false);
  } finally {
    d.cleanup();
  }
});

/** A builder whose reads write what `files` gives, for the game in `game`. */
function builderFor(game, files) {
  const b = {
    BuildError, builds: 0, fail: null, findGame: () => game, gameVersion: () => '2.0.0.1',
    stepsDue: () => 'all',
    async buildGameData({ out }) {
      b.builds++;
      if (b.fail) throw new BuildError(b.fail);
      await mkdir(out, { recursive: true });
      for (const [name, text] of Object.entries(files)) await writeFile(path.join(out, name), text);
      return { gameBuild: '2.0.0.1', steps: ['Minis'] };
    },
  };
  return b;
}

test('new game data that can\'t be loaded never takes the old one\'s place', async () => {
  const { ctx, cleanup } = await testContext();
  try {
    const builder = builderFor('C:\\game', { 'rules.json': '{ cut off', 'gamedata.json': stamp('2.0.0.1') });
    const gameData = await createGameData(ctx, { builder });
    await gameData.check();
    assert.equal(builder.builds, 1);
    assert.ok(ctx.gameData.error, 'the read failed');
    assert.equal(ctx.tables.gameData.gameBuild, '1.0.0.1', 'the tables in use are the old ones');
    assert.equal(existsSync(path.join(ctx.paths.GAMEDATA, 'rules.json')), false, 'and nothing of the new ones is in place');
  } finally {
    await cleanup();
  }
});

test('a read that keeps failing is noted once, as one line', async () => {
  const { ctx, cleanup } = await testContext();
  try {
    const builder = builderFor('C:\\game', {});
    builder.fail = 'The game is being updated.\n  at some place in the code';
    const gameData = await createGameData(ctx, { builder });
    await gameData.check();
    await gameData.check({ retry: true });
    await gameData.check({ retry: true });
    assert.equal(builder.builds, 3);
    const noted = ctx.errorLog.list().filter((e) => e.source === 'game data');
    assert.equal(noted.length, 1);
    assert.equal(noted[0].message, 'The game is being updated.');
  } finally {
    await cleanup();
  }
});

test('a game folder without the game is flagged for the banner; one being patched is not', async () => {
  const { ctx, cleanup } = await testContext();
  try {
    const builder = builderFor('C:\\no-game', {});
    builder.stepsDue = () => [];
    builder.gameVersion = () => { throw Object.assign(new Error('ENOENT: .build.info'), { code: 'ENOENT' }); };
    const gameData = await createGameData(ctx, { builder });
    await gameData.check();
    assert.equal(ctx.gameData.folderWrong, true);
    builder.gameVersion = () => { throw Object.assign(new Error('EBUSY: .build.info'), { code: 'EBUSY' }); };
    await gameData.check();
    assert.equal(ctx.gameData.folderWrong, false);
  } finally {
    await cleanup();
  }
});

test('the first start stops trying after a few failures, and Try again starts it once more', async () => {
  const { ctx, cleanup } = await testContext();
  try {
    await rm(ctx.paths.STATIC, { recursive: true });
    ctx.port = await freePort();
    const builder = builderFor('C:\\game', { 'rules.json': '{}', 'minis.json': '{"minis":[]}',
      'gamedata.json': stamp('2.0.0.1') });
    builder.fail = 'The game\'s files could not be opened.';
    let quits = 0;
    const gameData = await createGameData(ctx, { builder, retryMs: 5, quit: () => { quits++; } });
    const reading = gameData.firstRead();
    const base = `http://localhost:${ctx.port}`;
    let html = '';
    await until(async () => (html = await (await fetch(base).catch(() => null))?.text() ?? '').includes('Try again'),
      { every: 20 });
    assert.equal(builder.builds, FIRST_READ_TRIES);
    assert.match(html, /action="\/retry"/);
    // (the page follows its state without the progress bar, which it has not: no reload each second for that)
    assert.match(html, /if\(bar\)bar\.style\.width/);
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(builder.builds, FIRST_READ_TRIES, 'no more tries by itself');
    assert.match(html, /formaction="\/quit"/, 'and a Quit button');
    const form = { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: '' };
    assert.match(await (await fetch(`${base}/quit`, form)).text(), /The tracker has stopped/);
    await until(() => quits === 1);
    builder.fail = null;
    assert.equal((await fetch(`${base}/retry`, { method: 'POST', redirect: 'manual',
      headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: '' })).status, 303);
    await reading;
    assert.equal(await ctx.tables.hasGameData(), true);
  } finally {
    await cleanup();
  }
});

test('the builder finds the game where it is, and says what it can\'t read', () => {
  const d = scratchDir();
  const env = process.env.RUMBLE_GAME_DIR;
  delete process.env.RUMBLE_GAME_DIR;
  try {
    const game = d.at('Rumble');
    d.file('Rumble/.build.info', 'Branch!STRING:0|Active!DEC:1|Version!STRING:0\nus|1|3.1.0.7\n');
    assert.equal(findGame(game, { installed: () => null }), game);
    // a folder given that holds no game, after the game moved: where Windows has it now
    assert.equal(findGame(d.at('gone'), { installed: () => game }), game);
    assert.equal(findGame(d.at('gone'), { installed: () => null }), d.at('gone'), 'the build says what is wrong with it');
    assert.equal(findGame('', { installed: () => null }), null);
    assert.equal(gameVersion(game), '3.1.0.7');
    d.file('Rumble/.build.info', 'Branch!STRING:0|Active!DEC:1\nus|1\n');
    assert.throws(() => gameVersion(game), BuildError);
    // data read in part is read again whole
    assert.equal(stepsDue(game, { steps: {}, hashes: {}, partial: true }), 'all');
  } finally {
    if (env !== undefined) process.env.RUMBLE_GAME_DIR = env;
    d.cleanup();
  }
});

test('an image step that found few of its pictures fails', () => {
  assert.doesNotThrow(() => checkImages('Portraits', 0, 0));
  assert.doesNotThrow(() => checkImages('Portraits', 100, 10));
  assert.throws(() => checkImages('Portraits', 100, 11), /11 of the 100 images/);
  assert.throws(() => checkImages('Portraits', 5, 5), /were not found/);
});

test('a script that runs too long is stopped', async () => {
  const d = scratchDir();
  try {
    const file = d.file('loop.mjs', 'for (;;) {}\n');
    await assert.rejects(runScript(file, [], {}, { minutes: 0.002 }), /was not done after/);
  } finally {
    d.cleanup();
  }
});

// (fakeGame is a game folder as the tests make it: with its version file)
test('the tests\' game folder has a version the builder reads', async () => {
  const d = scratchDir();
  try {
    assert.equal(gameVersion(await fakeGame(d.dir)), '1.0.0.1');
  } finally {
    d.cleanup();
  }
});
