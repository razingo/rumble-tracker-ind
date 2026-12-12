// What is true of an account's game, worked out from its save, the game data and the time. The page asks these to
// draw itself and the server asks them to decide on a notification, so the two give the same answer. Nothing here
// reads the page or the clock: what it needs is handed in.
import { DAY } from './constants.js';
import { occurrences } from './schedule.js';

// Event tickets. The three ticket slots (A, B, C in events.json) are shared by many events and reset between them, so
// a slot's balance belongs to the event that uses the slot now, and to no other.

/**
 * The event that uses a ticket slot now, or null while none does. The schedule decides first, the latest start
 * winning, because the save's list of running events is only as recent as the last game session and can still name
 * an event that has ended. The save's list (`activeEvents`) covers events the game runs outside their schedule
 * (every event in the game data has one).
 */
export function slotEvent(slot, { events, activeEvents = [], now }) {
  const users = (events?.events || []).filter((ev) => ev.currency === slot);
  const scheduled = users
    .map((ev) => ({ ev, start: occurrences(ev, now, now + 1)[0]?.start }))
    .filter((x) => x.start !== undefined)
    .sort((a, b) => b.start - a.start);
  return scheduled[0]?.ev || users.find((ev) => activeEvents.includes(ev.saveId)) || null;
}

/** An event's name as the tracker shows it. Runs of one event may be listed apart, under one name. */
export const eventName = (ev) => ev.name || ev.id;

/**
 * What a currency is: { name, slot, event }. Its name comes from the game data: events.json's currencyNames, or
 * rules.json's where the game files name none. Only ticket currencies have a slot and an event; they are named after
 * the event using them now, and the event is null while no event does.
 */
export function currencyInfo(id, { events, rules, activeEvents = [], now = Date.now() }) {
  const slot = Object.entries(events?.currencies || {}).find(([, v]) => v === id)?.[0];
  if (!slot) {
    const role = Object.entries(rules?.currencyIds || {}).find(([, v]) => v === id)?.[0];
    return { name: events?.currencyNames?.[id] || rules?.currencyDefaultNames?.[role] || null };
  }
  const live = slotEvent(slot, { events, activeEvents, now });
  const event = live ? eventName(live) : null;
  return { name: event ? `${event} tickets` : 'Event tickets', slot, event };
}

/**
 * The tickets an account has for an event: the balance of the event's slot (`currencies` as the save has them,
 * [{ id, balance }]), or null when the slot is not this event's now (another event uses it, or none: what is in it
 * is left from an earlier event and resets) or the event has no tickets.
 */
export function ticketsFor(ev, currencies, { events, activeEvents = [], now }) {
  const id = ev?.currency && events?.currencies?.[ev.currency];
  if (!id) return null;
  const live = slotEvent(ev.currency, { events, activeEvents, now });
  if (!live || eventName(live) !== eventName(ev)) return null;
  return (currencies || []).find((c) => c.id === id)?.balance ?? 0;
}

// Rarity upgrades

/**
 * A mini's next rarity upgrade and what of it the account has: the step from rules.json with { starsOk, arcOk,
 * coreOk, ready }, or null when there is none (it is at the highest rarity, or it is a mini every player owns, which
 * has no levels in the save: `synthetic`). `balance(role)` gives the account's balance of a currency by its role in
 * rules.json (arcEnergy, a core's).
 */
export function upgradeStep(u, rules, balance) {
  const step = !u.synthetic && rules?.rarityUpgrade?.[u.rarity];
  if (!step) return null;
  const starsOk = u.stars >= step.stars;
  const arcOk = balance('arcEnergy') >= step.arcEnergy;
  const coreOk = !step.core || balance(step.core) >= 1;
  return { ...step, starsOk, arcOk, coreOk, ready: starsOk && arcOk && coreOk };
}

/**
 * How many of the upgrades in `steps` (each { arcEnergy, core }, a core's role or none) the account can pay for
 * together: each mini is ready alone, but they draw on the same Arc Energy and cores. The cheapest are paid first, so
 * as many as possible are. `balance(role)` is as for upgradeStep.
 */
export function payableUpgrades(steps, balance) {
  let arc = balance('arcEnergy');
  const cores = {};
  let paid = 0;
  for (const s of [...steps].sort((a, b) => (a.arcEnergy || 0) - (b.arcEnergy || 0))) {
    if ((s.arcEnergy || 0) > arc) break;
    if (s.core) {
      cores[s.core] ??= balance(s.core);
      if (cores[s.core] < 1) continue;
      cores[s.core]--;
    }
    arc -= s.arcEnergy || 0;
    paid++;
  }
  return paid;
}

/** `balance(role)` for upgradeStep, from an account's currencies as the save has them. */
export const balanceByRole = (currencies, rules) => (role) =>
  (currencies || []).find((c) => c.id === rules?.currencyIds?.[role])?.balance ?? 0;

/** What the tracker calls a mini the game data doesn't have yet, usually one added by a patch. */
export const newMiniName = (id) => `New mini ${String(id).slice(0, 8)}`;

// The shop

/** Whether a shop offer is the free gift, by its name in the game data (store.json). */
export const isFreeGift = (offerName) => /^FreeGift_/.test(offerName || '');

/** The hour of the day, UTC, at which the shop's daily offers reset. */
export const DAILY_RESET_HOUR = 18;
export const DAILY_RESET_WORDS = `${DAILY_RESET_HOUR}:00 UTC`;

/** The daily reset (ms) on the UTC day `now` falls on. In the player's time it moves an hour with daylight saving. */
export const resetToday = (now) => {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), DAILY_RESET_HOUR);
};

/** When the daily offers last reset, at or before `now` (ms). */
export function lastDailyReset(now) {
  const t = resetToday(now);
  return t > now ? t - DAY : t;
}

/** Whether a mini (from minis.json, or null) is a leader. */
export const isLeaderMini = (m) => m?.category === 'Leader';

// Talents

/** Talents a mini has when the game data doesn't list it yet (a mini a patch added): as most minis do. */
export const TALENTS_IF_UNKNOWN = 3;

/**
 * The talent slots a rarity unlocks for a mini: the rarity's, but never more than the talents the mini has. `mini` is
 * null when the game data doesn't list it (a mini a patch added): it then has as many as most minis.
 */
export function talentSlotsAt(rarity, mini, rules) {
  // (a rarity above the table, added by the game later, has what the highest in the table has)
  const table = rules.talentSlotsByRarity;
  return Math.min(table?.[rarity] ?? (rarity > 0 ? table?.at(-1) : null) ?? 0, mini ? mini.talents.length : TALENTS_IF_UNKNOWN);
}

/**
 * A unit's talents: { slots, owned, total, all, picks, toTick }. `slots` is how many its rarity allows, `owned` how
 * many the game says were bought, `total` how many the mini has, `all` whether every one is owned (they then all count
 * as ticked), `picks` the talents that count as ticked (in order), and `toTick` whether the player is to tick some:
 * 'fewer' when fewer are ticked than owned, 'more' when more are (a tick is wrong, as after restoring an older
 * backup), else null. `mini` is the unit's mini, or null when the game data doesn't list it.
 */
export function talentsOf(u, mini, rules) {
  const total = mini ? mini.talents.length : TALENTS_IF_UNKNOWN;
  const slots = u.synthetic ? 0 : talentSlotsAt(u.rarity, mini, rules);
  const owned = u.talents;
  const all = total > 0 && owned >= total;
  const picks = all ? [...Array(total).keys()] : (u.talentPicks || []);
  const toTick = picks.length < owned ? 'fewer' : picks.length > owned ? 'more' : null;
  return { slots, owned, total, all, picks, toTick };
}

/**
 * Whether a talent's box may be ticked or unticked in the side panel: not for a mini the account doesn't have, not
 * when every talent is owned (they are all ticked), and an unticked one only while fewer are ticked than owned. A
 * ticked one can always be unticked, even when the game says none were bought (after restoring an older backup).
 */
export const talentTickable = (t, i) => !t.all && (t.picks.includes(i) || t.picks.length < t.owned);

/**
 * The talent a mini uses in an army: the army's choice (it may be chosen on purpose, to plan with), else the first
 * one ticked, else the first. Null for a mini without talents.
 */
export function armyTalent(army, mini, picks) {
  if (!mini?.talents.length) return null;
  const chosen = army.talents?.[mini.slug];
  if (Number.isInteger(chosen) && chosen >= 0 && chosen < mini.talents.length) return chosen;
  return (picks ? picks[0] : null) ?? 0;
}

// The upgrade curve: XP from level to level, and stars, Arc Energy and cores from rarity to rarity (rules.json)

/** The XP it takes to reach an XP level from level 1. */
export function xpBefore(rules, xpLevel) {
  let total = 0;
  for (let l = 1; l < xpLevel; l++) total += rules.xpToNext[l] || 0;
  return total;
}

/** The XP a unit still needs to reach the top XP level (0 when it is there). */
export function xpToMax(u, rules) {
  if (u.xpLevel >= rules.maxXpLevel) return 0;
  let total = Math.max(0, u.xpNeeded - u.xp);
  for (let l = u.xpLevel + 1; l < rules.maxXpLevel; l++) total += rules.xpToNext[l] || 0;
  return total;
}

/** The stars a unit has put in to reach a rarity from the first. */
export const starsBefore = (rules, rarity) => (rules.rarityUpgrade || []).slice(0, rarity).reduce((s, x) => s + x.stars, 0);

/** The rarities there are, by number from 0 (rules.json's rarities; five when it names none). */
export const rarityNumbers = (rules) => [...Array(rules.rarities?.length || 5).keys()];

/**
 * What a unit still needs to reach the top rarity: { arcEnergy, stars, cores: { role: count } }. Nothing for one every
 * player owns (it has no levels in the save).
 */
export function remainingToTop(u, rules) {
  const out = { arcEnergy: 0, stars: 0, cores: {} };
  if (u.synthetic) return out;
  for (let r = u.rarity; r < rules.rarityUpgrade.length; r++) {
    const s = rules.rarityUpgrade[r];
    out.arcEnergy += s.arcEnergy;
    out.stars += r === u.rarity ? Math.max(0, s.stars - u.stars) : s.stars;
    if (s.core) out.cores[s.core] = (out.cores[s.core] || 0) + 1;
  }
  return out;
}
