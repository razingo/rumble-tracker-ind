// Scans: reads the save, updates each account's snapshot (state/<id>.json) and the history kept from it.
import path from 'node:path';
import { writeJson, isRecord } from '../store.mjs';
import { parsePvp } from '../game/pvp.mjs';
import { parseUnits, parseCurrencies, parseActiveEvents, parseIncomeBonuses, parseOwnedAvatars, parseStore,
  parseGameBuild, compareVersions, diffSnapshots } from '../game/model.mjs';
import { accountLabel } from '../userdata.mjs';
import { currencyInfo } from '../../web/scripts/lib/game-rules.js';
import { MINUTE } from '../../web/scripts/lib/constants.js';

const MAX_EVENTS = 500;
// Reads can collide with the game saving; only failures that persist are reported.
export const FAILS_BEFORE_ERROR = 3;
// What the status bar adds to a failure it reports, whose detail is in Report a problem
const DETAILS = 'This is usually brief and goes away by itself. If it keeps happening, use Report a problem: it has the details.';
// While the game runs, the history files that change at nearly every read are written at most this often; the
// rest of the time, and when the tracker stops or writes a backup, at once (flush).
export const HISTORY_WRITE_MS = MINUTE;
const THROTTLED = new Set(['progress', 'pvpHistory']);
// What the status bar says once the save, read after read, has entries of an account but none the tracker knows
const SAVE_CHANGED = 'The game\'s save looks different, the tracker may need an update.';
// What state/<id>.json holds: the changes seen, and the last snapshot once there is one.
const stateShape = (v) => isRecord(v) && Array.isArray(v.events)
  && (v.snapshot == null || (isRecord(v.snapshot) && Array.isArray(v.snapshot.units) && Array.isArray(v.snapshot.currencies)));

/**
 * readPrefs(): { [account]: { units, currencies, store, profile, commerce, pvp: Buffer } } (platform/index.mjs), with
 * `unmatched` the accounts that have entries but none for the collection. now() is the clock, for tests.
 * Returns { scan, flush }.
 */
export function createScanner(ctx, { readPrefs, now: clock = Date.now }) {
  let historyWritten = 0; // when the throttled history files were last written
  // 'read', 'save', an account id (its collection), 'shop <id>', 'pvp <id>' or 'update <id>' -> consecutive failures
  const failures = new Map();
  const unsaved = new Set(); // user-data files changed in memory that are still to be written
  const unsavedStates = new Set(); // accounts whose state/<id>.json is still to be written
  const status = ctx.scan;
  const sourceOf = (key) => (key === 'read' ? 'reading the save' : key === 'save' ? 'saving the history'
    : key.startsWith('update ') ? 'updating an account' : key.startsWith('shop ') ? 'reading the shop'
    : key.startsWith('pvp ') ? 'reading PvP' : 'reading an account\'s save');

  // The status bar says what failed plainly (`message`); logMessage has the detail and omits user-given names, for
  // problem reports and tracker.log.
  function noteFailure(key, message, logMessage = message) {
    const n = (failures.get(key) || 0) + 1;
    failures.set(key, n);
    if (n >= FAILS_BEFORE_ERROR) {
      status.lastError = message;
      status.lastErrorLog = logMessage;
      ctx.errorLog.add(sourceOf(key), logMessage);
    }
  }
  function noteSuccess(key) {
    failures.delete(key);
    if (![...failures.values()].some((n) => n >= FAILS_BEFORE_ERROR)) {
      status.lastError = null;
      status.lastErrorLog = null;
    }
  }

  /** The account's state, loaded from state/<id>.json on first use (and moved from an older form). */
  async function account(id, dirty) {
    let acc = ctx.accounts.get(id);
    if (acc) return acc;
    acc = await ctx.readUserJson(path.join(ctx.paths.STATE, `${id}.json`), { snapshot: null, events: [] }, stateShape,
      { scanFile: true });
    ctx.accounts.set(id, acc);
    if (acc.pvpLog) { // the earlier tracker, whose data this one uses, kept the PvP log here
      if (ctx.user.adoptPvpLog(id, acc.pvpLog)) dirty.add('pvpHistory');
      delete acc.pvpLog;
    }
    return acc;
  }

  /** The units and currencies in the save, or null when a value was caught while the game was saving. */
  function decodeCollection(id, entries) {
    try {
      const collection = { units: parseUnits(entries.units), currencies: parseCurrencies(entries.currencies) };
      // (a value with something in it that gives no mini at all is no collection the game keeps: it was caught
      // half written, or the game changed how it keeps it)
      if (entries.units.length && !collection.units.length) throw new Error('the collection held no minis');
      noteSuccess(id);
      return collection;
    } catch (e) {
      // keep the last snapshot and try again next time
      noteFailure(id, `Couldn't read ${accountLabel(ctx.user.names, id)}'s save. ${DETAILS}`,
        `Could not read an account's save: ${e.message}`);
      return null;
    }
  }

  /** The new snapshot, the changes since the last one, and the history kept from them. Returns whether it changed. */
  function updateCollection(acc, cur, id, now, dirty) {
    const { rules } = ctx.tables;
    // (any change is kept, also one no event is about: a level, the XP a mini needs)
    let changed = !acc.snapshot || JSON.stringify(acc.snapshot) !== JSON.stringify(cur);
    // (a currency change keeps the name it has now: tickets are named after the event using them, which changes)
    const named = (e) => (e.type === 'currency' ? { ...e, name: currencyInfo(e.id, { events: ctx.tables.events, rules,
      activeEvents: acc.activeEvents || [], now: Date.parse(now) }).name || undefined } : e);
    const events = acc.snapshot ? diffSnapshots(acc.snapshot, cur, rules, now).map(named) : [];
    if (events.length) {
      acc.events = [...acc.events, ...events].slice(-MAX_EVENTS);
      changed = true;
    }
    acc.snapshot = cur;
    if (ctx.user.recordProgress(id, cur, Date.parse(now), rules)) dirty.add('progress');
    return changed;
  }

  /**
   * A part of an account's save beyond its collection (the shop, PvP): `read()` reads all of it, `apply(part)` takes it
   * over and returns whether that changed the account. A part that can't be read changes nothing and keeps what
   * the account had until the next scan (it may have been caught while the game was saving); one that can't be read
   * scan after scan, as after a game patch, is reported, as the collection is.
   */
  function applyPart(key, what, id, read, apply) {
    let part;
    try {
      part = read();
    } catch (e) {
      noteFailure(`${key} ${id}`, `Couldn't read ${what} of ${accountLabel(ctx.user.names, id)}. ${DETAILS}`,
        `Could not read ${what} of an account: ${e.message}`);
      return false;
    }
    noteSuccess(`${key} ${id}`);
    return apply(part);
  }

  /** Running events, avatars, income bonuses and the shop, read whole. */
  const readStore = (entries) => ({
    events: entries.store ? parseActiveEvents(entries.store) : null,
    avatars: entries.profile ? parseOwnedAvatars(entries.profile) : null,
    shop: parseStore(entries.store),
    bonuses: entries.store ? parseIncomeBonuses(entries.store) : null,
  });

  /** Takes over what readStore read. Returns whether any of it changed. */
  function updateStore(acc, id, part, now, dirty) {
    let changed = false;
    // empty: what a value the account doesn't have yet counts as
    const replace = (key, value, empty = []) => {
      if (JSON.stringify(value) === JSON.stringify(acc[key] ?? empty)) return false;
      acc[key] = value;
      changed = true;
      return true;
    };
    if (part.events && replace('activeEvents', part.events)) acc.activeEventsAt = now;
    if (part.avatars) replace('ownedAvatars', part.avatars);
    if (part.shop && replace('shop', part.shop, null) && ctx.user.recordGrid(id, part.shop.grid, now)) dirty.add('gridHistory');
    if (part.bonuses) replace('incomeBonuses', part.bonuses);
    return changed;
  }

  function updatePvp(acc, id, reading, now, dirty) {
    if (!ctx.user.recordPvp(id, acc, reading, now, ctx.tables.pvp?.victoryPoints)) return false;
    dirty.add('pvpHistory');
    return true;
  }

  /**
   * Applies one account's entries. Returns whether its state changed. They are worked out on a copy of the account,
   * which takes its place once all of it is done: a step that throws leaves the account as it was, so its next read
   * finds the same changes again, and it is written then.
   */
  async function scanAccount(id, entries, now, dirty) {
    const cur = decodeCollection(id, entries);
    if (!cur) return false;
    const acc = await account(id, dirty);
    const next = structuredClone(acc);
    let changed;
    try {
      // (the shop first: a ticket change is named after the event that uses it in this read, not the last one)
      changed = applyPart('shop', 'the shop', id, () => readStore(entries), (part) => updateStore(next, id, part, now, dirty));
      if (updateCollection(next, cur, id, now, dirty)) changed = true;
      if (applyPart('pvp', 'PvP', id, () => parsePvp(entries.pvp), (reading) => updatePvp(next, id, reading, now, dirty))) changed = true;
    } catch (e) {
      unsavedStates.add(id);
      throw e;
    }
    // (a file that could not be written, as on a full disk, is written at the next scan, changed or not; what was
    // read stays all the same, as the history kept from it is in the player's files already)
    if (changed || unsavedStates.has(id)) {
      unsavedStates.add(id);
      try {
        await writeJson(path.join(ctx.paths.STATE, `${id}.json`), next, { compact: true });
        unsavedStates.delete(id);
      } catch (e) {
        throw Object.assign(e, { changed }); // (the page is told of the change all the same)
      } finally {
        replaceAll(acc, next);
      }
    }
    return changed;
  }

  /** Writes the player's files a read changed that are still to be written. `all`: the throttled ones too. */
  async function saveHistory(all) {
    const due = all || ctx.game.running?.() !== true || clock() - historyWritten >= HISTORY_WRITE_MS;
    for (const key of [...unsaved]) {
      if (THROTTLED.has(key) && !due) continue;
      await ctx.user.save(key);
      unsaved.delete(key);
    }
    if (due) historyWritten = clock();
  }

  /** Writes what reads changed and is still to be written: for a backup, or when the tracker stops. */
  async function flush() {
    if (ctx.restoring) await ctx.restoring;
    await saveHistory(true);
  }

  /** Forgets the failures of accounts the save no longer has, so they don't stay in the status bar. */
  function forgetGone(ids) {
    for (const key of [...failures.keys()]) {
      const id = key.split(' ').pop();
      if (/^[0-9a-f]{32}$/.test(id) && !ids.has(id)) failures.delete(key);
    }
    if (![...failures.values()].some((n) => n >= FAILS_BEFORE_ERROR)) {
      status.lastError = null;
      status.lastErrorLog = null;
    }
  }

  /** One scan; does nothing while another, or a restore, is running. Resolves to whether it read the save. */
  async function scan() {
    if (status.scanning || ctx.restoring) return false;
    status.scanning = true;
    try {
      let prefs;
      try {
        prefs = await readPrefs();
        noteSuccess('read');
      } catch (e) {
        noteFailure('read', `Couldn't read the game's save. ${DETAILS}`, `Could not read the game's save: ${e.message}`);
        return true;
      }
      // (entries the tracker reads none of, for every account in the save: a game patch renamed them)
      if (prefs.unmatched?.length && !Object.values(prefs).some((e) => e.units)) {
        noteFailure('shape', SAVE_CHANGED, `The save has entries of ${prefs.unmatched.length} account(s), none of them read`);
      } else noteSuccess('shape');
      forgetGone(new Set([...Object.keys(prefs), ...(prefs.unmatched || [])]));
      const now = new Date().toISOString();
      status.lastScan = now;
      // (the newest build any account names: one not played since a patch still names the build before it)
      let build = null;
      for (const entries of Object.values(prefs)) {
        try {
          const b = parseGameBuild(entries.commerce);
          if (b && (!build || compareVersions(b, build) > 0)) build = b;
        } catch {
          // caught mid-save
        }
      }
      if (build) status.gameBuild = build;
      const dirty = new Set(); // user-data files to save
      let changed = false;
      for (const [id, entries] of Object.entries(prefs)) {
        if (!entries.units) continue;
        try {
          if (await scanAccount(id, entries, now, dirty)) changed = true;
          noteSuccess(`update ${id}`);
        } catch (e) {
          // (one account's trouble does not stop the others, nor the tracker's start)
          if (e.changed) changed = true;
          noteFailure(`update ${id}`, `Couldn't update ${accountLabel(ctx.user.names, id)}. ${DETAILS}`,
            `Could not update an account: ${e.message}`);
        }
      }
      // (a data folder that can't be written just now does not stop the tracker: the next scan writes them again)
      for (const key of dirty) unsaved.add(key);
      try {
        // (nothing is saved while a restore replaces the files: it waits)
        if (ctx.restoring) await ctx.restoring;
        await saveHistory(false);
        noteSuccess('save');
      } catch (e) {
        noteFailure('save', `Couldn't save the history. ${DETAILS}`, `Could not save the history: ${e.message}`);
      }
      // A new G.R.I.D. comes with a changed shop, so its history needs no check of its own.
      if (changed || dirty.has('progress') || dirty.has('pvpHistory')) ctx.bump();
      return true;
    } finally {
      status.scanning = false;
    }
  }

  return { scan, flush };
}

/** Replaces an object's contents in place with another's (ctx.accounts holds the account's object). */
function replaceAll(target, source) {
  for (const k of Object.keys(target)) delete target[k];
  Object.assign(target, source);
}
