// What the PvP tab shows of an account's season (web/scripts/lib/pvp-season.js: standing, pvpView, roadProgress,
// endRewards, seasonName, seasonSummaries, seasonSpan), from a PvP table and the save's numbers handed in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { standing, setAt, roadProgress, endRewards, pvpView, seasonName, seasonSummaries, seasonSpan }
  from '../web/scripts/lib/pvp-season.js';
import { DAY } from '../web/scripts/lib/constants.js';
import { iso } from './helpers.mjs';

const now = Date.UTC(2026, 4, 10, 12);
const pvp = {
  ranks: [{ id: 'r0', name: 'Unranked', from: 0 }, { id: 'r1', name: 'Bronze', from: 1000 }, { id: 'r2', name: 'Silver', from: 3000 },
    { id: 'r3', name: 'Gold', from: 6000 }, { id: 'r4', name: 'Champion', from: 9000 }],
  seasons: [
    { id: 's1', saveId: 'save-1', name: 'Season 1', start: iso(now - 40 * DAY), end: iso(now - 10 * DAY), victoryRoad: [], endRewards: [] },
    { id: 's2', saveId: 'save-2', name: 'Season 2', start: iso(now - 10 * DAY), end: iso(now + 20 * DAY),
      victoryRoad: [{ vp: 50, reward: 'a' }, { vp: 150, reward: 'b' }, { vp: 400, reward: 'c' }],
      endRewards: [{ rank: 'r1', rewards: ['bronze'] }, { rank: 'r3', rewards: ['gold'] }, { rank: 'r4', rewards: ['champ'] },
        { rank: 'r4', top: true, rewards: ['top 100'] }] },
  ],
};
const season = pvp.seasons[1];

test('the save\'s numbers count for the season that runs only once the account has played in it', () => {
  const mine = { season: 'save-2', honor: 3500, vp: 100 };
  assert.deepEqual(standing(pvp, mine, now), { season, mySeason: season, stale: false });
  // the save still has last season's numbers: they are stale
  const old = standing(pvp, { season: 'save-1', honor: 8000, vp: 900 }, now);
  assert.deepEqual([old.season.id, old.mySeason.id, old.stale], ['s2', 's1', true]);
  // a season the table doesn't have while one it has runs: an older one, so its numbers are stale too
  assert.deepEqual(standing(pvp, { season: 'unknown', honor: 1, vp: 1 }, now), { season, mySeason: null, stale: true });
  assert.deepEqual(standing(pvp, null, now), { season, mySeason: null, stale: false });
  // between seasons there is none to be stale against
  const between = standing(pvp, mine, now + 60 * DAY);
  assert.deepEqual([between.season, between.stale], [null, false]);
});

test('Victory Road: how far to the next reward, and how many are reached', () => {
  const at = (vp, stale = false) => roadProgress(season, { vp }, stale);
  assert.deepEqual(at(0), { vp: 0, next: season.victoryRoad[0], pct: 0, reached: 0 });
  assert.deepEqual(at(25), { vp: 25, next: season.victoryRoad[0], pct: 50, reached: 0 });
  assert.deepEqual(at(50), { vp: 50, next: season.victoryRoad[1], pct: 0, reached: 1 }, 'a reward is reached at its points');
  assert.deepEqual(at(100), { vp: 100, next: season.victoryRoad[1], pct: 50, reached: 1 }, 'from the step before, not from nothing');
  assert.deepEqual(at(400), { vp: 400, next: null, pct: 100, reached: 3 });
  assert.deepEqual(at(9999), { vp: 9999, next: null, pct: 100, reached: 3 });
  // stale numbers, and no numbers, are a road not begun
  assert.deepEqual(at(300, true), at(0));
  assert.deepEqual(roadProgress(season, null, false), at(0));
});

test('season-end rewards: the account\'s rank, and the next rank that has some', () => {
  const at = (honor, stale = false) => endRewards(pvp, season, honor == null ? null : { honor }, stale);
  const names = (r) => [r.rank.name, r.row?.rewards ?? null, r.lowest.name, r.target?.name ?? null, r.targetRow?.rewards ?? null, r.more];
  assert.deepEqual(names(at(500)), ['Unranked', null, 'Bronze', 'Bronze', ['bronze'], 500], 'below the lowest rank with rewards');
  assert.deepEqual(names(at(1000)), ['Bronze', ['bronze'], 'Bronze', 'Gold', ['gold'], 5000],
    'a rank without rewards between is passed over');
  assert.deepEqual(names(at(3500)), ['Silver', null, 'Bronze', 'Gold', ['gold'], 2500], 'a rank that has none itself');
  assert.deepEqual(names(at(9500)), ['Champion', ['champ'], 'Bronze', null, null, null],
    'the top rank: its own row, not the top players\'');
  // stale numbers, or none: the first rank, and no honor to count from
  assert.deepEqual(names(at(8000, true)), ['Unranked', null, 'Bronze', 'Bronze', ['bronze'], null]);
  assert.deepEqual(names(at(null)), names(at(8000, true)));
  // a season without any season-end rewards
  const bare = endRewards(pvp, { ...season, endRewards: [] }, { honor: 3500 }, false);
  assert.deepEqual([bare.row, bare.lowest, bare.target, bare.more], [null, null, null, null]);
});

test('the record and matches shown are the save\'s season, named when it isn\'t the one that runs', () => {
  const mine = (s) => ({ season: s, honor: 3500, vp: 100 });
  assert.deepEqual(pvpView(pvp, mine('save-2'), now), { season, mySeason: season, stale: false, current: true, label: null });
  // the save still names last season: its record and matches, named, so a change can still be marked
  const old = pvpView(pvp, mine('save-1'), now);
  assert.deepEqual([old.current, old.stale, old.label], [false, true, 'Season 1']);
  // the save names a season the game data doesn't have yet: the one played now
  const later = Date.parse(season.end) + DAY;
  assert.equal(pvpView(pvp, mine('unknown'), later).label, 'This season (it isn\'t in the tracker\'s game data yet)');
  // while a season the game data has runs, one it doesn't name is an older one
  assert.equal(pvpView(pvp, mine('unknown'), now).label, 'An earlier season');
  // nothing in the save: nothing to name
  assert.equal(pvpView(pvp, null, now).label, null);
  assert.equal(seasonName(pvp, 'save-1'), 'Season 1');
  assert.equal(seasonName(pvp, 'gone'), 'An earlier season');
});

test('past seasons: one summary each, the newest first, with what is still to mark', () => {
  const log = [
    { id: 'a', t: iso(now - 30 * DAY), season: 'save-1', honor: 1000, vp: 80, wins: 1 },
    { id: 'b', t: iso(now - 29 * DAY), season: 'save-1', honor: 900, vp: 160, losses: 1 },
    { id: 'c', t: iso(now - 28 * DAY), season: 'save-1', honor: 950, vp: 160, unexplained: true },
    { id: 'd', t: iso(now - 5 * DAY), season: 'save-2', honor: 1100, vp: 80, wins: 2, estimated: true },
    { id: 'e', t: iso(now - 4 * DAY), season: 'save-2', honor: 1200, vp: 240, unexplained: true, manual: 'win', wins: 1 },
  ];
  const [two, one] = seasonSummaries(log);
  assert.deepEqual(two, { season: 'save-2', from: log[3].t, to: log[4].t, wins: 3, losses: 0, estimated: true, honorOnly: false,
    unexplained: 0, honor: 1200, vp: 240 });
  assert.deepEqual([one.season, one.wins, one.losses, one.unexplained, one.honor], ['save-1', 1, 1, 1, 950]);
  assert.deepEqual(seasonSummaries(undefined), []);
});

test('a season\'s charts span its dates, or its readings where the game data has no dates', () => {
  const t = (d) => iso(now + d * DAY);
  assert.deepEqual(seasonSpan(season, [{ t: t(-5) }], now), { start: now - 10 * DAY, end: now }, 'one that runs: to now');
  assert.deepEqual(seasonSpan(pvp.seasons[0], [{ t: t(-30) }], now), { start: now - 40 * DAY, end: now - 10 * DAY });
  assert.deepEqual(seasonSpan(null, [{ t: t(-60) }, { t: t(-50) }], now), { start: now - 60 * DAY, end: now - 50 * DAY });
  assert.deepEqual(seasonSpan(null, [], now), { start: now, end: now });
});

test('the last modifier set of a season ends with the season', () => {
  const t0 = Date.parse(season.start);
  const pvpOne = { ...pvp, seasons: [{ ...season, rotation: { start: season.start, periodDays: 1000, sets: [['a']] } }] };
  assert.equal(setAt(pvpOne, t0 + DAY).end, Date.parse(season.end));
});
