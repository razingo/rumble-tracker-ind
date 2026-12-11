// The game tables kept in step (server/tables.mjs, server/state.mjs): the tables come from one folder, the data read
// from the game when it is whole; a file it lacks comes from the shipped data only when both are of the same game
// build. Each load has an ID of its own, so the page knows to load the tables again. Data with no game build counts as
// old, and two builds are compared only when both can be read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createTables } from '../server/tables.mjs';
import { dataStale } from '../server/state.mjs';

/** Two folders, read (from the game) and shipped, each with the files given: { name: value }. */
async function folders(t, read, shipped) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'rumble-tables-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const GAMEDATA = path.join(dir, 'read'), STATIC = path.join(dir, 'shipped');
  for (const [where, files] of [[GAMEDATA, read], [STATIC, shipped]]) {
    await mkdir(where, { recursive: true });
    for (const [name, value] of Object.entries(files)) await writeFile(path.join(where, name), JSON.stringify(value));
  }
  return createTables({ GAMEDATA, STATIC });
}
const whole = (build, mini) => ({ 'rules.json': { from: build }, 'minis.json': { minis: [{ slug: mini }] },
  'events.json': { from: build }, 'gamedata.json': { gameBuild: build } });

test('the tables come from the data read from the game, none from the shipped data', async (t) => {
  const tables = await folders(t, whole('16.1.2.2', 'new-mini'), { ...whole('16.1.2.1', 'old-mini'), 'store.json': { old: 1 } });
  await tables.load();
  assert.deepEqual(tables.minis.map((m) => m.slug), ['new-mini']);
  assert.equal(tables.store, null, 'the shipped store, of another game build, is not mixed in');
});

test('a file the read data lacks comes from the shipped data when both are of the same game build', async (t) => {
  const tables = await folders(t, whole('16.1.2.2', 'new-mini'), { ...whole('16.1.2.2', 'old-mini'), 'store.json': { same: 1 } });
  await tables.load();
  assert.deepEqual(tables.store, { same: 1 });
});

test('with no data read from the game, the shipped data is used', async (t) => {
  const tables = await folders(t, {}, whole('16.1.2.1', 'old-mini'));
  await tables.load();
  assert.deepEqual(tables.minis.map((m) => m.slug), ['old-mini']);
  assert.equal(await tables.tablePath('minis.json'), path.join(path.dirname(await tables.tablePath('rules.json')),
    'minis.json'));
});

test('each load of the tables has an ID of its own', async (t) => {
  const tables = await folders(t, whole('16.1.2.2', 'new-mini'), {});
  await tables.load();
  const first = tables.tablesId;
  await tables.load();
  assert.ok(first && tables.tablesId && tables.tablesId !== first);
});

/** A context with game data of build `built` (no stamp: null) and a save written by `seen`. */
const ctx = (built, seen) => {
  const problems = [];
  return { problems, tables: { gameData: built === null ? null : { gameBuild: built } }, scan: { gameBuild: seen },
    errorLog: { add: (where, line) => problems.push(line) } };
};

test('game data with no game build counts as old', () => {
  assert.equal(dataStale(ctx(null, '16.1.2.119766')), true);
  assert.equal(dataStale(ctx(null, null)), false, 'no save read yet: nothing to compare');
});

test('two game builds are compared only when both are four dotted numbers; else a problem line says so, once', () => {
  assert.equal(dataStale(ctx('16.1.2.119765', '16.1.2.119766')), true);
  assert.equal(dataStale(ctx('16.1.2.119766', '16.1.2.119766')), false);
  const c = ctx('16.1.2.119766', '16.1.2-beta');
  assert.equal(dataStale(c), false);
  assert.equal(dataStale(c), false);
  assert.deepEqual(c.problems, ['The game\'s version and the game data\'s could not be compared: 16.1.2-beta and 16.1.2.119766.']);
});
