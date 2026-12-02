// Scans: reads the save, updates each account's snapshot (state/<id>.json) and the history kept from it.
import path from 'node:path';
import { writeJson, isRecord } from '../store.mjs';
import { parsePvp } from '../game/pvp.mjs';
import { parseUnits, parseCurrencies, parseActiveEvents, parseIncomeBonuses, parseOwnedAvatars, parseStore,
  parseGameBuild, compareVersions, diffSnapshots } from '../game/model.mjs';
import { accountLabel } from '../userdata.mjs';
import { currencyInfo } from '../../web/scripts/lib/game-rules.js';

const MAX_EVENTS = 500;
// Reads can collide with the game saving; only failures that persist are reported.
export const FAILS_BEFORE_ERROR = 3;
// What the status bar adds to a failure it reports, whose detail is in Report a problem
const DETAILS = 'If it keeps happening, use Report a problem: it has the details.';
// What state/<id>.json holds: the changes seen, and the last snapshot once there is one.
const stateShape = (v) => isRecord(v) && Array.isArray(v.events)
  && (v.snapshot == null || (isRecord(v.snapshot) && Array.isArray(v.snapshot.units) && Array.isArray(v.snapshot.currencies)));

/** readPrefs(): { [account]: { units, currencies, store, profile, commerce, pvp: Buffer } } (platform/index.mjs). */
export function createScanner(ctx, { readPrefs }) {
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
    acc = await ctx.readUserJson(path.join(ctx.paths.STATE, `${id}.json`), { snapshot: null, events: [] }, stateShape);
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
      noteSuccess(id);
      return collection;
    } catch (e) {
      // keep the last snapshot and try again next time
      noteFailure(id, `Couldn't read ${accountLabel(ctx, id)}'s save. ${DETAILS}`,
        `Could not read an account's save: ${e.message}`);
      return null;
    }
  }

  /** The new snapshot, the changes since the last one, and the history kept from them. Returns whether it changed. */
  function updateCollection(acc, cur, id, now, dirty) {
    const { rules } = ctx.tables;
    let changed = !acc.snapshot;
    // (a currency change keeps the name it has now: tickets are named after the event using them, which changes)
    const named = (e) => (e.type === 'currency' ? { ...e, name: currencyInfo(e.id, { events: ctx.tables.events, rules,
      activeEvents: acc.activeEvents || [], now: Date.parse(now) }).name || undefined } : e);
    const events = acc.snapshot ? diffSnapshots(acc.snapshot, cur, rules, now).map(named) : [];
    if (events.length) {
      acc.events = [...acc.events, ...events].slice(-MAX_EVENTS);
      acc.lastChange = now;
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
      noteFailure(`${key} ${id}`, `Couldn't read ${what} of ${accountLabel(ctx, id)}. ${DETAILS}`,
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

  /** Applies one account's entries. Returns whether its state changed. */
  async function scanAccount(id, entries, now, dirty) {
    const cur = decodeCollection(id, entries);
    if (!cur) return false;
    const acc = await account(id, dirty);
    let changed = updateCollection(acc, cur, id, now, dirty);
    if (applyPart('shop', 'the shop', id, () => readStore(entries), (part) => updateStore(acc, id, part, now, dirty))) changed = true;
    if (applyPart('pvp', 'PvP', id, () => parsePvp(entries.pvp), (reading) => updatePvp(acc, id, reading, now, dirty))) changed = true;
    // (a file that could not be written, as on a full disk, is written at the next scan, changed or not)
    if (changed || unsavedStates.has(id)) {
      unsavedStates.add(id);
      try {
        await writeJson(path.join(ctx.paths.STATE, `${id}.json`), acc);
      } catch (e) {
        throw Object.assign(e, { changed }); // (the page is told of the change all the same)
      }
      unsavedStates.delete(id);
    }
    return changed;
  }

  /** One scan; does nothing while another is running. */
  async function scan() {
    if (status.scanning) return;
    status.scanning = true;
    try {
      let prefs;
      try {
        prefs = await readPrefs();
        noteSuccess('read');
      } catch (e) {
        noteFailure('read', `Couldn't read the game's save. ${DETAILS}`, `Could not read the game's save: ${e.message}`);
        return;
      }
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
          noteFailure(`update ${id}`, `Couldn't update ${accountLabel(ctx, id)}. ${DETAILS}`,
            `Could not update an account: ${e.message}`);
        }
      }
      // (a data folder that can't be written just now does not stop the tracker: the next scan writes them again)
      for (const key of dirty) unsaved.add(key);
      try {
        for (const key of [...unsaved]) {
          await ctx.user.save(key);
          unsaved.delete(key);
        }
        noteSuccess('save');
      } catch (e) {
        noteFailure('save', `Couldn't save the history. ${DETAILS}`, `Could not save the history: ${e.message}`);
      }
      // A new G.R.I.D. comes with a changed shop, so its history needs no check of its own.
      if (changed || dirty.has('progress') || dirty.has('pvpHistory')) ctx.bump();
    } finally {
      status.scanning = false;
    }
  }

  return { scan };
}
