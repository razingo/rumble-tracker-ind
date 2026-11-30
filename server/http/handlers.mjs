// API handlers that change the user's data. Each takes the parsed JSON body and returns [status, body]; error
// messages are shown to the player as they are. What an entry may hold is in rules.mjs, which a restore and a load
// are held to as well; here it is asked with the game data, so a save names only minis the game data knows.
import { cleanArmy, cleanPicks, isId, isSlug } from '../rules.mjs';
import { unitSlug } from '../userdata.mjs';
import { LIMITS } from '../../web/scripts/lib/limits.js';
import { APP_NAME } from '../../web/scripts/lib/constants.js';
import { newId } from '../../web/scripts/lib/ids.js';

// The page only sends these for accounts and units it shows, so they mean the page is out of date.
const STALE = [400, { error: 'The tracker could not save this. Reload the page and try again.' }];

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
export function addArmory(saved, file, slugs) {
  if (file?.format !== ARMORY_FORMAT || !Array.isArray(file.armies)) return null;
  const key = (a) => JSON.stringify([a.name, a.leader, a.minis, Object.entries(a.talents).sort()]);
  const have = new Set(saved.map(key));
  const armies = [...saved];
  let added = 0, duplicates = 0, full = 0;
  for (const raw of file.armies.slice(0, 10 * LIMITS.savedArmies)) {
    const army = cleanArmy({ ...raw, id: newId() }, slugs);
    if (have.has(key(army))) duplicates++;
    else if (armies.length >= LIMITS.savedArmies) full++;
    else {
      armies.push(army);
      have.add(key(army));
      added++;
    }
  }
  return { armies, added, duplicates, full };
}

export function createHandlers(ctx) {
  const u = () => ctx.user;
  /** The answer once `saved` (the write of what changed) is done. */
  const ok = async (saved, body = { ok: true }, bump = true) => {
    await saved;
    if (bump) ctx.bump();
    return [200, body];
  };

  /**
   * The minis a save may name: those the game data knows, and those the army has already (`had`: what is kept of it
   * now, as a saved army and as the army being edited). An army restored from a backup can hold a mini from a game
   * patch this PC's game data has not caught up with; the page can't add such a mini, but saving the army again, with
   * another name or one more tag, is not to take it out.
   */
  const minisFor = (...had) => {
    const carried = new Set(had.filter(Boolean).flatMap((a) => [a.leader, ...(Array.isArray(a.minis) ? a.minis : []),
      ...Object.keys(a.talents || {})]).filter(isSlug));
    return carried.size ? { has: (slug) => ctx.tables.slugs.has(slug) || carried.has(slug) } : ctx.tables.slugs;
  };
  /** An account's saved army of an ID, if there is one. */
  const savedArmy = (account, id) => (typeof id === 'string' && id ? (u().armies[account] || []).find((a) => a.id === id) : null);

  return {
    /** Names an account or assigns a mini to a unit ID: { kind: 'account'|'unit', id, value }. */
    async name({ kind, id, value }) {
      const v = typeof value === 'string' ? value.trim() : '';
      const names = u().names;
      if (!isId(id) || (kind !== 'unit' && kind !== 'account')) return STALE;
      if (kind === 'unit') {
        if (v && !ctx.tables.slugs.has(v)) return [400, { error: 'That mini is not in the game data.' }];
        const ids = new Set([...Object.keys(ctx.tables.builtinUnits), ...Object.keys(names.units)]);
        const takenBy = [...ids].find((other) => other !== id && unitSlug(ctx, other) === v);
        if (v && takenBy) return [409, { error: 'That mini is already assigned to another unit.', takenBy }];
        return ok(u().setUnitSlug(id, v));
      }
      if (v.length > LIMITS.accountName) return [400, { error: `An account name can be at most ${LIMITS.accountName} characters long.` }];
      return ok(u().setAccountName(id, v));
    },

    /** Talents the user picked for a unit: { account, unitId, picks: [0..2] }. */
    async talents({ account, unitId, picks }) {
      if (!isId(account) || !isId(unitId) || !Array.isArray(picks)) return STALE;
      const clean = cleanPicks(picks);
      return ok(u().setTalents(account, unitId, clean), { ok: true, picks: clean });
    },

    /** A leader's army slots: { account, unitId, slots: [{ type, tier, boost? }] }. */
    async army({ account, unitId, slots }) {
      const A = ctx.tables.rules.armySlots;
      const maxTier = A.tiers.length - 1;
      if (!isId(account) || !isId(unitId) || !Array.isArray(slots) || slots.length !== A.count) return STALE;
      const clean = slots.map((s, i) => ({
        type: i === A.leaderSlot ? 'Leader' : String(s?.type || '').slice(0, 40),
        tier: Math.max(0, Math.min(maxTier, Number.isInteger(s?.tier) ? s.tier : 0)),
        // Only the bottom-right slot can be a Boost slot.
        ...(i === A.boostSlot && s?.boost === true ? { boost: true } : {}),
      }));
      return ok(u().setArmySlots(account, unitId, clean), { ok: true, slots: clean });
    },

    /** Sets or clears a reward goal: { account, eventId, plan: { cost, label } | null }. */
    async plan({ account, eventId, plan }) {
      if (!isId(account) || typeof eventId !== 'string' || eventId.length > 80) return STALE;
      const clean = plan && Number.isInteger(plan.cost) && plan.cost > 0
        ? { cost: plan.cost, label: String(plan.label || 'your picks').slice(0, LIMITS.goalLabel), set: new Date().toISOString() }
        : null;
      return ok(u().setPlan(account, eventId, clean));
    },

    /** The army being edited: { account, draft }. No new revision, as the sending page already shows it. */
    async draft({ account, draft }) {
      if (!isId(account) || !draft || typeof draft !== 'object') return STALE;
      const minis = minisFor(u().drafts[account], savedArmy(account, draft.id));
      const clean = { ...cleanArmy(draft, minis, { keepEmptyId: true }), updated: new Date().toISOString() };
      return ok(u().setDraft(account, clean), { ok: true }, false);
    },

    /** All saved armies of an account: { account, armies }. The page saves and deletes them one by one instead. */
    async armies({ account, armies }) {
      if (!isId(account) || !Array.isArray(armies)) return STALE;
      if (armies.length > LIMITS.savedArmies) return [400, {
        error: `You can keep at most ${LIMITS.savedArmies} saved armies. Delete one first.` }];
      const clean = armies.map((a) => cleanArmy(a, minisFor(savedArmy(account, a?.id))));
      return ok(u().setArmies(account, clean), { ok: true, armies: clean });
    },

    /** Adds a saved army, or replaces the one with its ID: { account, army }. */
    async saveArmy({ account, army }) {
      if (!isId(account) || !army || typeof army !== 'object') return STALE;
      const clean = cleanArmy(army, minisFor(savedArmy(account, army.id), u().drafts[account]));
      const list = u().armies[account] || [];
      if (!list.some((a) => a.id === clean.id) && list.length >= LIMITS.savedArmies) return [400, {
        error: `You can keep at most ${LIMITS.savedArmies} saved armies. Delete one first.` }];
      return ok(u().saveArmy(account, clean), { ok: true, army: clean });
    },

    /** Deletes a saved army: { account, id }. One that is not there any more is no error. */
    async deleteArmy({ account, id }) {
      if (!isId(account) || typeof id !== 'string') return STALE;
      return ok(u().deleteArmy(account, id));
    },

    /** Adds the armies of an exported armory to an account's saved armies: { account, file }. */
    async importArmory({ account, file }) {
      if (!isId(account)) return STALE;
      const r = addArmory(u().armies[account] || [], file, ctx.tables.slugs);
      if (!r) return [400, { error: 'This file is not an Armory exported from the tracker.' }];
      return ok(u().setArmies(account, r.armies), { ok: true, added: r.added, duplicates: r.duplicates, full: r.full });
    },

    /**
     * The player's own result for an unexplained PvP change: { account, id, result: 'win' | 'loss' | null }. A page
     * from before the entries had IDs names it by its time, `t`.
     */
    async pvpResult({ account, id, t, result }) {
      if (!isId(account) || typeof (id ?? t) !== 'string') return STALE;
      if (!(await u().setPvpResult(account, id == null ? { t } : { id }, result ?? null))) {
        return [400, { error: 'Only changes marked as unexplained can be set by hand.' }];
      }
      return ok();
    },

    /**
     * Restores a backup file: { backup }. Answers what was restored, what was left out for what it holds, and of
     * what was restored the parts that lost some of what they held for an account (`incomplete`).
     */
    async restore({ backup }) {
      const r = await u().restore(backup);
      if (!r) return [400, { error: `This file is not a ${APP_NAME} backup.` }];
      ctx.bump();
      return [200, { ok: true, ...r, created: backup.created }];
    },
  };
}
