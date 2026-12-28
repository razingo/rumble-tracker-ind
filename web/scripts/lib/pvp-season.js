// PvP seasons, ranks, modifier rotations, records and win rates, from gamedata/pvp.json and the server's PvP log.
// The page's PvP tab and the server's notifications both use them.
import { DAY } from './constants.js';
import { NOT_IN_DATA } from './format.js';

/**
 * Victory Points for a loss and for wins (one value per win-streak band), from pvp.json's victoryPoints; the game's
 * usual numbers where the game data names none.
 */
export function vpValues(rules) {
  const base = rules?.base ?? 80;
  const loss = Math.round(base * (rules?.loss ?? 1));
  const wins = [...new Set((rules?.streak?.length ? rules.streak
    : [{ x: 1 }]).map((b) => Math.round(base * (rules?.win ?? 2) * (b.x ?? 1))))];
  return { loss, wins };
}

/** The season running at time t, or null. */
export const seasonAt = (pvp, t) => pvp.seasons.find((s) => Date.parse(s.start) <= t && t < Date.parse(s.end)) || null;

/** The rank for an honor value. */
export const rankOf = (pvp, honor) => pvp.ranks.reduce((r, x) => (honor >= x.from ? x : r), pvp.ranks[0]);
/**
 * A rank by honor, for showing: { name, beyond }. Honor past the last rank's range is of a rank the game data does not
 * have (the game added one): it is called by its number, and said to be perhaps newer than the data.
 */
export function rankView(pvp, honor) {
  const top = pvp.ranks.at(-1);
  if (top && Number.isFinite(top.to) && honor >= top.to) {
    return { name: `Rank ${pvp.ranks.length + 1} (maybe newer than the data)`, beyond: true };
  }
  return { name: rankOf(pvp, honor).name, beyond: false };
}
export const nextRank = (pvp, rank) => pvp.ranks[pvp.ranks.indexOf(rank) + 1] || null;

/** The modifier set in play at time t: { mods: [id], start, end }, or null (each season runs its own rotation). */
export function setAt(pvp, t) {
  const rot = seasonAt(pvp, t)?.rotation;
  if (!rot?.sets.length) return null;
  const p = rot.periodDays * DAY, t0 = Date.parse(rot.start);
  const k = Math.floor((t - t0) / p);
  const n = rot.sets.length;
  // (the last set of a season ends with it, not where the rotation would go on)
  return { mods: rot.sets[((k % n) + n) % n], start: t0 + k * p, end: Math.min(t0 + (k + 1) * p, Date.parse(seasonAt(pvp, t).end)) };
}

const isMatch = (e) => !!(e.wins || e.losses);

/** Wins and losses in log entries from time `from`: { wins, losses, estimated, honorOnly }. */
export function record(log, from = 0) {
  let wins = 0, losses = 0, estimated = false, honorOnly = false;
  for (const e of log) {
    if (Date.parse(e.t) < from || !isMatch(e)) continue;
    wins += e.wins || 0;
    losses += e.losses || 0;
    if (e.estimated) estimated = true;
    if (e.honorOnly) honorOnly = true;
  }
  return { wins, losses, estimated, honorOnly };
}

/** The current streak from the newest entries: { kind: 'win'|'loss', n }, or null. Mixed entries end it. */
export function streak(log) {
  let kind = null, n = 0;
  for (const e of [...log].reverse()) {
    if (!isMatch(e)) continue;
    const k = e.wins && !e.losses ? 'win' : e.losses && !e.wins ? 'loss' : null;
    if (!k || (kind && k !== kind)) {
      if (!kind && !k) return null;
      break;
    }
    kind = k;
    n += e.wins || e.losses;
  }
  return kind ? { kind, n } : null;
}

/** Log entries with matches, each with the modifiers in play then: [{ t, wins, losses, mods }]. */
export function matchesWithMods(pvp, log) {
  return log.filter(isMatch).map((e) => {
    const t = Date.parse(e.t);
    return { t, wins: e.wins || 0, losses: e.losses || 0, mods: setAt(pvp, t)?.mods || [] };
  });
}

/** Wins and losses while each modifier was in play: { [id]: { wins, losses } }. */
export function modifierStats(matches) {
  const out = {};
  for (const m of matches) for (const id of m.mods) {
    const s = (out[id] ??= { wins: 0, losses: 0 });
    s.wins += m.wins;
    s.losses += m.losses;
  }
  return out;
}

/** Matches played while every selected modifier was in play (all of them when none is selected). */
export const withModifiers = (matches, selected) => matches.filter((m) => selected.every((id) => m.mods.includes(id)));

/** The win rate after each match: [{ t, wins, losses, rate }] (rate 0..1). */
export function winRateSeries(matches) {
  let wins = 0, losses = 0;
  return matches.map((m) => {
    wins += m.wins;
    losses += m.losses;
    return { t: m.t, wins, losses, rate: wins / (wins + losses) };
  });
}

// What the PvP tab shows of an account's season

/**
 * Where an account stands in the season that runs: { season, mySeason, stale }. `mine` is the save's PvP numbers
 * ({ season: the save's id of it, honor, vp }), or null. The save keeps the last season's honor and Victory Points
 * until the account plays a match in the new one: they are `stale` then, and count as none.
 */
export function standing(pvp, mine, now) {
  const season = seasonAt(pvp, now);
  const mySeason = (mine && pvp.seasons.find((x) => x.saveId === mine.season)) || null;
  // (a season the game data doesn't name, while one it names runs, is an older one than the data has)
  return { season, mySeason, stale: !!(mine && season && mySeason?.id !== season.id) };
}

/**
 * What the tab shows of the season the save names: { season, mySeason, stale, current, label }. `current`: the save's
 * numbers are of the season that runs, which the game data knows. Otherwise (the save still names last season, or the
 * game data doesn't have the new one yet) the record and the matches shown are still those of the season the save
 * names, and `label` names it, so a change to mark always has its buttons. `mine` as for standing.
 */
export function pvpView(pvp, mine, now) {
  const { season, mySeason, stale } = standing(pvp, mine, now);
  const current = !!(season && mySeason && mySeason.id === season.id);
  // (a season the game data doesn't name is an older one while one it names runs, otherwise the one played now)
  const unnamed = stale ? EARLIER : `This season (it ${NOT_IN_DATA})`;
  const label = !mine || current ? null : mySeason ? mySeason.name : unnamed;
  return { season, mySeason, stale, current, label };
}

const EARLIER = 'An earlier season';
/** A season's name by the save's id of it: the game data's, or "An earlier season" where it names none. */
export const seasonName = (pvp, saveId) => pvp.seasons.find((s) => s.saveId === saveId)?.name || EARLIER;

/**
 * The time a season's charts span: { start, end }. `season` is the game data's (null when it names none), `log` the
 * season's readings and `now` the time: a season that still runs ends now.
 */
export function seasonSpan(season, log, now) {
  const ts = log.map((e) => Date.parse(e.t));
  const first = Math.min(season ? Date.parse(season.start) : Infinity, ...ts);
  const start = Number.isFinite(first) ? first : now;
  const end = season ? Math.min(now, Date.parse(season.end)) : -Infinity;
  return { start, end: Math.max(end, ...ts, start) };
}

/**
 * Each season in an account's PvP log, the newest first: [{ season (the save's id of it), from, to, wins, losses,
 * estimated, unexplained, honor, vp }]. `from` and `to` are the first and last readings' times, `honor` and `vp` the
 * last reading's, and `unexplained` the changes still to mark.
 */
export function seasonSummaries(log) {
  const by = new Map();
  for (const e of log || []) {
    if (!e.season) continue;
    if (!by.has(e.season)) by.set(e.season, []);
    by.get(e.season).push(e);
  }
  return [...by].map(([season, list]) => ({
    season, from: list[0].t, to: list.at(-1).t, ...record(list),
    unexplained: list.filter((e) => e.unexplained && !e.manual).length, honor: list.at(-1).honor, vp: list.at(-1).vp,
  })).sort((a, b) => Date.parse(b.to) - Date.parse(a.to));
}

/**
 * How far along a season's Victory Road an account is: { vp, next, pct, reached }. `vp` are its Victory Points this
 * season (none when its numbers are stale), `next` the next reward's step (null when every reward is reached),
 * `pct` how far it is from the step before to that one, and `reached` how many rewards it has.
 */
export function roadProgress(season, mine, stale) {
  const vp = mine && !stale ? mine.vp : 0;
  const road = season.victoryRoad;
  const next = road.find((m) => m.vp > vp) || null;
  const prevVp = [...road].reverse().find((m) => m.vp <= vp)?.vp ?? 0;
  return { vp, next, pct: next ? Math.min(100, ((vp - prevVp) / (next.vp - prevVp)) * 100) : 100,
    reached: road.filter((m) => m.vp <= vp).length };
}

/**
 * The season-end rewards an account is in line for: { rank, row, lowest, target, targetRow, more }. `rank` is its
 * rank (the first one when its numbers are stale or there are none) and `row` that rank's rewards, or null where the
 * rank has none; `lowest` is the lowest rank that has any; `target` the next rank above its own that has some, with
 * `targetRow` its rewards and `more` the honor still missing (null when its own honor is not known).
 */
export function endRewards(pvp, season, mine, stale) {
  const known = !!mine && !stale;
  const rank = known ? rankOf(pvp, mine.honor) : pvp.ranks[0];
  const rowFor = (r) => season.endRewards.find((e) => e.rank === r.id && !e.top) || null;
  const target = pvp.ranks.slice(pvp.ranks.indexOf(rank) + 1).find((r) => rowFor(r)) || null;
  return { rank, row: rowFor(rank), lowest: pvp.ranks.find((r) => rowFor(r)) || null, target,
    targetRow: target ? rowFor(target) : null, more: known && target ? target.from - mine.honor : null };
}
