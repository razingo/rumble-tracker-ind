// What the player's own entries may hold: a saved army, the army being edited, talents, army slots, a reward goal and
// the names. One place for it, so that an entry is held to the same rules whichever way it comes in: saved from the
// page (http/handlers.mjs), restored from a backup, or read from a file at start (userdata.mjs).
//
// Each rule takes what is there and returns it as the tracker keeps it: text cut to its length, a list made the size
// it has to be, what is not allowed left out. Nothing here asks the game data: a mini the game data on this PC doesn't
// know yet is kept, whether saved from the page, restored or loaded, as a backup or an Armory file can be newer than
// the game data and the mini would be lost for good.
import { isRecord } from './store.mjs';
import { LIMITS, cleanTags, tidyText } from '../web/scripts/lib/limits.js';
import { newId } from '../web/scripts/lib/ids.js';

/** An account's or a unit's ID, as the save gives them. */
export const isId = (s) => typeof s === 'string' && /^[0-9a-f]{32}$/.test(s);
/** An event's ID: letters, digits, dashes and underscores, and not a name an object already has. */
export const isEventId = (s) => typeof s === 'string' && /^[\w-]{1,80}$/.test(s) && !['__proto__', 'constructor', 'prototype'].includes(s);
// every mini has three talents, numbered 0 to 2
const isTalent = (v) => Number.isInteger(v) && v >= 0 && v < 3;
/** What can be the key of a mini (minis.json), known here or not: small letters, digits and hyphens. */
export const isSlug = (s) => typeof s === 'string' && /^[a-z0-9][a-z0-9-]{0,59}$/.test(s);

const ARMY_MINIS = 6; // beside the leader
const SLOT_TYPE = 40; // characters in an army slot's type
const ID_LENGTH = 40; // characters in a saved army's ID
const MAX_SLOTS = 20, MAX_TIER = 20; // more than any game data has; what the game data says is asked at a save
/** The limits docs/DATA-FORMAT.md lists (a test holds its table equal to these and to the limits in lib/limits.js). */
export const RULE_LIMITS = { armyMinis: ARMY_MINIS, slotType: SLOT_TYPE, armyId: ID_LENGTH, maxSlots: MAX_SLOTS, maxTier: MAX_TIER };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * A saved army: an ID, a name, a leader and six minis (each a mini or null), a talent for some of them, a
 * description and tags, each within its limit.
 * Which minis an army may name is decided here, once, for every way an army comes in (edited on the page, saved,
 * restored from a backup, imported from an Armory file): any mini's key is kept, whether the game data on this PC
 * lists the mini or not. An army made on a PC with a newer game patch can hold a mini this one has not caught up
 * with; the page shows such a mini as unknown, and the army is whole again once the game data has it.
 */
export function cleanArmy(a, { keepEmptyId = false } = {}) {
  const minis = Array.isArray(a?.minis) ? a.minis : []; // (a text is no list of minis, though it has places too)
  // (a mini is in an army once: a later copy of the leader or of a mini is an empty place; a talent is kept only for a
  // mini that is in the army)
  const leader = isSlug(a?.leader) ? a.leader : null;
  const seen = new Set(leader ? [leader] : []);
  const places = Array.from({ length: ARMY_MINIS }, (_, i) => {
    const m = isSlug(minis[i]) && !seen.has(minis[i]) ? minis[i] : null;
    if (m) seen.add(m);
    return m;
  });
  return {
    id: String(a?.id || '').slice(0, ID_LENGTH) || (keepEmptyId ? null : newId()),
    name: tidyText(a?.name, LIMITS.armyName) || 'Army',
    leader,
    minis: places,
    talents: Object.fromEntries(Object.entries(isRecord(a?.talents) ? a.talents : {})
      .filter(([k, v]) => seen.has(k) && isTalent(v))),
    description: tidyText(a?.description, LIMITS.description),
    tags: cleanTags(a?.tags),
    // (the saved army's revision, which each change moves: a save made on an older one is refused. One kept before
    // revisions has none, and counts as 1: revOf)
    ...(Number.isInteger(a?.rev) && a.rev > 0 ? { rev: a.rev } : {}),
  };
}

/** A saved army's revision: 1 for one kept before saved armies had revisions. */
export const revOf = (a) => (Number.isInteger(a?.rev) && a.rev > 0 ? a.rev : 1);

/**
 * How many of the minis an army names (its leader and its six) cleanArmy leaves out, as their names are no mini's
 * key: what a careless edit of a file leaves, not what the tracker writes.
 */
export function minisLeftOut(a) {
  const named = [a?.leader, ...(Array.isArray(a?.minis) ? a.minis.slice(0, ARMY_MINIS) : [])].filter((x) => x != null && x !== '');
  return named.filter((x) => !isSlug(x)).length;
}

/** The army being edited: a saved army that may have no ID yet, and when it was last changed. */
export function cleanDraft(d) {
  return { ...cleanArmy(d, { keepEmptyId: true }), ...(typeof d?.updated === 'string' ? { updated: d.updated } : {}),
    // (the draft's own revision, which each save of it moves: draftRevOf)
    ...(Number.isInteger(d?.draftRev) && d.draftRev > 0 ? { draftRev: d.draftRev } : {}) };
}

/** A draft's revision: 0 for none, or one kept before drafts had revisions. */
export const draftRevOf = (d) => (Number.isInteger(d?.draftRev) && d.draftRev > 0 ? d.draftRev : 0);

/** The talents picked for a unit: each once, in order. */
export const cleanPicks = (picks) => [...new Set((Array.isArray(picks) ? picks : []).filter(isTalent))].sort();

/**
 * A leader's army slots as they can be kept: a type, a tier, and whether it is a Boost slot. Given the slot layout
 * (rules.json's armySlots), only its Boost slot keeps Boost. (Which type each slot may hold needs the leader's game
 * data: web/scripts/lib/army-slots.js.)
 */
export function cleanSlots(slots, layout = null) {
  return (Array.isArray(slots) ? slots : []).slice(0, MAX_SLOTS).map((s, i) => ({
    type: String(s?.type || '').slice(0, SLOT_TYPE),
    tier: Math.max(0, Math.min(MAX_TIER, Number.isInteger(s?.tier) ? s.tier : 0)),
    ...(s?.boost === true && (!layout || i === layout.boostSlot) ? { boost: true } : {}),
  }));
}

/**
 * A reward goal: what it costs, what it is called, the rewards picked (their keys in the reward tree, "row-col"; an
 * older goal has none) and when it was set. Null when it is none. When a goal is over: web/scripts/lib/reward-goal.js.
 */
export function cleanPlan(plan) {
  if (!isRecord(plan) || !Number.isInteger(plan.cost) || plan.cost <= 0) return null;
  const picks = Array.isArray(plan.picks) ? plan.picks.filter((k) => typeof k === 'string' && /^\d{1,3}-\d{1,3}$/.test(k)) : null;
  return { cost: plan.cost, label: tidyText(plan.label, LIMITS.goalLabel) || 'your picks',
    ...(picks ? { picks: [...new Set(picks)].slice(0, LIMITS.goalPicks) } : {}),
    ...(typeof plan.set === 'string' ? { set: plan.set } : {}) };
}

/** The name the player gave an account ('' when it is none). */
export const cleanAccountName = (name) => (typeof name === 'string' ? tidyText(name, LIMITS.accountName) : '');

// An entry is right when each part of it that a rule knows is what the rule would keep. A part it may leave out (a
// description, tags, a leader) is no fault. What it holds beyond what the rules know is none either, and stays when
// the entry is put right: a newer tracker only adds to the files, and an older one leaves that as it is.
const right = (entry, cleaned, needed) => isRecord(entry) && needed.every((k) => k in entry)
  && Object.keys(cleaned).every((k) => !(k in entry) || same(entry[k], cleaned[k]));
const rightArmy = (a, cleaned) => right(a, cleaned, ['id', 'name', 'minis', 'talents']);
const putRight = (entry, cleaned) => ({ ...(isRecord(entry) ? entry : {}), ...cleaned });

/**
 * Puts right what the player's files hold that is not as the rules above keep it: an entry is replaced by what its
 * rule keeps of it, and one nothing can be kept of is left out. `files` is { armies, drafts, talents, army, plans,
 * names } (each may be missing), by account where they are kept so. What is right is left exactly as it is.
 * Returns [[property, account (null for the names), the number of entries put right or left out]].
 */
export function correctFiles(files, { armySlots = null } = {}) {
  const corrected = [];
  const note = (prop, account, count) => { if (count) corrected.push([prop, account, count]); };
  /** Goes through an account's entries with `fix(entry)`, which returns the entry to keep, or undefined for none. */
  const each = (prop, fix) => {
    for (const [account, part] of Object.entries(files[prop] || {})) {
      if (!isRecord(part)) continue; // (a part that is something else is dropBadParts' in userdata.mjs)
      let count = 0;
      for (const [key, entry] of Object.entries(part)) {
        const kept = fix(entry);
        if (kept === entry) continue;
        count++;
        if (kept === undefined) delete part[key];
        else part[key] = kept;
      }
      note(prop, account, count);
    }
  };

  for (const [account, list] of Object.entries(files.armies || {})) {
    if (!Array.isArray(list)) continue;
    let count = 0;
    list.forEach((a, i) => {
      const cleaned = cleanArmy(a);
      if (rightArmy(a, cleaned)) return;
      list[i] = putRight(a, cleaned);
      count++;
    });
    note('armies', account, count);
  }
  for (const [account, d] of Object.entries(files.drafts || {})) {
    const cleaned = cleanDraft(d);
    if (right(d, cleaned, ['minis', 'talents'])) continue;
    files.drafts[account] = putRight(d, cleaned);
    note('drafts', account, 1);
  }
  each('talents', (picks) => {
    if (!Array.isArray(picks)) return undefined;
    const cleaned = cleanPicks(picks);
    return same(picks, cleaned) ? picks : cleaned;
  });
  each('army', (slots) => {
    if (!Array.isArray(slots)) return undefined;
    const cleaned = cleanSlots(slots, armySlots);
    return same(slots, cleaned) ? slots : cleaned;
  });
  each('plans', (plan) => {
    const cleaned = cleanPlan(plan);
    if (!cleaned) return undefined;
    return right(plan, cleaned, ['cost', 'label']) ? plan : putRight(plan, cleaned);
  });
  if (files.names) {
    let count = 0;
    for (const [id, name] of Object.entries(files.names.accounts || {})) {
      const cleaned = cleanAccountName(name);
      if (cleaned === name) continue;
      count++;
      if (cleaned) files.names.accounts[id] = cleaned;
      else delete files.names.accounts[id];
    }
    for (const [id, slug] of Object.entries(files.names.units || {})) {
      if (isSlug(slug)) continue;
      count++;
      delete files.names.units[id];
    }
    note('names', null, count);
  }
  return corrected;
}

// History the scans keep (scan/history.mjs): progress samples, G.R.I.D.s and PvP readings. The tracker writes these
// itself, so an entry that is not as it writes them comes from a hand edit or a backup of one. Such an entry is left
// out whole (nothing in it can be put right), and so are the oldest ones beyond what the tracker keeps.
export const HISTORY_LIMITS = { progressDays: 400, grids: 400, pvpPerSeason: 2000 };
const TEXT = 80; // characters in an ID, a time or a name in a history entry
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const maybe = (ok) => (v) => v === undefined || v === null || ok(v);
const text = (v) => typeof v === 'string' && v.length <= TEXT;
const time = (v) => num(v) || text(v);
const numbers = (v, max) => Array.isArray(v) && v.length <= max && v.every(num);
const keysOk = (o) => Object.keys(o).every((k) => k.length <= TEXT);

/** Whether a progress sample is as the tracker writes it. */
export const rightSample = (p) => isRecord(p) && typeof p.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.day)
  && time(p.t) && isRecord(p.cur) && keysOk(p.cur) && Object.values(p.cur).every((v) => numbers(v, 2))
  && ['lv', 'xp', 'stars', 'n'].every((k) => maybe(num)(p[k])) && maybe((r) => numbers(r, 20))(p.rar);
// (a mini, its rarity and an XP boost are the game's IDs, as text, as logGrid writes them; a slot may have none)
const rightItem = (x) => isRecord(x) && ['mini', 'rarity', 'xpBoost'].every((k) => maybe(text)(x[k]));
/** Whether a G.R.I.D. is as the tracker writes it. */
export const rightGrid = (g) => isRecord(g) && maybe(text)(g.id) && maybe(time)(g.seen) && maybe(time)(g.refresh)
  && Array.isArray(g.items) && g.items.length <= 100 && g.items.every(rightItem);
/** Whether a PvP reading is as the tracker writes it. */
export const rightReading = (e) => isRecord(e) && maybe(text)(e.id) && time(e.t) && text(e.season)
  && ['honor', 'vp', 'dh', 'dv', 'wins', 'losses'].every((k) => maybe(num)(e[k]))
  && maybe((m) => ['win', 'loss'].includes(m))(e.manual) && maybe(text)(e.manualAt);

/** `list` without its oldest entries beyond `max` of each season. */
export function capSeasons(list, max) {
  const count = new Map();
  for (const e of list) count.set(e.season, (count.get(e.season) || 0) + 1);
  const drop = new Map([...count].map(([s, n]) => [s, Math.max(0, n - max)]));
  return list.filter((e) => !(drop.get(e.season) > 0 && drop.set(e.season, drop.get(e.season) - 1)));
}

/**
 * Leaves out of the history files (`files`: { progress, gridHistory, pvpHistory }, each may be missing) the entries
 * that are not as the tracker writes them, and the oldest beyond its limits. A part of an account that is no list
 * is dropBadParts' (userdata.mjs). Returns [[property, account, the number of entries left out]].
 */
export function trimHistory(files) {
  const out = [];
  const keep = (prop, account, before, after) => { if (before > after) out.push([prop, account, before - after]); };
  for (const [account, p] of Object.entries(files.progress || {})) {
    if (!isRecord(p) || !Array.isArray(p.days)) continue;
    let kept = p.days.filter(rightSample);
    kept = kept.slice(-HISTORY_LIMITS.progressDays);
    let bad = p.days.length - kept.length;
    p.days = kept;
    if (p.first != null && !rightSample(p.first)) {
      p.first = kept[0] || null;
      bad++;
    }
    keep('progress', account, bad, 0);
  }
  for (const [account, list] of Object.entries(files.gridHistory || {})) {
    if (!Array.isArray(list)) continue;
    const kept = list.filter(rightGrid).slice(-HISTORY_LIMITS.grids);
    files.gridHistory[account] = kept;
    keep('gridHistory', account, list.length, kept.length);
  }
  for (const [account, list] of Object.entries(files.pvpHistory || {})) {
    if (!Array.isArray(list)) continue;
    const kept = capSeasons(list.filter(rightReading), HISTORY_LIMITS.pvpPerSeason);
    files.pvpHistory[account] = kept;
    keep('pvpHistory', account, list.length, kept.length);
  }
  return out;
}
