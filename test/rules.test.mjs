// What the player's entries may hold (server/rules.mjs), and that an entry is held to it whichever way it comes in:
// saved from the page, restored from a backup, or read from a file at start.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFile, readdir } from 'node:fs/promises';
import { cleanArmy, cleanDraft, cleanPicks, cleanSlots, cleanPlan, cleanAccountName, isSlug, minisLeftOut,
  correctFiles } from '../server/rules.mjs';
import { buildBackup } from '../server/backup.mjs';
import { flushWrites } from '../server/store.mjs';
import { LIMITS } from '../web/scripts/lib/limits.js';
import { testContext, hexId } from './helpers.mjs';

const ACC = hexId(1, 1), UNIT = hexId(0xa, 0xb);
const EMPTY = [null, null, null, null, null, null];
/** A saved army as the tracker keeps one. */
const army = (more = {}) => ({ id: 'a1', name: 'Rush', leader: 'tirion-fordring', minis: ['footmen', null, null, null, null, null],
  talents: { footmen: 2 }, description: '', tags: ['pvp'], ...more });
const clone = (v) => JSON.parse(JSON.stringify(v));

test('an army is kept as six minis under a leader, with text and tags within their limits', () => {
  assert.deepEqual(cleanArmy(army()), army(), 'one that is right stays as it is');
  const odd = cleanArmy({ id: 7, name: `  ${'n'.repeat(60)}  `, leader: 'Not A Mini', talents: { footmen: 7, harpies: 1, 'Bad Key': 0 },
    minis: ['harpies', 'x'.repeat(61), 42, null, 'ghoul', 'gargoyle', 'one-too-many', 'and-another'],
    description: 'd'.repeat(LIMITS.description + 5), tags: 'not a list' });
  assert.deepEqual(odd, { id: '7', name: 'n'.repeat(LIMITS.armyName), leader: null, minis: ['harpies', null, null, null, 'ghoul',
    'gargoyle'],
    talents: { harpies: 1 }, description: 'd'.repeat(LIMITS.description), tags: [] });
  // nothing at all to go by: an empty army with a name and an ID of its own
  const made = cleanArmy(null);
  assert.deepEqual({ ...made, id: '' }, { id: '', name: 'Army', leader: null, minis: EMPTY, talents: {}, description: '', tags: [] });
  assert.ok(made.id && made.id !== cleanArmy(null).id);
  assert.equal(cleanArmy({}, { keepEmptyId: true }).id, null, 'the army being edited may have none yet');
});

test('an army may name any mini by its key, whether the game data here lists it or not', () => {
  const a = army({ minis: ['footmen', 'a-mini-from-a-later-patch', null, null, null, null], talents: { footmen: 2,
    'a-mini-from-a-later-patch': 0 } });
  assert.deepEqual(cleanArmy(a), a, 'the mini stays: the game data may not have caught up with it');
  assert.equal(minisLeftOut(a), 0);
  // what is no key is left out, and counted where the player is to be told (an Armory file changed by hand)
  const odd = { leader: 'Not A Key', minis: ['footmen', 'Also Bad', 7, '', null, 'harpies', 'a-seventh-is-not-counted'] };
  assert.deepEqual([cleanArmy(odd).leader, cleanArmy(odd).minis], [null, ['footmen', null, null, null, null, 'harpies']]);
  assert.equal(minisLeftOut(odd), 3);
  assert.equal(minisLeftOut(null), 0);
  assert.equal(minisLeftOut({ minis: 'text' }), 0);
  assert.equal(isSlug('a-mini-from-a-later-patch'), true);
  for (const no of ['', 'Has Capitals', '-starts-with-a-hyphen', 'x'.repeat(61), 7, null]) assert.equal(isSlug(no), false, String(no));
});

test('talents, army slots, a reward goal and a name are each kept as the tracker keeps them', () => {
  assert.deepEqual(cleanPicks([2, 0, 2, 5, 'one', 1.5]), [0, 2]);
  assert.deepEqual(cleanPicks('none'), []);
  assert.deepEqual(cleanSlots([{ type: 'Leader', tier: 0 }, { type: 'x'.repeat(50), tier: 99, boost: true }, { tier: -3, boost: 'yes' },
    7]),
    [{ type: 'Leader', tier: 0 }, { type: 'x'.repeat(40), tier: 20, boost: true }, { type: '', tier: 0 }, { type: '', tier: 0 }]);
  assert.deepEqual(cleanSlots('none'), []);
  assert.deepEqual(cleanPlan({ cost: 300, label: 'l'.repeat(200), set: '2026-01-01T00:00:00.000Z', extra: 1 }),
    { cost: 300, label: 'l'.repeat(LIMITS.goalLabel), set: '2026-01-01T00:00:00.000Z' });
  assert.deepEqual(cleanPlan({ cost: 300 }), { cost: 300, label: 'your picks' });
  for (const none of [null, 7, {}, { cost: 0 }, { cost: 1.5 }, { cost: '300' }]) assert.equal(cleanPlan(none), null);
  assert.equal(cleanAccountName(`  ${'n'.repeat(60)} `), 'n'.repeat(LIMITS.accountName));
  assert.equal(cleanAccountName(7), '');
  assert.deepEqual(cleanDraft({ leader: 'footmen', updated: '2026-01-01T00:00:00.000Z', minis: 'x' }),
    { id: null, name: 'Army', leader: 'footmen', minis: EMPTY, talents: {}, description: '', tags: [],
      updated: '2026-01-01T00:00:00.000Z' });
});

test('files that are right are left exactly as they are, also with what a newer tracker added to them', () => {
  const files = {
    armies: { [ACC]: [army(), { id: 'a2', name: 'No tags yet', leader: null, minis: EMPTY, talents: {} },
      army({ id: 'a3', addedByALaterVersion: { anything: true } })] },
    drafts: { [ACC]: { ...cleanDraft(army({ id: null })), updated: '2026-01-01T00:00:00.000Z' } },
    talents: { [ACC]: { [UNIT]: [0, 2] } },
    army: { [ACC]: { [UNIT]: [{ type: 'Leader', tier: 0 }, { type: 'Melee', tier: 2, boost: true }] } },
    plans: { [ACC]: { 'some-event': { cost: 300, label: 'your picks', set: '2026-01-01T00:00:00.000Z' } } },
    names: { accounts: { [ACC]: 'Main' }, units: { [UNIT]: 'footmen' } },
  };
  const before = clone(files);
  assert.deepEqual(correctFiles(files), []);
  assert.deepEqual(files, before);
  assert.deepEqual(correctFiles({}), [], 'files that are not there are nothing to put right');
});

test('entries that are not right are put right, or left out where nothing can be kept, and counted', () => {
  const files = {
    armies: { [ACC]: [army(), { id: 'a2', name: 'no minis at all' },
      { id: 'a3', name: 'nine minis', leader: 'Not A Mini', minis: ['x1', 'x2', 'x3', 'x4', 'x5', 'x6', 'x7', 'x8', 'x9'],
        talents: { x1: 7 },
        tags: 'not a list', description: 42, addedByALaterVersion: 1 }] },
    drafts: { [ACC]: { minis: 'x' }, other: cleanDraft(army()) },
    talents: { [ACC]: { [UNIT]: [5, 'two', 1, 1], another: 'text', fine: [0] } },
    army: { [ACC]: { [UNIT]: [{ type: 'Leader', tier: 99 }], another: 7 } },
    plans: { [ACC]: { goal: { cost: 300, label: 7 }, none: { cost: 0 }, fine: { cost: 5, label: 'x' } } },
    names: { accounts: { [ACC]: '  Main  ', other: 7 }, units: { [UNIT]: 'Not A Mini', fine: 'footmen' } },
  };
  const corrected = correctFiles(files);
  assert.deepEqual(corrected, [['armies', ACC, 2], ['drafts', ACC, 1], ['talents', ACC, 2], ['army', ACC, 2], ['plans', ACC, 2],
    ['names', null, 3]]);
  assert.deepEqual(files.armies[ACC][0], army());
  assert.deepEqual(files.armies[ACC][1], { id: 'a2', name: 'no minis at all', leader: null, minis: EMPTY, talents: {}, description: '',
    tags: [] });
  assert.deepEqual(files.armies[ACC][2], { id: 'a3', name: 'nine minis', leader: null, minis: ['x1', 'x2', 'x3', 'x4', 'x5', 'x6'],
    talents: {},
    tags: [], description: '42', addedByALaterVersion: 1 });
  assert.deepEqual(files.drafts[ACC].minis, EMPTY);
  assert.deepEqual(files.talents[ACC], { [UNIT]: [1], fine: [0] });
  assert.deepEqual(files.army[ACC], { [UNIT]: [{ type: 'Leader', tier: 20 }] });
  assert.deepEqual(files.plans[ACC], { goal: { cost: 300, label: '7' }, fine: { cost: 5, label: 'x' } });
  assert.deepEqual(files.names, { accounts: { [ACC]: 'Main' }, units: { fine: 'footmen' } });
  // once put right, there is nothing more to do
  assert.deepEqual(correctFiles(files), []);
});

test('a file read at start is put right, kept as it was beside it, and noted as a problem', async (t) => {
  const { ctx, cleanup } = await testContext({ files: {
    'armies.json': { [ACC]: [army(), { id: 'a2', name: 'no minis at all', tags: 'not a list' }] },
    'talents.json': { [ACC]: { [UNIT]: [0, 2] } } } });
  t.after(cleanup);
  assert.deepEqual(ctx.user.armies[ACC][1], { id: 'a2', name: 'no minis at all', leader: null, minis: EMPTY, talents: {}, description: '',
    tags: [] });
  assert.deepEqual(ctx.user.armies[ACC][0], army());
  const told = ctx.errorLog.list().filter((e) => e.source === 'data file').map((e) => e.message);
  assert.equal(told.length, 1, 'the talents were right: nothing to say of them');
  assert.match(told[0], /^armies\.json held an entry for account …\w{8} that was not as the tracker keeps it\. It was put right/);
  assert.match(told[0], /The file as it was is kept as armies\.json\.corrupt-/);
  await flushWrites();
  const names = await readdir(ctx.paths.DATA);
  const copy = names.find((n) => n.startsWith('armies.json.corrupt-'));
  assert.equal(JSON.parse(await readFile(path.join(ctx.paths.DATA, copy), 'utf8'))[ACC][1].tags, 'not a list');
  assert.deepEqual(JSON.parse(await readFile(path.join(ctx.paths.DATA, 'armies.json'), 'utf8'))[ACC][1].tags, []);
  assert.equal(names.some((n) => n.startsWith('talents.json.corrupt-')), false);
});

test('a restored backup is put right the same way, and the answer says which parts were', async (t) => {
  const { ctx, cleanup } = await testContext();
  t.after(cleanup);
  const later = army({ id: 'a3', minis: ['a-mini-from-a-later-patch', null, null, null, null, null], talents: {} });
  const backup = clone(buildBackup({ armies: { [ACC]: [army(), { id: 'a2', name: 'nine minis', minis: Array(9).fill('footmen') }, later] },
    talents: { [ACC]: { [UNIT]: [0, 2] } }, plans: { [ACC]: { goal: { cost: 300, label: 'x' } } } }));
  const r = await ctx.user.restore(backup);
  assert.deepEqual([r.restored, r.incomplete, r.corrected], [['talents', 'armies', 'plans'], [], ['armies']]);
  assert.deepEqual(ctx.user.armies[ACC].map((a) => a.minis.length), [6, 6, 6]);
  assert.deepEqual(ctx.user.armies[ACC][2], later, 'a mini the game data does not know stays');
  assert.match(ctx.errorLog.list().at(-1).message, /^armies\.json held an entry for account/);
  ctx.errorLog.clear();
  // a backup that is right says nothing of it
  assert.deepEqual((await ctx.user.restore(clone(buildBackup({ armies: { [ACC]: [army()] } })))).corrected, []);
  assert.equal(ctx.errorLog.list().length, 0);
});

test('what is saved through the tracker\'s own code is kept by the same rules', async (t) => {
  const { ctx, cleanup } = await testContext();
  t.after(cleanup);
  const u = ctx.user;
  await u.saveArmy(ACC, { id: 'a1', name: 'Rush', minis: 'x', tags: 'not a list' });
  await u.setTalents(ACC, UNIT, [2, 2, 9]);
  await u.setArmySlots(ACC, UNIT, [{ type: 'Leader', tier: 99 }]);
  await u.setPlan(ACC, 'goal', { cost: 300, label: 7 });
  await u.setPlan(ACC, 'none', { cost: 0 });
  await u.setDraft(ACC, { minis: 'x' });
  await u.setAccountName(ACC, `  ${'n'.repeat(60)}`);
  await u.setUnitSlug(UNIT, 'Not A Mini');
  await u.setArmies('other', [{ name: 'One' }, 7]);
  assert.deepEqual(u.armies[ACC], [{ id: 'a1', name: 'Rush', leader: null, minis: EMPTY, talents: {}, description: '', tags: [],
    rev: 1 }]);
  assert.deepEqual([u.talents[ACC][UNIT], u.army[ACC][UNIT]], [[2], [{ type: 'Leader', tier: 20 }]]);
  assert.deepEqual(u.plans[ACC], { goal: { cost: 300, label: '7' } });
  assert.deepEqual(u.drafts[ACC].minis, EMPTY);
  assert.equal(u.names.accounts[ACC], 'n'.repeat(LIMITS.accountName));
  assert.equal(UNIT in u.names.units, false);
  assert.deepEqual(u.armies.other.map((a) => [a.name, a.minis.length]), [['One', 6], ['Army', 6]]);
  // so a load finds nothing to put right in what was saved
  assert.deepEqual(correctFiles(clone({ armies: u.armies, drafts: u.drafts, talents: u.talents, army: u.army, plans: u.plans,
    names: u.names })), []);
});

test('an account keeps at most 50 saved armies, however they come in, and a restore keeps every army it has', async () => {
  const { ctx, cleanup } = await testContext();
  const u = ctx.user;
  const many = (n, from = 0) => Array.from({ length: n }, (_, i) => ({ id: `a${from + i}`, name: `Army ${from + i}` }));
  try {
    // all at once: 50 is kept, 51 refused with the reason, and nothing changes then
    assert.equal((await u.setArmies(ACC, many(50))).length, 50);
    await assert.rejects(u.setArmies(ACC, many(51)), (e) => e.status === 400 && /at most 50 saved armies/.test(e.message));
    assert.equal(u.armies[ACC].length, 50);
    // one more: refused; one saved over another: fine, and kept as the rulebook keeps it
    await assert.rejects(u.saveArmy(ACC, { id: 'new', name: 'One too many' }), /at most 50/);
    const kept = await u.saveArmy(ACC, { id: 'a3', name: '  Renamed  ', minis: 'x' });
    assert.deepEqual([kept.name, kept.minis.length, u.armies[ACC].length], ['Renamed', 6, 50]);
    // a backup that holds more (changed by hand, or from a later version) is restored whole
    const backup = buildBackup({ ...u.backupFiles(), armies: { [ACC]: many(60, 100) } });
    await u.restore(backup);
    assert.equal(u.armies[ACC].length, 60);
    // ... and then nothing more can be added until some are deleted
    await assert.rejects(u.saveArmy(ACC, { id: 'new', name: 'More' }), /at most 50/);
    assert.ok(await u.saveArmy(ACC, { id: 'a100', name: 'Saved over' }), 'one that is there can still be changed');
  } finally {
    await cleanup();
  }
});
