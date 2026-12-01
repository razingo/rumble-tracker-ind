// The page's calculations (web/scripts) that have no test of their own: schedules, PvP records and win rates,
// formatting, tags, G.R.I.D. rarities, requests, the faction list, and the Diamond slot count. The wrappers in
// units.js and army-code.js get one check each that they reach their lib with the page's tables.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { occurrences, rotationAt, rotationName } from '../web/scripts/lib/schedule.js';
import { DAY, HOUR, MINUTE } from '../web/scripts/lib/constants.js';
import { fmt, esc, span, spanWords, ago, localDay, when, dayOnly, titleCase, plural, megabytes } from '../web/scripts/lib/format.js';
import { seasonAt, rankOf, nextRank, setAt, record, streak, matchesWithMods, modifierStats, withModifiers,
  winRateSeries } from '../web/scripts/lib/pvp-season.js';
import { setTables, setState, getJson, post, FAMILIES } from '../web/scripts/core.js';
import { RULES } from './helpers.mjs';
import { nextUpgrade, xpToMax, armyOf, totalLevel, diamondSlots, remainingToLegendary, effectivePicks,
  unitName, gridRarityOf } from '../web/scripts/units.js';

test('schedules handle the n-th weekday of a month, fixed days and one-off events', () => {
  // 2nd Wednesday of every month, 18:00 UTC, 7 days
  const ev = { schedule: { kind: 'nthWeekday', every: 'month', nth: 2, weekday: 3, hourUtc: 18, days: 7, fromYear: 2026, month: 1 } };
  const runs = occurrences(ev, Date.UTC(2026, 10, 1), Date.UTC(2026, 11, 31));
  assert.deepEqual(runs.map((r) => new Date(r.start).toISOString()), ['2026-11-11T18:00:00.000Z', '2026-12-09T18:00:00.000Z']);
  assert.equal(runs[0].end - runs[0].start, 7 * DAY);
  const yearly = { schedule: { kind: 'dayOfMonth', every: 'year', month: 12, day: 15, hourUtc: 10, days: 3, fromYear: 2025 } };
  assert.equal(occurrences(yearly, Date.UTC(2026, 11, 16), Date.UTC(2026, 11, 17)).length, 1); // still running
  const once = { schedule: { kind: 'once', start: '2026-05-01T00:00:00Z', end: '2026-05-03T00:00:00Z' } };
  assert.equal(occurrences(once, Date.UTC(2026, 4, 2), Date.UTC(2026, 4, 2, 1)).length, 1);
  assert.equal(occurrences(once, Date.UTC(2026, 4, 4), Date.UTC(2026, 4, 5)).length, 0);
  const until = { schedule: { ...ev.schedule, until: '2026-11-30' } };
  assert.equal(occurrences(until, Date.UTC(2026, 11, 1), Date.UTC(2026, 11, 31)).length, 0);
});

test('rotations wrap around and work before their start', () => {
  const rot = { start: '2026-01-01T00:00:00Z', periodDays: 7, list: ['A', { name: 'B', type: 'Siege' }, 'C'] };
  assert.equal(rotationAt(rot, Date.UTC(2026, 0, 3)).item, 'A');
  assert.equal(rotationName(rotationAt(rot, Date.UTC(2026, 0, 9)).item), 'B Siege');
  assert.equal(rotationAt(rot, Date.UTC(2026, 0, 22)).item, 'A');
  assert.equal(rotationAt(rot, Date.UTC(2025, 11, 30)).item, 'C');
});

const PVP = {
  seasons: [{ id: 's1', saveId: 'x', start: '2026-01-01T00:00:00Z', end: '2026-02-01T00:00:00Z',
    rotation: { start: '2026-01-01T00:00:00Z', periodDays: 3, sets: [['m1', 'm2'], ['m2', 'm3']] } }],
  ranks: [{ id: 'r0', from: 0 }, { id: 'r1', from: 1000 }, { id: 'r2', from: 2000 }],
};
const at = (day) => new Date(Date.UTC(2026, 0, day, 12)).toISOString();

test('finds the PvP season, rank and modifiers at a given time', () => {
  assert.equal(seasonAt(PVP, Date.UTC(2026, 0, 5)).id, 's1');
  assert.equal(seasonAt(PVP, Date.UTC(2026, 1, 5)), null);
  assert.equal(rankOf(PVP, 1500).id, 'r1');
  assert.equal(nextRank(PVP, rankOf(PVP, 1500)).id, 'r2');
  assert.equal(nextRank(PVP, rankOf(PVP, 2500)), null);
  assert.deepEqual(setAt(PVP, Date.UTC(2026, 0, 2)).mods, ['m1', 'm2']);
  assert.deepEqual(setAt(PVP, Date.UTC(2026, 0, 5)).mods, ['m2', 'm3']);
  assert.deepEqual(setAt(PVP, Date.UTC(2026, 0, 8)).mods, ['m1', 'm2']);
  assert.equal(setAt(PVP, Date.UTC(2026, 1, 5)), null);
});

test('counts PvP records, streaks and win rates by modifier', () => {
  const log = [
    { t: at(1), start: true },
    { t: at(2), wins: 1, losses: 0 },               // m1 m2
    { t: at(2), wins: 0, losses: 1, estimated: true },
    { t: at(5), wins: 1, losses: 0 },               // m2 m3
    { t: at(5), unexplained: true },                 // not a match until marked
    { t: at(6), wins: 2, losses: 0 },
  ];
  assert.deepEqual(record(log), { wins: 4, losses: 1, estimated: true, honorOnly: false });
  assert.deepEqual(record(log, Date.UTC(2026, 0, 4)).wins, 3);
  assert.deepEqual(streak(log), { kind: 'win', n: 3 });
  const matches = matchesWithMods(PVP, log);
  assert.equal(matches.length, 4);
  assert.deepEqual(modifierStats(matches), { m1: { wins: 1, losses: 1 }, m2: { wins: 4, losses: 1 }, m3: { wins: 3, losses: 0 } });
  assert.equal(withModifiers(matches, ['m1']).length, 2);
  assert.equal(withModifiers(matches, ['m1', 'm3']).length, 0);
  assert.equal(withModifiers(matches, []).length, 4);
  const series = winRateSeries(withModifiers(matches, ['m2']));
  assert.deepEqual(series.map((p) => p.rate), [1, 0.5, 2 / 3, 0.8]);
});

const MINIS = { minis: [
  { slug: 'boss', name: 'Boss', category: 'Leader', talents: [{}, {}, {}],
    fixedArmySlots: ['Melee', 'Ranged', 'Wildcard'], armySlotUpgrades: ['Tank', 'Flying', 'Spell'] },
  { slug: 'grunt', name: 'Grunt', category: 'Unit', talents: [{}, {}, {}] },
] };
setTables(RULES, MINIS);
const unit = (o) => ({ id: 'abcdef0123456789', slug: 'grunt', level: 5, rarity: 0, stars: 0, talents: 0,
  talentPicks: [], xp: 0, xpNeeded: 10, xpLevel: 1, ...o });

// The rules are tested in their lib tests; these check only that each wrapper hands them the page's tables and state.
test('the mini wrappers reach the game rules with the page\'s tables and balances', () => {
  setState({ currencies: [{ id: 'arc', balance: 150 }] });
  assert.equal(nextUpgrade(unit({ stars: 5 })).ready, true);
  assert.deepEqual(remainingToLegendary(unit({ stars: 3 })), { arcEnergy: 400, stars: 12, cores: { epicCore: 1 } });
  assert.equal(xpToMax(unit({ xpLevel: 1, xp: 4, xpNeeded: 10 })), 6 + 20 + 40);
  assert.deepEqual(effectivePicks(unit({ talents: 3, talentPicks: [1] })), [0, 1, 2]); // all unlocked: all count
  assert.equal(unitName(unit({ slug: null })), 'New mini abcdef01');
});

test('leader army slots come from the page\'s tables, and the leaders\' slots are counted towards Diamond', () => {
  const leader = unit({ slug: 'boss', level: 10, army: [
    { type: 'Leader', tier: 2 }, { type: 'Spell', tier: 3 }, { type: 'x', tier: 1 }, { type: 'Spell' },
    { type: 'Wildcard', tier: 1 }, { type: 'Tank', tier: 3 }, { type: 'Tank', tier: 3, boost: true },
  ] });
  assert.deepEqual(armyOf(leader).map((s) => s.type), ['Leader', 'Melee', 'Ranged', 'Wildcard', '', 'Tank', '']);
  assert.equal(totalLevel(leader), 12); // Leader slot at tier 2: +2
  const t = diamondSlots([leader, unit()]);
  assert.deepEqual([t.leaders, t.slots, t.diamonds, t.goldReady], [1, 7, 3, 1]);
});

test('formats numbers, dates, durations and day keys in en-US', () => {
  assert.equal(fmt(1234567), '1,234,567');
  assert.equal(fmt('x'), 'x');
  assert.equal(esc(`<a href="x">'&'</a>`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;');
  assert.equal(span(2 * DAY + 3 * HOUR), '2d 3h');
  assert.equal(span(4 * HOUR + 12 * MINUTE), '4h 12m');
  assert.equal(span(-5), '0m');
  assert.equal(spanWords(3 * DAY), '3 days');
  assert.equal(spanWords(5 * HOUR), '5 hours');
  assert.equal(spanWords(HOUR), '1 hour');
  assert.equal(spanWords(20 * MINUTE), '20 minutes');
  assert.equal(localDay(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
  assert.match(when(new Date(2026, 10, 19, 19, 0)), /^Thu, Nov 19, 7:00\sPM$/);
  assert.equal(dayOnly(new Date(2026, 10, 19)), 'Nov 19');
  assert.equal(titleCase('MAJOR TOME'), 'Major Tome');
  assert.equal(titleCase(' DUNGEON P.A.C.K.'), ' Dungeon P.A.C.K.', 'a part of a title, with its dots');
  assert.equal(titleCase('Major tome'), 'Major tome');
  assert.equal(plural(1, 'mini'), '1 mini');
  assert.equal(plural(1200, 'army', 'armies'), '1,200 armies');
  assert.equal(megabytes(3 * 1024 * 1024), '3.0');
  const now = Date.UTC(2026, 10, 30, 12);
  assert.equal(ago(now - 100, now), 'just now');
  assert.equal(ago(now - 5 * 1000, now), '5 seconds ago');
  assert.equal(ago(now - MINUTE, now), '1 minute ago');
  assert.equal(ago(now - 3 * HOUR, now), '3 hours ago');
  assert.equal(ago(null, now), 'never');
});

test('cleans tags, keeps them unique ignoring case and keeps the known spelling', async () => {
  const { cleanTag, cleanTags, withTag, LIMITS } = await import('../web/scripts/lib/limits.js');
  assert.equal(cleanTag('  rush   down '), 'rush down');
  assert.equal(cleanTag('x'.repeat(50)).length, LIMITS.tag);
  assert.deepEqual(cleanTags(['Rush', 'rush', ' ', 'Tank']), ['Rush', 'Tank']);
  assert.equal(cleanTags(Array.from({ length: 30 }, (_, i) => `t${i}`)).length, LIMITS.tagsPerArmy);
  assert.deepEqual(withTag(['Tank'], 'rush', ['Rush']), ['Tank', 'Rush']);
  assert.equal(withTag(['Tank'], 'tank'), null);
  assert.equal(withTag(['Tank'], '  '), null);
  assert.equal(withTag(Array.from({ length: 20 }, (_, i) => `t${i}`), 'new'), null);
});

test('a tag box adds a tag on Enter or a comma and removes the last on Backspace', async () => {
  const { tagKey } = await import('../web/scripts/lib/limits.js');
  const key = (k, value) => ({ key: k, target: { value }, preventDefault() { this.prevented = true; } });
  const enter = key('Enter', ' rush ');
  assert.deepEqual(tagKey(enter, ['Tank'], ['Rush']), ['Tank', 'Rush']);
  assert.equal(enter.prevented, true);
  assert.equal(enter.target.value, '');
  assert.equal(tagKey(key(',', 'tank'), ['Tank'], []), null);
  assert.deepEqual(tagKey(key('Backspace', ''), ['Tank', 'Rush'], []), ['Tank']);
  assert.equal(tagKey(key('Backspace', 'r'), ['Tank'], []), null);
  assert.equal(tagKey(key('a', ''), ['Tank'], []), null);
});

test('a G.R.I.D. slot\'s rarity comes from its store name and the rules', () => {
  setTables(RULES, { minis: [] });
  assert.deepEqual(gridRarityOf('EpicRarity_Leader'), { index: 2, label: 'Epic leader' });
  assert.deepEqual(gridRarityOf('CommonRarity_Troop'), { index: 0, label: 'Common' });
  assert.deepEqual(gridRarityOf('MythicRarity_Troop'), { index: -1, label: 'Mythic' });
  assert.deepEqual(gridRarityOf(undefined), { index: -1, label: '' });
});

test('requests turn failures into messages the page can show', async () => {
  const realFetch = globalThis.fetch;
  const answer = (status, body) => async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
  try {
    globalThis.fetch = answer(200, { ok: 1 });
    assert.deepEqual(await getJson('/x', 'the thing'), { ok: 1 });
    globalThis.fetch = answer(404, 'nope');
    await assert.rejects(getJson('/x', 'the thing'),
      (e) => e.status === 404 && /Could not load the thing\. Please try again/.test(e.message));
    globalThis.fetch = answer(400, { error: 'That name is too long.' });
    await assert.rejects(post('/x', {}), /That name is too long\./);
    globalThis.fetch = answer(200, 'not json');
    await assert.rejects(getJson('/x', 'the thing'), /the tracker's answer was damaged/);
    globalThis.fetch = async () => { throw new TypeError('Failed to fetch'); };
    await assert.rejects(post('/x', {}), /The tracker isn't responding/);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('an army code reads back as the army it was made from', async () => {
  const { encodeArmyCode, decodeArmyCode } = await import('../web/scripts/army-code.js');
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ prefix: 'rumblo:', shortIds: { 5: 'lead', 300: 'a', 7: 'b' } }));
  try {
    setTables(RULES, { minis: [{ slug: 'lead', talents: [{}, {}] }, { slug: 'a', talents: [{}] }, { slug: 'b', talents: [] }] });
    setState({ units: [] });
    const army = { leader: 'lead', minis: ['a', null, 'b', null, null, null], talents: { lead: 1 } };
    // lib/army-code.js has the code's own cases; here the round trip once, and the wrapper's words
    const { code, note } = await encodeArmyCode(army);
    assert.equal(note, '');
    assert.deepEqual(await decodeArmyCode(code), { army: { leader: 'lead', minis: ['a', 'b', null, null, null, null],
      talents: { lead: 1, a: 0, b: 0 } }, note: '' });
    // a mini this PC's game data doesn't know yet is named as left out
    assert.match((await encodeArmyCode({ ...army, minis: ['a', 'new-mini', null, null, null, null] })).note,
      /^Left out new-mini: it isn't in the tracker's game data yet.$/);
    await assert.rejects(encodeArmyCode({ ...army, leader: 'new-leader' }),
      /new-leader can't go in a code: it isn't in the tracker's game data yet/);
    await assert.rejects(encodeArmyCode({ ...army, leader: null }), /Pick a leader first/);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('the faction filters are the game data\'s list, and game data without one gives none', () => {
  try {
    setTables(RULES, { ...MINIS, families: ['Alliance', 'Horde', 'Neutral'] });
    assert.deepEqual(FAMILIES, ['Alliance', 'Horde', 'Neutral']);
    setTables(RULES, MINIS); // read by an earlier version of the tracker
    assert.deepEqual(FAMILIES, []);
  } finally {
    setTables(RULES, MINIS);
  }
});
