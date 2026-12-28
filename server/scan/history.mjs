// History the tracker keeps from scans: daily progress samples, G.R.I.D.s seen and PvP readings. Pure functions over
// the user-data objects; each returns whether it changed.
import { localDay } from '../../web/scripts/lib/format.js';
import { HOUR } from '../../web/scripts/lib/constants.js';
import { pvpReading } from '../game/pvp.mjs';
import { newId } from '../../web/scripts/lib/ids.js';
import { starsBefore, rarityNumbers } from '../../web/scripts/lib/game-rules.js';

import { HISTORY_LIMITS } from '../rules.mjs';

const PROGRESS_DAYS = HISTORY_LIMITS.progressDays;
const FURTHEST_ZONES = 26 * HOUR; // the time between the two time zones that are furthest apart
const GRID_HISTORY_MAX = HISTORY_LIMITS.grids;
// PvP readings per account and season (more than a season of play has)
export const MAX_PVP_LOG = HISTORY_LIMITS.pvpPerSeason;

/**
 * Progress keeps the first sample and the latest sample of each local day,
 * { [account]: { first, days: [{ day, t, cur: { id: [balance, lifetime] }, lv, xp, stars, rar, n }] } }.
 * Income is derived from lifetime totals, so gaps in tracking don't affect it.
 */
export function recordProgress(progress, account, snap, now, rules) {
  const u = snap.units;
  const point = {
    day: localDay(now),
    t: now,
    cur: Object.fromEntries(snap.currencies.map((c) => [c.id, [c.balance, c.lifetime]])),
    lv: u.reduce((s, x) => s + x.level, 0),
    xp: u.reduce((s, x) => s + x.xpLevel, 0),
    stars: u.reduce((s, x) => s + starsBefore(rules, x.rarity) + x.stars, 0), // all stars invested (lib/game-rules.js)
    rar: rarityNumbers(rules).map((r) => u.filter((x) => x.rarity === r).length),
    n: u.length,
  };
  const p = (progress[account] ??= { first: point, days: [] });
  const last = p.days[p.days.length - 1];
  // (a PC set to a zone further west may begin a day again: what is new counts for the last day until it is past, so
  // the days stay in order. One further ahead than any zone is a clock that was wrong once, and holds nothing up.)
  if (last && last.day > point.day && last.day <= localDay(now + FURTHEST_ZONES)) point.day = last.day;
  if (last && last.day === point.day) {
    if (JSON.stringify({ ...last, t: 0 }) === JSON.stringify({ ...point, t: 0 })) return false;
    p.days[p.days.length - 1] = point;
  } else p.days.push(point);
  if (p.days.length > PROGRESS_DAYS) p.days.splice(0, p.days.length - PROGRESS_DAYS);
  return true;
}

/** Records a grid when it is new: a different refresh time or a new item (a reset). */
export function logGrid(gridHistory, account, grid, now) {
  const items = grid.rows.flat().filter((s) => !s.bought).map((s) =>
    (s.mini ? { mini: s.mini, rarity: s.rarity } : { xpBoost: s.xpBoost }));
  const list = (gridHistory[account] ??= []);
  const last = list[list.length - 1];
  const idOf = (x) => x.mini || x.xpBoost;
  const known = new Set((last?.items || []).map(idOf));
  const isNew = !last || last.refresh !== grid.refresh || items.some((x) => !known.has(idOf(x)));
  if (!isNew || !items.length) return false;
  list.push({ id: newId(), seen: now, refresh: grid.refresh, items });
  if (list.length > GRID_HISTORY_MAX) list.splice(0, list.length - GRID_HISTORY_MAX);
  return true;
}

/** `list` without the `n` oldest entries of season `season`. */
function dropOldest(list, season, n) {
  let left = n;
  return list.filter((e) => !(e.season === season && left-- > 0));
}

/** Logs a PvP reading when honor or Victory Points change (pvpReading). acc.pvp holds the last reading. */
export function recordPvp(pvpHistory, account, acc, cur, now, vpRules) {
  const entry = pvpReading(acc.pvp, cur, now, vpRules);
  if (!entry) return false;
  const list = [...(pvpHistory[account] || []), { id: newId(), ...entry }];
  // (at most MAX_PVP_LOG of a season: its oldest go, and no season is cut short by the next)
  const over = list.filter((e) => e.season === entry.season).length - MAX_PVP_LOG;
  pvpHistory[account] = over > 0 ? dropOldest(list, entry.season, over) : list;
  acc.pvp = cur;
  return true;
}
