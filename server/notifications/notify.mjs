// Determines which notifications are due, from the scanned save and the event schedules. Each has a unique key so
// it is sent once; the server tracks sent keys, applies quiet hours and delivers them (runner.mjs). What is true of an
// account's game (its tickets, a mini ready to upgrade, the free gift) is asked of the rules the page asks too
// (web/scripts/lib/game-rules.js), so a notification says what the page shows.
import { isId } from '../rules.mjs';
import { isRecord } from '../store.mjs';
import { occurrences, rotationAt, rotationName } from '../../web/scripts/lib/schedule.js';
import { goalOver, goalState } from '../../web/scripts/lib/reward-goal.js';
import { APP_NAME, DAY, HOUR } from '../../web/scripts/lib/constants.js';
import { ticketsFor, upgradeStep, balanceByRole, newMiniName, isFreeGift,
  lastDailyReset } from '../../web/scripts/lib/game-rules.js';
import { fmt, plural, when, spanWords } from '../../web/scripts/lib/format.js';
import { seasonAt, setAt, rankOf } from '../../web/scripts/lib/pvp-season.js';

export const GRACE = 3 * HOUR; // older occurrences (tracker not running) are not announced
export const WARN_HOURS = { min: 1, max: 72 }; // how many hours before an end a warning may be set for

/**
 * Notification types: id, label, default state, `tab` (the page's tab a click on its toast opens, if any), whether
 * sent while the game is running, and `several`, the title of one notification that stands for several of the type
 * ("12 minis are ready to upgrade").
 */
export const NOTIFY_TYPES = [
  { id: 'freeGift', label: 'Free gift ready', on: true, tab: 'grid', whenPlaying: false, several: 'free gifts are ready' },
  { id: 'dailyReset', label: 'Daily shop offers reset', on: false, tab: 'grid',
    whenPlaying: false, several: 'daily shop offers have reset' },
  { id: 'gridRefresh', label: 'New G.R.I.D.', on: true, tab: 'grid', whenPlaying: false, several: 'new G.R.I.D.s are in' },
  { id: 'eventStart', label: 'An event starts', on: true, tab: 'calendar', whenPlaying: true, several: 'events have started' },
  { id: 'eventEnding', label: 'An event ends soon', on: true, tab: 'calendar',
    whenPlaying: true, hoursBefore: 3, several: 'events end soon' },
  { id: 'rotation', label: 'Dungeon faction, dungeon or raid/siege changes', on: false, tab: 'calendar', whenPlaying: false,
    several: 'dungeon, raid or siege rotations have changed' },
  { id: 'upgradeReady', label: 'A mini is ready to upgrade', on: true, tab: 'collection',
    whenPlaying: false, several: 'minis are ready to upgrade' },
  { id: 'planAffordable', label: 'Enough tickets for a reward goal', on: true, tab: 'calendar', whenPlaying: true,
    several: 'reward goals have enough tickets' },
  { id: 'pvpSeasonEnd', label: 'The PvP season ends soon', on: true, tab: 'pvp', whenPlaying: true, hoursBefore: 48,
    several: 'PvP seasons end soon' },
  { id: 'pvpModifiers', label: 'PvP modifiers change', on: false, tab: 'pvp',
    whenPlaying: false, several: 'PvP modifier sets have changed' },
  { id: 'appUpdate', label: 'A new tracker version is available', on: true, whenPlaying: true, several: 'tracker updates are available' },
];

/** The tab a toast of this type opens when it is clicked: one of the page's (TABS), or '' for none. */
export const tabOf = (type) => NOTIFY_TYPES.find((t) => t.id === type)?.tab || '';

const NAMED = 3; // a combined notification names this many, then says how many more

/** One notification for several of a type: their count in the title, and what they are about in the body. */
export function combined(type, items) {
  const several = NOTIFY_TYPES.find((t) => t.id === type)?.several || 'notifications';
  const names = items.slice(0, NAMED).map((n) => n.about || n.title).join(', ');
  const more = items.length - NAMED;
  return { type, title: `${items.length} ${several}`, body: more > 0 ? `${names} and ${more} more.` : `${names}.` };
}

export function defaultSettings() {
  return {
    enabled: true,
    account: null, // null for all accounts
    types: Object.fromEntries(NOTIFY_TYPES.map((t) => [t.id,
      { on: t.on, whenPlaying: t.whenPlaying, ...(t.hoursBefore ? { hoursBefore: t.hoursBefore } : {}) }])),
    quiet: { on: false, from: '23:00', to: '08:00' },
  };
}

/** Validated settings merged over the defaults. */
export function cleanSettings(s) {
  const d = defaultSettings();
  const time = (v, fb) => (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : fb);
  const out = {
    enabled: typeof s?.enabled === 'boolean' ? s.enabled : d.enabled,
    account: isId(s?.account) ? s.account : null,
    types: {},
    quiet: { on: !!s?.quiet?.on, from: time(s?.quiet?.from, d.quiet.from), to: time(s?.quiet?.to, d.quiet.to) },
  };
  for (const t of NOTIFY_TYPES) {
    const v = s?.types?.[t.id] || {};
    out.types[t.id] = { on: typeof v.on === 'boolean' ? v.on : d.types[t.id].on,
      whenPlaying: typeof v.whenPlaying === 'boolean' ? v.whenPlaying : d.types[t.id].whenPlaying };
    if (t.hoursBefore) out.types[t.id].hoursBefore = Math.min(WARN_HOURS.max,
      Math.max(WARN_HOURS.min, typeof v.hoursBefore === 'number' && Number.isFinite(v.hoursBefore)
        ? Math.round(v.hoursBefore) : t.hoursBefore));
  }
  // (what a newer tracker keeps here, a setting or a type this one doesn't know, stays as it is)
  return { ...othersOf(s, Object.keys(out)), ...out,
    types: { ...othersOf(s?.types, NOTIFY_TYPES.map((t) => t.id)), ...out.types } };
}

/** The parts of `s` not named in `known`, as they are: what a newer tracker keeps in a file this one cleans. */
export const othersOf = (s, known) => (isRecord(s) ? Object.fromEntries(Object.entries(s)
  .filter(([k]) => !known.includes(k) && k !== '__proto__')) : {});

/** Whether `now` falls within quiet hours (which may span midnight). */
export function inQuietHours(quiet, now = new Date()) {
  if (!quiet?.on) return false;
  const mins = (s) => {
    const [h, m] = s.split(':').map(Number);
    return h * 60 + m;
  };
  const n = now.getHours() * 60 + now.getMinutes(), a = mins(quiet.from), b = mins(quiet.to);
  return a <= b ? n >= a && n < b : n >= a || n < b;
}

/** An account's tickets for an event, by the rule the page has: only what the event that uses the slot now has. */
const tickets = (c, a, ev) => ticketsFor(ev, a.currencies,
  { events: c.events, activeEvents: a.activeEvents, now: c.now }) ?? 0;
const isNew = (c, t) => c.now >= t && c.now - t < GRACE;

// Each check below takes the context and an add(type, key, title, body, about, when) function; `about` names what the
// notification is about (a mini, an event, an account) when several are combined into one. `when` says how long it is
// true, for one that waits (quiet hours, or the game running) before it goes: { until } is when it stops being true,
// and { ends } is the end a title counts down to, its "{left}" filled in when it is sent (see fresh).
const nextReset = (now) => lastDailyReset(now) + DAY;

function appUpdate(c, add) {
  if (c.newVersion) {
    add('appUpdate', `app-version-${c.newVersion}`, 'Tracker update available',
      `${APP_NAME} ${c.newVersion} is available. Open the tracker to get it.`, c.newVersion);
  }
}

function freeGift(c, add) {
  for (const a of c.accounts) {
    for (const o of a.shop?.offers || []) {
      if (!o.expires || !isFreeGift(c.store?.offers?.[o.offer]?.name)) continue;
      if (isNew(c, Date.parse(o.expires))) add('freeGift', `freeGift:${a.id}:${o.expires}`,
        `Free gift ready${c.who(a)}`, 'A new free gift is waiting in the shop.', a.label, { until: nextReset(c.now) });
    }
  }
}

function gridRefresh(c, add) {
  for (const a of c.accounts) {
    const refresh = a.shop?.grid?.refresh;
    if (refresh && isNew(c, Date.parse(refresh))) add('gridRefresh', `grid:${a.id}:${refresh}`,
      `New G.R.I.D.${c.who(a)}`, 'The G.R.I.D. has new minis.', a.label, { until: Date.parse(refresh) + DAY });
  }
}

/** The shop's daily offers have reset. */
function dailyReset(c, add) {
  const t = lastDailyReset(c.now);
  if (c.now - t < GRACE) add('dailyReset', `daily:${new Date(t).toISOString().slice(0, 10)}`, 'Daily shop offers reset',
    'New daily offers are in the shop.', undefined, { until: t + DAY });
}

/** Events starting, and ending within the chosen number of hours. Runs of one event announce it once. */
function events(c, add) {
  const { now, events: table } = c;
  const runs = (table?.events || []).flatMap((ev) => occurrences(ev, now - 2 * DAY, now + 4 * DAY).map((o) => ({ ev, ...o })));
  const lead = (c.settings.types.eventEnding?.hoursBefore || 3) * HOUR;
  const told = new Set();
  for (const r of runs.sort((x, y) => x.start - y.start)) {
    const name = r.ev.name || r.ev.id;
    if (c.on('eventStart') && isNew(c, r.start) && !told.has(`start:${name}`)) {
      told.add(`start:${name}`);
      add('eventStart', `evStart:${r.ev.id}:${r.start}`, `${name} has started`, `It runs until ${when(r.end)}.`,
        name, { until: r.end });
    }
    // (a warning as long as the event is the same moment as its start, which has its own notification)
    if (c.on('eventEnding') && now < r.end && r.end - now <= lead && lead < r.end - r.start && !told.has(`end:${name}`)) {
      told.add(`end:${name}`);
      const left = Math.max(0, ...c.accounts.map((a) => tickets(c, a, r.ev)));
      add('eventEnding', `evEnd:${r.ev.id}:${r.end}`, `${name} ends in {left}`,
        left > 0 ? `You still have ${plural(left, 'ticket')} to spend.` : `It ends on ${when(r.end)}.`, name,
        { until: r.end, ends: r.end });
    }
  }
}

/** The dungeon faction, dungeon and raid or siege of the week. */
function rotation(c, add) {
  for (const rot of c.events?.rotations || []) {
    const cur = rotationAt(rot, c.now);
    if (c.now - cur.start < GRACE) add('rotation', `rot:${rot.id}:${cur.start}`,
      `${rot.label}: ${rotationName(cur.item)}`, `Until ${when(cur.end)}.`, undefined, { until: cur.end });
  }
}

/** The PvP season ends soon: Victory Road resets, and season-end rewards go by rank. */
function pvpSeasonEnd(c, add) {
  const season = c.pvp?.seasons && seasonAt(c.pvp, c.now);
  if (!season) return;
  const end = Date.parse(season.end);
  if (end - c.now > (c.settings.types.pvpSeasonEnd?.hoursBefore || 48) * HOUR) return;
  const ranks = c.accounts.filter((a) => a.pvp?.season === season.saveId).map((a) => `${rankOf(c.pvp, a.pvp.honor).name}${c.who(a)}`);
  add('pvpSeasonEnd', `pvpEnd:${season.id}`, `${season.name} ends in {left}`,
    `Claim your Victory Road rewards before it resets.${ranks.length
      ? ` Your rank for the season-end rewards: ${ranks.join(', ')}.` : ''}`, undefined, { until: end, ends: end });
}

function pvpModifiers(c, add) {
  const set = c.pvp?.seasons && setAt(c.pvp, c.now);
  if (!set || c.now - set.start >= GRACE) return;
  add('pvpModifiers', `pvpMods:${set.start}`, 'New PvP modifiers',
    `${set.mods.map((id) => c.pvp.modifiers?.[id]?.name || id).join(', ')}, until ${when(set.end)}.`, undefined,
    { until: set.end });
}

/** Minis whose next rarity is affordable: enough stars, Arc Energy and, where needed, a core. */
function upgradeReady(c, add) {
  const { rules } = c;
  if (!rules) return;
  for (const a of c.accounts) {
    for (const u of a.units || []) {
      if (u.synthetic || !upgradeStep(u, rules, balanceByRole(a.currencies, rules))?.ready) continue;
      // (a mini the game data doesn't have yet is named as the page names it)
      const name = u.name || newMiniName(u.id);
      add('upgradeReady', `up:${a.id}:${u.id}:${u.rarity}`, `Ready to upgrade${c.who(a)}`,
        `${name} can be upgraded to ${rules.rarities?.[u.rarity + 1]?.name || 'the next rarity'}.`, `${name}${c.who(a)}`);
    }
  }
}

/** Reward goals: enough tickets for the chosen rewards while the event runs. */
function planAffordable(c, add) {
  for (const a of c.accounts) {
    for (const [evId, plan] of Object.entries(c.plans?.[a.id] || {})) {
      const ev = (c.events?.events || []).find((e) => e.id === evId);
      if (!ev?.currency || !plan.cost || !occurrences(ev, c.now, c.now + 1).length || goalOver(plan, ev, c.now)) continue;
      // (at the price the game data gives now, not the one saved; a reward the game no longer has: nothing to wait for)
      const { gone, cost } = goalState(plan, ev);
      if (gone || !cost) continue;
      const have = tickets(c, a, ev);
      if (have >= cost) add('planAffordable', `plan:${a.id}:${evId}:${cost}`, `Enough tickets${c.who(a)}`,
        `You have ${plural(have, 'ticket')}, enough for ${plan.label} in ${ev.name || evId} (costs ${fmt(cost)}).`,
        `${plan.label}${c.who(a)}`, { until: occurrences(ev, c.now, c.now + 1)[0].end });
    }
  }
}

const CHECKS = { appUpdate, freeGift, gridRefresh, dailyReset, events, rotation, pvpSeasonEnd,
  pvpModifiers, upgradeReady, planAffordable };

/**
 * A notification as it is to be sent at `now`: null once it is no longer true (past its `until`), else with the time
 * left to its `ends` written into its title. One that is always true is as it is.
 */
export function fresh(n, now) {
  if (n.until != null && now >= n.until) return null;
  return n.ends != null ? { ...n, title: n.template.replace('{left}', spanWords(Math.max(0, n.ends - now))) } : n;
}

/**
 * Notifications due now: [{ type, key, title, body, about?, until?, ends? }], their titles as at `now` (fresh). The
 * keys make each one go out once.
 * ctx = { now, accounts: [{ id, label, shop, currencies, units, pvp, activeEvents }], events, store, rules, pvp, plans,
 *   settings, multi, newVersion }.
 */
export function dueNotifications(ctx) {
  const { settings } = ctx;
  const on = (id) => settings.enabled && !!settings.types[id]?.on;
  const c = { ...ctx, on, who: (a) => (ctx.multi ? ` (${a.label})` : '') };
  const out = [];
  const add = (type, key, title, body, about, { until, ends } = {}) => {
    const n = fresh({ type, key, title, body, ...(about ? { about } : {}), ...(until != null ? { until } : {}),
      ...(ends != null ? { ends, template: title } : {}) }, ctx.now);
    if (n) out.push(n);
  };
  for (const [id, check] of Object.entries(CHECKS)) {
    // The event check covers two types, each tested inside.
    if (id === 'events' ? on('eventStart') || on('eventEnding') : on(id)) check(c, add);
  }
  return out;
}
