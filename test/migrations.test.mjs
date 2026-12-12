// Bringing older user data up to date (server/migrations.mjs): the version note, the steps, and backups of an
// older version when they are restored.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { flushWrites } from '../server/store.mjs';
import { buildBackup } from '../server/backup.mjs';
import { SCHEMA, migrate } from '../server/migrations.mjs';
import playerFiles from '../desktop/launcher/player-files.cjs';

const { schemaOf } = playerFiles;
import { loadUserData } from '../server/userdata.mjs';
import { testContext, ACC } from './helpers.mjs';

const json = async (...parts) => JSON.parse(await readFile(path.join(...parts), 'utf8'));
/** A saved army as the tracker keeps one, empty. */
const army = (id, name) => ({ id, name, leader: null, minis: [null, null, null, null, null, null], talents: {}, tags: [] });
// a made-up step to the version after the current one: every saved army gets a mark, once
const NEXT = SCHEMA + 1;
const steps = [{ to: NEXT, run(files) {
  let changed = false;
  for (const list of Object.values(files.armies)) for (const a of list) if (!a.marked) changed = a.marked = true;
  return changed ? ['armies'] : [];
} }];

test('steps run from the version the data has, oldest first, and name what they changed', () => {
  const ran = [];
  const list = [2, 3, 4].map((to) => ({ to, run: () => { ran.push(to); return to === 4 ? [] : ['names', `v${to}`]; } }));
  assert.deepEqual(migrate({}, 2, list), ['names', 'v3']);
  assert.deepEqual(ran, [3, 4]);
  assert.deepEqual(migrate({}, 4, list), []);
  for (const v of [undefined, null, 0, -1, 1.5, '2']) assert.equal(schemaOf(v), 1);
  assert.equal(schemaOf(3), 3);
});

test('a data folder gets a note of its version, and a backup names it', async (t) => {
  const { ctx, cleanup } = await testContext();
  t.after(cleanup);
  await flushWrites();
  assert.deepEqual(await json(ctx.paths.DATA, 'schema.json'), { schema: SCHEMA });
  assert.equal(buildBackup(ctx.user.backupFiles()).schema, SCHEMA);
});

test('data of an older version is brought up to date once, and kept as it was in a backup', async (t) => {
  const { ctx, cleanup } = await testContext({ files: { 'armies.json': { [ACC]: [army('a1', 'One')] } } });
  t.after(cleanup);
  const u = await loadUserData(ctx, { schema: NEXT, steps });
  await flushWrites();
  assert.equal(u.armies[ACC][0].marked, true);
  assert.equal((await json(ctx.paths.DATA, 'armies.json'))[ACC][0].marked, true);
  assert.deepEqual(await json(ctx.paths.DATA, 'schema.json'), { schema: NEXT });
  assert.deepEqual(await readdir(ctx.paths.BACKUPS), [`rumble-tracker-backup-before-data-v${NEXT}.json`]);
  const before = await json(ctx.paths.BACKUPS, `rumble-tracker-backup-before-data-v${NEXT}.json`);
  assert.equal(before.schema, SCHEMA);
  assert.deepEqual(before.data.armies, { [ACC]: [army('a1', 'One')] });
  // the next start finds the note and leaves the data alone
  await writeFile(path.join(ctx.paths.DATA, 'armies.json'), JSON.stringify({ [ACC]: [army('a2', 'Two')] }));
  assert.equal((await loadUserData(ctx, { schema: NEXT, steps })).armies[ACC][0].marked, undefined);
});

test('data of a newer tracker is used as it is, and its note stays', async (t) => {
  const files = { 'schema.json': { schema: SCHEMA + 5 }, 'names.json': { accounts: { [ACC]: 'Main' } } };
  const { ctx, cleanup } = await testContext({ files });
  t.after(cleanup);
  await flushWrites();
  assert.equal(ctx.user.names.accounts[ACC], 'Main');
  assert.deepEqual(await json(ctx.paths.DATA, 'schema.json'), { schema: SCHEMA + 5 });
  assert.equal(ctx.errorLog.list().filter((e) => e.source === 'data version').length, 1);
});

test('a backup of an older version is brought up to date when it is restored', async (t) => {
  const { ctx, cleanup } = await testContext();
  t.after(cleanup);
  const u = await loadUserData(ctx, { schema: NEXT, steps });
  const old = buildBackup({ armies: { [ACC]: [army('a1', 'One')] } }, new Date(), SCHEMA);
  assert.deepEqual((await u.restore(JSON.parse(JSON.stringify(old)))).restored, ['armies']);
  assert.equal(u.armies[ACC][0].marked, true);
  await flushWrites();
  assert.equal((await json(ctx.paths.DATA, 'armies.json'))[ACC][0].marked, true);
  // (a backup from before there were versions names none)
  delete old.schema;
  old.data.armies[ACC][0].marked = undefined;
  await u.restore(JSON.parse(JSON.stringify(old)));
  assert.equal(u.armies[ACC][0].marked, true);
});

test('version 2: PvP readings and G.R.I.D.s without an ID get one, and those with one keep it', async (t) => {
  const { ctx, cleanup } = await testContext({ files: {
    'pvp_history.json': { [ACC]: [{ t: '1', season: 's' }, { id: 'kept', t: '2', season: 's' }] },
    'grid_history.json': { [ACC]: [{ seen: 't', refresh: 'r', items: [] }] },
    'armies.json': { [ACC]: [army('a1', 'One')] } } });
  t.after(cleanup);
  await flushWrites();
  const [first, second] = (await json(ctx.paths.DATA, 'pvp_history.json'))[ACC];
  assert.match(first.id, /^[0-9a-f-]{36}$/);
  assert.equal(second.id, 'kept');
  assert.match((await json(ctx.paths.DATA, 'grid_history.json'))[ACC][0].id, /^[0-9a-f-]{36}$/);
  assert.equal(ctx.user.armies[ACC][0].id, 'a1');
  const before = await json(ctx.paths.BACKUPS, 'rumble-tracker-backup-before-data-v2.json');
  assert.deepEqual(before.data.pvp_history[ACC][0], { t: '1', season: 's' });
});

// ---- backups of older versions, through the real steps (no made-up ones) ----
const reading = { t: '2026-01-01T00:00:00.000Z', season: 's', honor: 5, vp: 50 };
const grid = { seen: '2026-01-01T00:00:00.000Z', refresh: '2026-01-02T00:00:00.000Z', items: [] };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const oldBackup = (schema) => {
  const b = buildBackup({ pvp_history: { [ACC]: [{ ...reading }, { ...reading, id: 'kept', t: '2026-01-02T00:00:00.000Z' }] },
    grid_history: { [ACC]: [{ ...grid }] } }, new Date(), 1);
  if (schema === undefined) delete b.schema;
  else b.schema = schema; // (set after the build: the build turns what it is given into a whole number)
  return JSON.parse(JSON.stringify(b));
};

for (const [name, schema] of [['version 1', 1], ['version 0', 0], ['no version at all', undefined], ['a version written as text', '1'],
  ['a version that is null', null], ['a version that is no whole number', 1.5]]) {
  test(`a backup of ${name} is brought to the current version by the real steps when it is restored`, async (t) => {
    const { ctx, cleanup } = await testContext();
    t.after(cleanup);
    assert.equal(SCHEMA, 2, 'this test names the steps up to version 2: add the later ones here');
    const result = await ctx.user.restore(oldBackup(schema));
    assert.deepEqual([...result.restored].sort(), ['grid_history', 'pvp_history']);
    const [first, second] = ctx.user.pvpHistory[ACC];
    assert.match(first.id, UUID, 'a reading without an ID gets one');
    assert.equal(second.id, 'kept', 'one with an ID keeps it');
    assert.match(ctx.user.gridHistory[ACC][0].id, UUID);
    await flushWrites();
    assert.match((await json(ctx.paths.DATA, 'pvp_history.json'))[ACC][0].id, UUID, 'and the file has it');
  });
}

test('a backup of the current version is restored with no step run: what it holds without an ID stays without one', async (t) => {
  const { ctx, cleanup } = await testContext();
  t.after(cleanup);
  await ctx.user.restore(oldBackup(SCHEMA));
  assert.equal(ctx.user.pvpHistory[ACC][0].id, undefined);
});

test('a backup of a newer version is refused, and nothing is restored', async (t) => {
  const { ctx, cleanup } = await testContext();
  t.after(cleanup);
  await assert.rejects(ctx.user.restore(oldBackup(SCHEMA + 1)), /newer/i);
  assert.deepEqual(ctx.user.pvpHistory, {});
});
