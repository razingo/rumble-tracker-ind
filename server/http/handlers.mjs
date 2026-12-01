// API handlers that change the user's data. Each takes the parsed JSON body and returns [status, body]; error
// messages are shown to the player as they are. What an entry may hold is in rules.mjs, which a restore and a load
// are held to as well. A mini the game data on this PC doesn't know yet stays in an army, whichever way it comes.
import { cleanArmy, cleanPlan, minisLeftOut, isId } from '../rules.mjs';
import { unitSlug, BACKUP_LABELS } from '../userdata.mjs';
import { isBackup, writeBeforeRestore } from '../backup.mjs';
import { tidySlots } from '../../web/scripts/lib/army-slots.js';
import { LIMITS } from '../../web/scripts/lib/limits.js';
import { APP_NAME } from '../../web/scripts/lib/constants.js';
import { newId } from '../../web/scripts/lib/ids.js';

// The page only sends these for accounts and units it shows, so they mean the page is out of date.
const STALE = [400, { error: 'The tracker could not save this. Close and open its window again, then try again.' }];

// An exported armory: one account's saved armies, to keep or share, and to import into any account.
const ARMORY_FORMAT = 'rumble-tracker-armory';

/** The file Export armory downloads: the armies without their IDs, which only matter inside one tracker. */
export function armoryFile(armies, now = new Date()) {
  return { format: ARMORY_FORMAT, version: 1, exported: now.toISOString(), armies: armies.map(({ id, ...a }) => a) };
}

/**
 * The saved armies with the armies of an exported armory added: cleaned, with new IDs, skipping ones already there
 * (same name, leader, minis and talents) and ones beyond the limit. Returns { armies, added, duplicates, full }, or
 * null when `file` isn't an exported armory.
 */
export function addArmory(saved, file) {
  if (file?.format !== ARMORY_FORMAT || !Array.isArray(file.armies)) return null;
  const key = (a) => JSON.stringify([a.name, a.leader, a.minis, Object.entries(a.talents).sort()]);
  const have = new Set(saved.map(key));
  const armies = [...saved];
  let added = 0, duplicates = 0, full = 0, leftOut = 0;
  for (const raw of file.armies.slice(0, 10 * LIMITS.savedArmies)) {
    const army = cleanArmy({ ...raw, id: newId() });
    if (have.has(key(army))) duplicates++;
    else if (armies.length >= LIMITS.savedArmies) full++;
    else {
      armies.push(army);
      have.add(key(army));
      added++;
      leftOut += minisLeftOut(raw); // (of the armies added: one left out keeps nothing to tell of)
    }
  }
  return { armies, added, duplicates, full, leftOut };
}

export function createHandlers(ctx) {
  const u = () => ctx.user;
  /** The answer once `saved` (the write of what changed) is done. */
  const ok = async (saved, body = { ok: true }, bump = true) => {
    await saved;
    if (bump) ctx.bump();
    return [200, body];
  };



  return {
    /** Names an account or assigns a mini to a unit ID: { kind: 'account'|'unit', id, value }. */
    async name({ kind, id, value }) {
      const v = typeof value === 'string' ? value.trim() : '';
      const names = u().names;
      if (!isId(id) || (kind !== 'unit' && kind !== 'account')) return STALE;
      if (kind === 'unit') {
        if (v && !ctx.tables.slugs.has(v)) return [400, { error: 'That mini isn\'t in the tracker\'s game data yet.' }];
        const ids = new Set([...Object.keys(ctx.tables.builtinUnits), ...Object.keys(names.units)]);
        const takenBy = [...ids].find((other) => other !== id && unitSlug(ctx, other) === v);
        if (v && takenBy) return [409, { error: 'Another mini in your collection already has that name.', takenBy }];
        return ok(u().setUnitSlug(id, v));
      }
      if (v.length > LIMITS.accountName) return [400, { error: `An account name can be at most ${LIMITS.accountName} characters long.` }];
      return ok(u().setAccountName(id, v));
    },

    /** Talents the user picked for a unit: { account, unitId, picks: [0..2] }. */
    async talents({ account, unitId, picks }) {
      if (!isId(account) || !isId(unitId) || !Array.isArray(picks)) return STALE;
      // (cleaned and kept by the store, which says what it kept)
      return [200, { ok: true, picks: await u().setTalents(account, unitId, picks) }];
    },

    /** A leader's army slots: { account, unitId, slots: [{ type, tier, boost? }] }. */
    async army({ account, unitId, slots }) {
      const A = ctx.tables.rules.armySlots;
      if (!isId(account) || !isId(unitId) || !Array.isArray(slots) || slots.length !== A.count) return STALE;
      // tidied by the rule the page draws them by (lib/army-slots.js): a slot that breaks it is put right, not refused
      const slug = unitSlug(ctx, unitId);
      const mini = slug ? ctx.tables.minis.find((m) => m.slug === slug) : null;
      const clean = tidySlots(slots, mini, A).map(({ boost, ...s }) => (boost ? { ...s, boost } : s));
      return ok(u().setArmySlots(account, unitId, clean), { ok: true, slots: clean });
    },

    /** Sets or clears a reward goal: { account, eventId, plan: { cost, label } | null }. */
    async plan({ account, eventId, plan }) {
      if (!isId(account) || typeof eventId !== 'string' || eventId.length > 80) return STALE;
      const goal = cleanPlan(plan); // (what a goal is: rules.mjs)
      const clean = goal ? { ...goal, set: new Date().toISOString() } : null;
      return ok(u().setPlan(account, eventId, clean));
    },

    /** The army being edited: { account, draft }. No new revision, as the sending page already shows it. */
    async draft({ account, draft }) {
      if (!isId(account) || !draft || typeof draft !== 'object') return STALE;
      return ok(u().setDraft(account, { ...draft, updated: new Date().toISOString() }), { ok: true }, false);
    },

    /** All saved armies of an account: { account, armies }. The page saves and deletes them one by one instead. */
    async armies({ account, armies }) {
      if (!isId(account) || !Array.isArray(armies)) return STALE;
      // (the store cleans them and keeps the limit: a list over it is refused with the reason)
      const kept = await u().setArmies(account, armies);
      ctx.bump();
      return [200, { ok: true, armies: kept }];
    },

    /** Adds a saved army, or replaces the one with its ID: { account, army }. */
    async saveArmy({ account, army }) {
      if (!isId(account) || !army || typeof army !== 'object') return STALE;
      const kept = await u().saveArmy(account, army);
      ctx.bump();
      return [200, { ok: true, army: kept }];
    },

    /** Deletes a saved army: { account, id }. One that is not there any more is no error. */
    async deleteArmy({ account, id }) {
      if (!isId(account) || typeof id !== 'string') return STALE;
      return ok(u().deleteArmy(account, id));
    },

    /** Adds the armies of an exported armory to an account's saved armies: { account, file }. */
    async importArmory({ account, file }) {
      if (!isId(account)) return STALE;
      const r = addArmory(u().armies[account] || [], file);
      if (!r) return [400, { error: 'This file is not an Armory exported from the tracker.' }];
      return ok(u().setArmies(account, r.armies), { ok: true, added: r.added, duplicates: r.duplicates, full: r.full,
        leftOut: r.leftOut });
    },

    /**
     * The player's own result for an unexplained PvP change: { account, id, result: 'win' | 'loss' | null }.
     */
    async pvpResult({ account, id, result }) {
      if (!isId(account) || typeof id !== 'string') return STALE;
      if (!(await u().setPvpResult(account, id, result ?? null))) {
        return [400, { error: 'Only changes marked as unexplained can be set by hand.' }];
      }
      return ok();
    },

    /**
     * Restores a backup file: { backup }. Answers what was restored, what was left out for what it holds, and of
     * what was restored the parts that lost some of what they held for an account (`incomplete`). What the player
     * had is kept first, so Undo restore can put it back.
     */
    async restore({ backup }) {
      if (!isBackup(backup)) return [400, { error: `This file is not a ${APP_NAME} backup.` }];
      await writeBeforeRestore(ctx.paths.BACKUPS, u().backupFiles());
      const r = await u().restore(backup);
      ctx.bump();
      // (settings that changed set off what a change in Settings does: a check that also forgets a version found)
      if (r.restored.includes('settings')) ctx.appUpdate.check();
      // (what each part is called, for the page to say what was restored)
      return [200, { ok: true, ...r, labels: BACKUP_LABELS, created: backup.created }];
    },
  };
}
