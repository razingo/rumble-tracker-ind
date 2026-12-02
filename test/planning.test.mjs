// What the G.R.I.D., Progress and Collection tabs work out (web/scripts/lib/planning.js), from a state handed in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cooldownLimits, specialSlugs, gridCooldowns, progressPoints, enoughHistory, lifetimeOf, rateOf, dailyDeltas,
  legendaryProjection, slowestRow, closestToLevel, closestToRarity, MIN_SPAN } from '../web/scripts/lib/planning.js';
import { DAY, HOUR } from '../web/scripts/lib/constants.js';

test('a mini the G.R.I.D. offered is held back until enough others of its kind were offered', () => {
  assert.deepEqual(cooldownLimits({}), { mini: 12, leader: 16, special: 20 }, 'the usual limits');
  const store = { rules: { recentlySeen: { m_mini: 2, m_leader: 1, m_superSpecialAwesomeMini: 3 }, specialMinis: ['id-rag',
    'id-nobody'] } };
  assert.deepEqual(cooldownLimits(store), { mini: 2, leader: 1, special: 3 });
  const leaders = new Set(['rag', 'jaina', 'thrall']);
  const isLeader = (slug) => leaders.has(slug);
  const grid = (seen, ...slugs) => ({ seen, items: slugs.map((slug) => ({ slug, mini: `id-${slug}` })) });
  // oldest first
  const history = [grid('d1', 'rag', 'footman'), grid('d2', 'jaina', 'gnoll', 'harpy'), grid('d3', 'thrall', 'footman'),
    { seen: 'd4', items: [{ slug: 'drake', mini: 'id-drake' }, { mini: 'id-unknown' }] }];
  assert.deepEqual([...specialSlugs(history, store)], ['rag'], 'the special leaders the grids seen name');
  const held = gridCooldowns(history, store, isLeader);
  // minis, newest grid first: drake (0 others since); footman (2: drake and the mini the game data doesn't have yet,
  // which counts though it has no name, so footman is back); gnoll and harpy (more)
  assert.deepEqual(held.get('drake'), { place: 0, limit: 2, lastSeen: 'd4', leader: false });
  assert.equal(held.has('footman'), false, 'a new mini offered since counts toward it');
  assert.equal(held.has('id:id-unknown'), false, 'a mini without a name has no cooldown of its own to show');
  // without the new mini, footman would still be held, counted where it was last offered
  const named = history.map((g) => ({ ...g, items: g.items.filter((x) => x.slug) }));
  assert.deepEqual(gridCooldowns(named, store, isLeader).get('footman'), { place: 1, limit: 2, lastSeen: 'd3', leader: false });
  assert.equal(held.has('gnoll') || held.has('harpy'), false, 'two others came since');
  // leaders: thrall (0), jaina (1: at the limit of 1, so back), rag (2 others, but special: limit 3)
  assert.deepEqual(held.get('thrall'), { place: 0, limit: 1, lastSeen: 'd3', leader: true });
  assert.equal(held.has('jaina'), false);
  assert.deepEqual(held.get('rag'), { place: 2, limit: 3, lastSeen: 'd1', leader: true });
  assert.deepEqual([...gridCooldowns(undefined, store, isLeader)], []);
});

const ARC = '1'.repeat(32), CORE = '2'.repeat(32);
const point = (t, arc, stars, lv, core = 0) => ({ t, day: new Date(t).toISOString().slice(0, 10), stars, lv,
  cur: { [ARC]: [0, arc], [CORE]: [0, core] } });
const t0 = Date.UTC(2026, 4, 1);

test('a rate is told from the last days of the history, and only with enough of it', () => {
  assert.deepEqual(progressPoints(null), []);
  const days = [point(t0 + 2 * DAY, 300, 12, 40), point(t0 + DAY, 200, 11, 40), point(t0 + 2 * DAY, 300, 12, 40)];
  const progress = { first: point(t0, 100, 10, 40), days };
  const pts = progressPoints(progress);
  assert.deepEqual(pts.map((p) => p.t), [t0, t0 + DAY, t0 + 2 * DAY], 'oldest first, each time once');
  assert.equal(enoughHistory(pts), true);
  assert.equal(lifetimeOf(pts[0], ARC), 100);
  assert.equal(lifetimeOf(pts[0], 'no such currency'), null);
  assert.equal(rateOf(pts, (p) => lifetimeOf(p, ARC)), 100);
  assert.equal(rateOf(pts, (p) => p.stars), 1);
  assert.equal(rateOf(pts, (p) => lifetimeOf(p, 'x')), null, 'nothing known of it');
  assert.equal(rateOf(pts.slice(0, 1), (p) => p.stars), null, 'one point is no rate');
  // only the last 7 days count: a big jump before them does not
  const long = progressPoints({ first: point(t0, 0, 0, 0), days: [point(t0 + 20 * DAY, 7000, 0, 0), point(t0 + 27 * DAY, 7700, 0, 0)] });
  assert.equal(rateOf(long, (p) => lifetimeOf(p, ARC)), 100);
  assert.equal(rateOf(long, (p) => lifetimeOf(p, ARC), 30), 7700 / 27);
  // a week and more without the tracker (the PC off): the rate is told over the gap, from the lifetime totals
  const away = progressPoints({ first: point(t0, 0, 0, 0), days: [point(t0 + 10 * DAY, 1000, 0, 0), point(t0 + 20 * DAY, 2000, 0, 0),
    point(t0 + 20 * DAY + HOUR, 2010, 0, 0)] });
  assert.equal(rateOf(away, (p) => lifetimeOf(p, ARC)), (1010 / (10 * DAY + HOUR)) * DAY);
  // under 12 hours of history: no rate
  const short = progressPoints({ first: point(t0, 0, 0, 0), days: [point(t0 + MIN_SPAN - 1, 50, 0, 0)] });
  assert.equal(enoughHistory(short), false);
  assert.equal(rateOf(short, (p) => lifetimeOf(p, ARC)), null);
  assert.equal(MIN_SPAN, 12 * HOUR);
  // the change from each day to the next
  const sorted = [point(t0, 100, 10, 40), point(t0 + DAY, 250, 11, 41), point(t0 + 2 * DAY, 300, 11, 43)];
  assert.deepEqual(dailyDeltas({ days: sorted }, (p) => lifetimeOf(p, ARC)), [{ day: '2026-05-02', value: 150 }, { day: '2026-05-03',
    value: 50 }]);
  assert.deepEqual(dailyDeltas({ days: sorted }, (p) => lifetimeOf(p, 'x')), []);
  // days the tracker did not run on each have a slot, with what came in over all of them
  const away3 = [point(t0, 100, 10, 40), point(t0 + 3 * DAY, 700, 11, 41)];
  const gapped = dailyDeltas({ days: away3 }, (p) => lifetimeOf(p, ARC));
  assert.deepEqual(gapped.map((d) => d.day), ['2026-05-02', '2026-05-03', '2026-05-04']);
  assert.deepEqual(gapped[0].gap, { days: 3, value: 600 });
  assert.ok(gapped.every((d) => d.gap === gapped[0].gap && d.value === 0));
  assert.deepEqual(dailyDeltas(undefined, (p) => p.lv), []);
  assert.equal(dailyDeltas({ days: Array.from({ length: 40 }, (_, i) => point(t0 + i * DAY, i, 0, 0)) }, (p) => lifetimeOf(p,
    ARC)).length, 30);
});

test('when every owned mini could be Legendary: what is left, what a day brings, and how long that takes', () => {
  const units = [{ id: 'a', need: { arcEnergy: 1000, stars: 20, cores: { rareCore: 1 } } },
    { id: 'b', need: { arcEnergy: 500, stars: 0, cores: { rareCore: 1, epicCore: 1 } } },
    { id: 'c', synthetic: true, need: { arcEnergy: 9999, stars: 99, cores: {} } }];
  const have = { arcEnergy: 300, rareCore: 2, epicCore: 0 };
  const progress = { first: point(t0, 0, 0, 0, 0), days: [point(t0 + 2 * DAY, 400, 10, 0, 0)] };
  const rows = legendaryProjection({ units, progress, currencyIds: { arcEnergy: ARC, rareCore: CORE, epicCore: 'e'.repeat(32) },
    remaining: (u) => u.need, balance: (role) => have[role] });
  assert.deepEqual(rows, [
    { key: 'arcEnergy', left: 1200, rate: 200, days: 6 },
    { key: 'stars', left: 20, rate: 5, days: 4 },
    { key: 'rareCore', left: 0, rate: 0, days: 0 }, // (enough already: done, whatever a day brings)
    { key: 'epicCore', left: 1, rate: null, days: null }, // (nothing known of what a day brings: not "never")
  ], 'minis every player owns are left out');
  assert.equal(slowestRow(rows).key, 'epicCore');
  assert.equal(slowestRow(rows.slice(0, 3)).key, 'arcEnergy');
  assert.equal(slowestRow([rows[2]]), undefined, 'all done');
  // no history at all: what is left is still told
  const bare = legendaryProjection({ units, progress: null, currencyIds: {}, remaining: (u) => u.need, balance: () => 0 });
  assert.deepEqual(bare.map((r) => [r.key, r.left, r.rate, r.days]).slice(0, 2), [['arcEnergy', 1500, null, null], ['stars', 20, null,
    null]]);
  // what is not known yet goes before what is never earned, before the longest time
  const row = (key, days) => ({ key, left: 1, days });
  assert.equal(slowestRow([row('a', 9), row('b', Infinity), row('c', null), row('d', 99)]).key, 'c');
  assert.equal(slowestRow([row('a', 9), row('b', Infinity), row('d', 99)]).key, 'b');
  assert.equal(slowestRow([row('a', 9), row('d', 99)]).key, 'd');
});

test('the planner lists the minis closest to their next step, the closest first', () => {
  const units = [
    { id: 'half', xpLevel: 3, xp: 50, xpNeeded: 100, stars: 5, rarity: 0 },
    { id: 'near', xpLevel: 9, xp: 95, xpNeeded: 100, stars: 9, rarity: 0 },
    { id: 'nearer-by-less', xpLevel: 2, xp: 19, xpNeeded: 20, stars: 30, rarity: 1 },
    { id: 'maxed', xpLevel: 30, xp: 0, xpNeeded: 100, stars: 0, rarity: 2 },
    { id: 'no-xp-row', xpLevel: 4, xp: 0, xpNeeded: 0, stars: 10, rarity: 0 },
  ];
  assert.deepEqual(closestToLevel(units, 30, 8).map((x) => [x.u.id, x.pct, x.togo]),
    [['nearer-by-less', 0.95, 1], ['near', 0.95, 5], ['half', 0.5, 50]], 'of two as far along, the one with less to go');
  assert.deepEqual(closestToLevel(units, 30, 1).map((x) => x.u.id), ['nearer-by-less']);
  const steps = [{ stars: 10, arcEnergy: 500 }, { stars: 30, arcEnergy: 100 }];
  const next = (u) => steps[u.rarity] || null;
  assert.deepEqual(closestToRarity(units, next, 8).map((x) => [x.u.id, x.pct, x.togo]), [
    ['nearer-by-less', 1, 0], ['no-xp-row', 1, 0], ['near', 0.9, 1], ['half', 0.5, 5]],
  'done first, the cheaper upgrade leading; a mini with no upgrade left out');
  assert.equal(closestToRarity([{ id: 'over', stars: 99, rarity: 0 }], next, 8)[0].pct, 1, 'more stars than needed is full, not more');
  assert.deepEqual(closestToRarity(units, () => null, 8), []);
});
