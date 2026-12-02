// What three tabs work out from an account's state, apart from drawing it: which minis the G.R.I.D. holds back (the
// G.R.I.D. tab), how fast the account earns and when every mini could be Legendary (Progress), and which minis are
// closest to their next step (the Collection's planner). Nothing here reads the page or the clock: the state, the
// game's tables and what else is needed are handed in.
import { DAY, HOUR } from './constants.js';

// The G.R.I.D.: a mini that was offered does not come back until enough others were

/** How many other minis must be offered before one comes back, by kind (store.json's rules, or the usual ones). */
export function cooldownLimits(store) {
  const rules = store?.rules?.recentlySeen || {};
  return { mini: rules.m_mini || 12, leader: rules.m_leader || 16, special: rules.m_superSpecialAwesomeMini || 20 };
}

/** The special leaders' slugs, as far as the grids seen so far (`history`) name them. */
export function specialSlugs(history, store) {
  const items = (history || []).flatMap((g) => g.items);
  return new Set((store?.rules?.specialMinis || []).map((id) => items.find((x) => x.mini === id)?.slug).filter(Boolean));
}

/**
 * The minis on cooldown, by slug: { place, limit, lastSeen, leader }. `history` is the grids seen, oldest first;
 * `isLeader(slug)` says whether a mini is a leader. Minis in one grid count as offered together; a mini's place is
 * the number of other minis of its kind offered in newer grids, and it is on cooldown while that is under its limit.
 */
export function gridCooldowns(history, store, isLeader) {
  const limits = cooldownLimits(store);
  const special = specialSlugs(history, store);
  const out = new Map();
  const seen = new Set();
  const counters = { mini: 0, leader: 0 };
  // (a mini the game data doesn't have yet, offered after a patch, has no slug but counts for the others all the same,
  // by its ID; it has no cooldown of its own to show until it is named)
  const key = (x) => x.slug || (x.mini ? `id:${x.mini}` : null);
  for (const g of [...(history || [])].reverse()) {
    const fresh = g.items.filter((x) => key(x) && !seen.has(key(x)));
    for (const x of fresh) {
      seen.add(key(x));
      if (!x.slug) continue;
      const leader = isLeader(x.slug);
      const kind = leader ? 'leader' : 'mini';
      const limit = special.has(x.slug) ? limits.special : leader ? limits.leader : limits.mini;
      const place = counters[kind];
      if (place < limit) out.set(x.slug, { place, limit, lastSeen: g.seen, leader });
    }
    for (const x of fresh) counters[x.slug && isLeader(x.slug) ? 'leader' : 'mini']++;
  }
  return out;
}

// Progress: the account's history (state.progress: { first, days }, each point { t, day?, stars, lv, cur })

export const MIN_SPAN = 12 * HOUR; // the least history a rate is told from

/** The history's points, oldest first, each time once. */
export function progressPoints(progress) {
  if (!progress) return [];
  const pts = [progress.first, ...progress.days].filter(Boolean).sort((a, b) => a.t - b.t);
  return pts.filter((x, i) => i === 0 || x.t !== pts[i - 1].t);
}

/** Whether the history is long enough for a rate. */
export const enoughHistory = (pts) => pts.length >= 2 && pts[pts.length - 1].t - pts[0].t >= MIN_SPAN;

/** What a point holds of a currency's lifetime total, or null. */
export const lifetimeOf = (pt, id) => pt.cur?.[id]?.[1] ?? null;

/**
 * The rate per day of what `get(point)` gives, over the last `days` days, or null with too little history. It is
 * told from the newest point at or before the start of those days, so a gap in tracking (the PC off for a week) gives
 * the rate over the gap: what the points hold are lifetime totals.
 */
export function rateOf(pts, get, days = 7) {
  if (pts.length < 2) return null;
  const last = pts[pts.length - 1];
  const first = pts.findLast((x) => x.t <= last.t - days * DAY) || pts[0];
  const span = last.t - first.t;
  const a = get(first), b = get(last);
  if (span < MIN_SPAN || a == null || b == null) return null;
  return ((b - a) / span) * DAY;
}

/** The days from one day key ("2026-11-19") to another: 1 for the next day. */
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00Z`) - Date.parse(`${a}T00:00Z`)) / DAY);
/** The day key `n` days after `day`. */
const dayAfter = (day, n) => new Date(Date.parse(`${day}T00:00Z`) + n * DAY).toISOString().slice(0, 10);

/**
 * The change of what `get(day)` gives from each day to the next, a slot for each of the last 30 days: [{ day, value }].
 * Days the tracker did not run on (the PC off) each get a slot of their own, with `gap`: { days, value } for the
 * whole stretch, what came in over it (the totals are lifetime totals, so nothing is lost, but no one day of it can
 * be told). A chart leaves those days empty, and a day's best or average leaves them out.
 */
export function dailyDeltas(progress, get) {
  const days = progress?.days || [];
  const out = [];
  for (let i = 1; i < days.length; i++) {
    const a = get(days[i - 1]), b = get(days[i]);
    if (a == null || b == null) continue;
    const n = daysBetween(days[i - 1].day, days[i].day);
    if (!(n > 1)) {
      out.push({ day: days[i].day, value: b - a });
      continue;
    }
    const gap = { days: n, value: b - a };
    for (let k = 1; k <= n; k++) out.push({ day: dayAfter(days[i - 1].day, k), value: 0, gap });
  }
  return out.slice(-30);
}

/**
 * When every owned mini could be Legendary: a row for Arc Energy, for stars and for each core, [{ key, left, rate,
 * days }] (`key`: 'arcEnergy', 'stars' or a core's role). `left` is what is still needed less what the account has,
 * `rate` what it earns a day (null with too little history), and `days` how long that takes: 0 when nothing is
 * left, Infinity when nothing is earned, null when what a day brings is not known yet. Handed in: `remaining(u)`
 * gives what a mini still needs ({ arcEnergy, stars, cores }), `balance(role)` what the account has, `currencyIds`
 * the roles' currency ids.
 */
export function legendaryProjection({ units, progress, currencyIds, remaining, balance }) {
  const pts = progressPoints(progress);
  const need = { arcEnergy: 0, stars: 0, cores: {} };
  for (const u of units) {
    if (u.synthetic) continue;
    const r = remaining(u);
    need.arcEnergy += r.arcEnergy; need.stars += r.stars;
    for (const [k, v] of Object.entries(r.cores)) need.cores[k] = (need.cores[k] || 0) + v;
  }
  const earned = (role) => rateOf(pts, (p) => lifetimeOf(p, currencyIds[role]));
  const row = (key, remainingNow, rate) => {
    const left = Math.max(0, remainingNow);
    return { key, left, rate, days: left === 0 ? 0 : rate == null ? null : rate > 0 ? left / rate : Infinity };
  };
  return [
    row('arcEnergy', need.arcEnergy - balance('arcEnergy'), earned('arcEnergy')),
    row('stars', need.stars, rateOf(pts, (p) => p.stars)),
    ...Object.entries(need.cores).map(([role, n]) => row(role, n - balance(role), earned(role))),
  ];
}

/** The row that takes longest, of those with something left, or undefined when all is done. */
// (not known yet before nothing earned, before the longest time)
const slowness = (days) => (days == null ? [2, 0] : days === Infinity ? [1, 0] : [0, days]);
export const slowestRow = (rows) => rows.filter((r) => r.left > 0).map((r) => [slowness(r.days), r])
  .sort(([a], [b]) => b[0] - a[0] || b[1] - a[1])[0]?.[1];

// The Collection's planner: the minis closest to their next step

/** The minis closest to their next XP level, the closest first: [{ u, pct, togo }] (pct from 0 to 1). */
export function closestToLevel(units, maxXpLevel, size) {
  return units
    .filter((u) => u.xpLevel < maxXpLevel && u.xpNeeded > 0)
    .map((u) => ({ u, pct: u.xp / u.xpNeeded, togo: u.xpNeeded - u.xp }))
    .sort((a, b) => b.pct - a.pct || a.togo - b.togo)
    .slice(0, size);
}

/**
 * The minis closest to their next rarity by stars, the closest first and of those the cheapest: [{ u, up, pct, togo
 * }]. `nextUpgrade(u)` gives a mini's next upgrade (game-rules.js, upgradeStep), or null when it has none.
 */
export function closestToRarity(units, nextUpgrade, size) {
  return units
    .map((u) => ({ u, up: nextUpgrade(u) }))
    .filter(({ up }) => up)
    .map(({ u, up }) => ({ u, up, pct: Math.min(1, u.stars / up.stars), togo: Math.max(0, up.stars - u.stars) }))
    .sort((a, b) => b.pct - a.pct || a.togo - b.togo || a.up.arcEnergy - b.up.arcEnergy)
    .slice(0, size);
}
