// API handlers that change the user's data. Each takes the parsed JSON body and returns [status, body]; error
// messages are shown to the player as they are. What an entry may hold is in rules.mjs, which a restore and a load
// are held to as well. A mini the game data on this PC doesn't know yet stays in an army, whichever way it comes.
import { cleanPlan, isId, isEventId } from '../rules.mjs';
import { addArmory, armoryTooNew } from './armory.mjs';
import { unitSlug, BACKUP_LABELS, NEWER_BACKUP, restorable } from '../userdata.mjs';
import { isBackup, writeBeforeRestore, readBeforeRestore } from '../backup.mjs';
import { SCHEMA } from '../migrations.mjs';
import playerFiles from '../../desktop/launcher/player-files.cjs';
import { tidySlots } from '../../web/scripts/lib/army-slots.js';
import { LIMITS, tidyText, charsOf } from '../../web/scripts/lib/limits.js';
import { APP_NAME } from '../../web/scripts/lib/constants.js';
import { NOT_IN_DATA } from '../../web/scripts/lib/format.js';

// The page only sends these for accounts and units it shows, so they mean the page is out of date.
const STALE = [400, { error: 'The tracker could not save this. Close and open its window again, then try again.', code: 'stale' }];

export function createHandlers(ctx) {
  const u = () => ctx.user;
  // (an account the save has: the page shows no other, and an entry for one would be kept for nothing)
  const known = (account) => isId(account) && ctx.accounts.has(account);
  // (a restore that runs is `ctx.restoring`, a promise that quitting waits for: lifecycle.mjs)
  // (a save tells the page that what it shows changed: the store does it, userdata.mjs save)
  /** The answer once `saved` (the write of what changed) is done. */
  const ok = async (saved, body = { ok: true }) => {
    await saved;
    return [200, body];
  };

  /** The answer of a change, or a 409 with the kept copy when it was made on an older one (changedMeanwhile). */
  const changes = async (fn) => {
    try {
      return [200, await fn()];
    } catch (e) {
      if (e.code !== 'changed') throw e;
      return [409, { error: e.message, code: e.code, ...(e.army ? { army: e.army } : {}), ...('draft' in e ? { draft: e.draft } : {}) }];
    }
  };

  const api = {
    /** Names an account or assigns a mini to a unit ID: { kind: 'account'|'unit', id, value }. */
    async name({ kind, id, value }) {
      const v = typeof value === 'string' ? value.trim() : '';
      const names = u().names;
      if (!isId(id) || (kind !== 'unit' && kind !== 'account') || (kind === 'account' && !known(id))) return STALE;
      if (kind === 'unit') {
        if (v && !ctx.tables.slugs.has(v)) return [400, { error: `That mini ${NOT_IN_DATA}.` }];
        const ids = new Set([...Object.keys(ctx.tables.builtinUnits), ...Object.keys(names.units)]);
        const takenBy = [...ids].find((other) => other !== id && unitSlug(ctx, other) === v);
        if (v && takenBy) return [409, { error: 'Another mini in your collection already has that name.', takenBy }];
        return ok(u().setUnitSlug(id, v));
      }
      const name = tidyText(value);
      if (!name && typeof value === 'string' && value.length) return [400, { error: 'An account name needs more than spaces.' }];
      if (charsOf(name).length > LIMITS.accountName) {
        return [400, { error: `An account name can be at most ${LIMITS.accountName} characters long.` }];
      }
      const mine = name.toLowerCase();
      if (mine && Object.entries(names.accounts).some(([other, n]) => other !== id && n.toLowerCase() === mine)) {
        return [409, { error: 'That name is used by another account.' }];
      }
      return ok(u().setAccountName(id, name));
    },

    /** Talents the user picked for a unit: { account, unitId, picks: [0..2] }. */
    async talents({ account, unitId, picks }) {
      if (!known(account) || !isId(unitId) || !Array.isArray(picks)) return STALE;
      // (cleaned and kept by the store, which says what it kept)
      return [200, { ok: true, picks: await u().setTalents(account, unitId, picks) }];
    },

    /** A leader's army slots: { account, unitId, slots: [{ type, tier, boost? }] }. */
    async army({ account, unitId, slots }) {
      const A = ctx.tables.rules.armySlots;
      if (!known(account) || !isId(unitId) || !Array.isArray(slots) || slots.length !== A.count) return STALE;
      // tidied by the rule the page draws them by (lib/army-slots.js): a slot that breaks it is put right, not refused
      const slug = unitSlug(ctx, unitId);
      const mini = slug ? ctx.tables.minis.find((m) => m.slug === slug) : null;
      const clean = tidySlots(slots, mini, A).map(({ boost, ...s }) => (boost ? { ...s, boost } : s));
      // (what the store kept is what is answered: it holds the slots to its own rule)
      return [200, { ok: true, slots: await u().setArmySlots(account, unitId, clean) }];
    },

    /** Sets or clears a reward goal: { account, eventId, plan: { cost, label } | null }. */
    async plan({ account, eventId, plan }) {
      if (!known(account) || !isEventId(eventId)) return STALE;
      if (Array.isArray(plan?.picks) && plan.picks.length > LIMITS.goalPicks) {
        return [400, { error: `A goal can have at most ${LIMITS.goalPicks} rewards.` }];
      }
      const goal = cleanPlan(plan); // (what a goal is: rules.mjs)
      const clean = goal ? { ...goal, set: new Date().toISOString() } : null;
      // (a goal is for an event the game data has: any other would stay for ever, as nothing says when that event is
      // over. Without the events read, none can be told apart, so none is set; clearing a goal is open to any.)
      const events = ctx.tables.events?.events;
      if (clean && !(Array.isArray(events) && events.length)) {
        return [400, { error: 'The game data has no events yet, so no goal can be set. Try again once it is read.' }];
      }
      if (clean && !events.some((e) => e.id === eventId)) {
        return [400, { error: 'That event is not in the game data, so no goal can be set for it.' }];
      }
      return ok(u().setPlan(account, eventId, clean));
    },

    /**
     * The army being edited: { account, draft, base }, `base` being the draft revision the page made it on. Answers the
     * new revision, or a 409 with the draft kept when another window saved one since. (It moves no revision of the
     * state: the sending page already shows it, and other windows ask for it by its own revision.)
     */
    async draft({ account, draft, base }) {
      if (!known(account) || !draft || typeof draft !== 'object') return STALE;
      return changes(async () => ({ ok: true,
        draftRev: await u().setDraft(account, { ...draft, updated: new Date().toISOString() }, base) }));
    },

    /** All saved armies of an account: { account, armies }. The page saves and deletes them one by one instead. */
    async armies({ account, armies }) {
      if (!known(account) || !Array.isArray(armies)) return STALE;
      // (the store cleans them and keeps the limit: a list over it is refused with the reason)
      const kept = await u().setArmies(account, armies);
      return [200, { ok: true, armies: kept }];
    },

    /**
     * Adds a saved army, or replaces the one with its ID: { account, army, base }. With `base`, the revision the page
     * opened it at, a saved army changed since is not saved over: a 409 answers the copy that is kept.
     */
    async saveArmy({ account, army, base }) {
      if (!known(account) || !army || typeof army !== 'object' || Array.isArray(army)) return STALE;
      return changes(async () => ({ ok: true, army: await u().saveArmy(account, army, base) }));
    },

    /** Changes the name, description or tags of a saved army, as an Armory card does: { account, id, change }. */
    async changeArmy({ account, id, change }) {
      if (!known(account) || typeof id !== 'string' || !id || !change || typeof change !== 'object') return STALE;
      return [200, { ok: true, army: await u().changeArmy(account, id, change) }];
    },

    /** Deletes a saved army: { account, id }. One that is not there any more is no error. */
    async deleteArmy({ account, id }) {
      if (!known(account) || typeof id !== 'string' || !id) return STALE;
      return ok(u().deleteArmy(account, id));
    },

    /** Adds the armies of an exported armory to an account's saved armies: { account, file }. */
    async importArmory({ account, file }) {
      if (!known(account)) return STALE;
      if (armoryTooNew(file)) return [400, { error: 'This file is from a newer tracker. Update the tracker and try again.' }];
      const r = addArmory(u().armies[account] || [], file);
      if (!r) return [400, { error: 'This file is not an Armory exported from the tracker.' }];
      const told = { ok: true, added: r.added, duplicates: r.duplicates, full: r.full, noLeader: r.noLeader,
        leftOut: r.leftOut };
      // (nothing added, as when the saved armies are full: nothing is written, and the page says how many did not fit)
      if (!r.added) return [200, told];
      return ok(u().setArmies(account, r.armies), told);
    },

    /**
     * The player's own result for an unexplained PvP change: { account, id, result: 'win' | 'loss' | null }.
     */
    async pvpResult({ account, id, result }) {
      if (!known(account) || typeof id !== 'string') return STALE;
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
    restore({ backup }) {
      return api.restoreFrom(async () => backup);
    },

    /**
     * Restores the backup `load()` resolves to (a file it reads, or what the page sent), as restore. Nothing else
     * saves while it runs, and the file is read once it is the only one: what reading it throws with a status (gone,
     * damaged, locked: backup.mjs loadBackupFile) is the answer. A backup that would restore nothing, or one a newer
     * tracker wrote, is refused before anything is kept or changed.
     */
    async restoreFrom(load) {
      // (a second restore while one runs would keep the data the first one brought as the copy to go back to)
      if (ctx.restoring) return [409, { error: 'A restore is already running. Wait for it to finish.' }];
      let finished;
      ctx.restoring = new Promise((done) => { finished = done; });
      try {
        let backup;
        try {
          backup = await load();
        } catch (e) {
          if (e.status) return [e.status, { error: e.message }];
          throw e;
        }
        if (!isBackup(backup)) return [400, { error: `This file is not a ${APP_NAME} backup.` }];
        if (playerFiles.schemaOf(backup.schema) > SCHEMA) return [400, { error: NEWER_BACKUP }];
        if (!restorable(backup)) return [400, { error: 'This backup holds nothing the tracker could restore.' }];
        await writeBeforeRestore(ctx.paths.BACKUPS, u().backupFiles());
        let r;
        try {
          r = await u().restore(backup);
        } catch (e) {
          // (a file that could not be saved part-way: what was kept is put back, so the files and the page agree)
          const kept = await readBeforeRestore(ctx.paths.BACKUPS);
          if (kept) await u().restore(kept).catch(() => {});
          throw e;
        }
        // (settings that changed set off what a change in Settings does: a check that also forgets a version found)
        if (r.restored.includes('settings')) ctx.appUpdate.check();
        ctx.dataDamaged = false; // (what was damaged is replaced: automatic backups go on, lifecycle.mjs)
        ctx.restores = (ctx.restores || 0) + 1; // (every window drops its draft: web/scripts/army-draft.js adopt)
        // (what each part is called, for the page to say what was restored)
        return [200, { ok: true, ...r, labels: BACKUP_LABELS, created: backup.created }];
      } finally {
        ctx.restoring = null;
        finished();
      }
    },
  };
  return api;
}
