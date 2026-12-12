// The user's own files in the data folder: what they entered, and history the save can't give back. Everything that
// changes them goes through the object loadUserData returns, so there is one place that knows what changed. The rest
// of the server reads its parts (user.armies, user.talents, ...) and leaves them as they are.
import path from 'node:path';
import { mkdir, readdir } from 'node:fs/promises';
import { readJson, writeJson, isRecord, keepCopy, renameRetry } from './store.mjs';
import { buildBackup, restoreBackup, replaceContents } from './backup.mjs';
import { SCHEMA, migrate, giveIds } from './migrations.mjs';
import { cleanSettings, othersOf } from './notifications/notify.mjs';
import { manualResult } from './game/pvp.mjs';
import { cleanArmy, cleanDraft, revOf, draftRevOf, cleanPicks, cleanSlots, cleanPlan, cleanAccountName, isSlug, correctFiles,
  trimHistory, rightReading, rightGrid } from './rules.mjs';
import { recordProgress, logGrid, recordPvp } from './scan/history.mjs';
import playerFiles from '../desktop/launcher/player-files.cjs';
import { CLOSE_CHOICES } from '../web/scripts/lib/constants.js';
import { LIMITS } from '../web/scripts/lib/limits.js';
import { newId } from '../web/scripts/lib/ids.js';

/** The answer to a change that would keep more saved armies than an account may have (a request's 400). */
const tooManyArmies = () => Object.assign(new Error(`You can keep at most ${LIMITS.savedArmies} saved armies. Delete one `
  + 'first.'), { status: 400 });
/**
 * The answer to a save made on an older copy than the one kept (another window changed it meanwhile): a request's 409,
 * with the copy that is kept (`more`: { army } or { draft }), for the page to take up or ask about.
 */
export const changedMeanwhile = (more) => Object.assign(new Error('This was changed in another window meanwhile.'),
  { status: 409, code: 'changed', ...more });
// What an Armory card changes of a saved army (changeArmy): the rest is the Army tab's.
const CARD_FIELDS = ['name', 'description', 'tags'];

// The data folder's files, by property (desktop/launcher/player-files.cjs; docs/DATA-FORMAT.md has what each holds)
const { schemaOf } = playerFiles; // (the version a note or a backup names: a whole number from 1, else 1)
const FILES = Object.fromEntries(playerFiles.FILES.map((f) => [f.prop, f.file]));

// Backup key to property. Backups hold everything the player entered and the history the save can't give back; the
// scan snapshots in state/ are left out, as the next scan rebuilds them.
const BACKUP_KEYS = Object.fromEntries(playerFiles.FILES.filter((f) => f.key).map((f) => [f.key, f.prop]));
/** What a restore calls each part of a backup, by backup key. */
export const BACKUP_LABELS = Object.fromEntries(playerFiles.FILES.filter((f) => f.key).map((f) => [f.key, f.label]));

// (a part that is not there is filled in when read; one that is something else makes the file a damaged one)
const parts = (kinds) => (v) => isRecord(v) && Object.entries(kinds).every(([k, ok]) => v[k] === undefined || ok(v[k]));
// What a file holds when it is more than an object with named parts, by property.
const SHAPES = {
  names: parts({ accounts: isRecord, units: isRecord }),
  sentLog: parts({ sent: isRecord, log: Array.isArray, pending: Array.isArray }),
};
/** Whether `value` is what a backup may hold under `key`: a restore leaves out a part that is something else. */
export const backupShape = (key, value) => (SHAPES[BACKUP_KEYS[key]] || isRecord)(value);
/** Whether a backup holds anything a restore would take: a part it knows that holds what that part may. */
export const restorable = (backup) => Object.keys(BACKUP_KEYS).some((key) => backup?.data?.[key] !== undefined
  && isRecord(backup.data[key]) && backupShape(key, backup.data[key]));

// What the files that are kept by account hold for each one. A file may be whole and still hold something else for
// an account (one changed by hand, or a backup of such a file): that account's part is dropped, the others stay.
// Of a list, only the entries that are something else are dropped, and the rest of the list stays.
const BY_ACCOUNT = {
  talents: { part: isRecord }, army: { part: isRecord }, drafts: { part: isRecord }, plans: { part: isRecord },
  armies: { part: Array.isArray, entry: isRecord },
  gridHistory: { part: Array.isArray, entry: (g) => isRecord(g) && Array.isArray(g.items) },
  pvpHistory: { part: Array.isArray, entry: isRecord },
  // (its list is its days; one that is missing is an empty one)
  progress: { part: (p) => isRecord(p) && (p.first == null || isRecord(p.first)) && (p.days == null || Array.isArray(p.days)),
    entry: isRecord, list: 'days' },
};
/**
 * Drops from `files` ({ property: contents }) what the accounts' parts hold that is something else: a whole part, or
 * the entries of its list. Returns [[property, account, the number of entries dropped (null: the whole part)]].
 */
function dropBadParts(files) {
  const dropped = [];
  for (const [prop, { part: ok, entry, list }] of Object.entries(BY_ACCOUNT)) {
    for (const [account, part] of Object.entries(files[prop] || {})) {
      if (!ok(part)) {
        delete files[prop][account];
        dropped.push([prop, account, null]);
        continue;
      }
      if (!entry) continue;
      if (list) part[list] ??= [];
      const entries = list ? part[list] : part;
      const good = entries.filter(entry);
      if (good.length === entries.length) continue;
      dropped.push([prop, account, entries.length - good.length]);
      if (list) part[list] = good; else files[prop][account] = good;
    }
  }
  return dropped;
}

/** Whether `v` is a choice for what closing the window does. */
export const isCloseChoice = (v) => typeof v === 'string' && Object.hasOwn(CLOSE_CHOICES, v);

/**
 * App settings with unknown or missing values replaced by the defaults. A setting this tracker doesn't know (one a
 * newer tracker added) stays as it is.
 */
export const cleanAppSettings = (s) => ({
  ...othersOf(s, ['closeWindow', 'checkUpdates']),
  closeWindow: isCloseChoice(s?.closeWindow) ? s.closeWindow : 'ask',
  checkUpdates: s?.checkUpdates !== false, // whether GitHub is asked for the latest version (update/tracker-update.mjs)
});

/** A short form of an account's ID, where it isn't named (reports keep no names). */
const shortAccount = (id) => `…${String(id).slice(16, 24)}`;
/** The name the user gave an account, else a short form of its ID. */
export const accountLabel = (ctx, id) => ctx.user.names.accounts[id] || `Account ${shortAccount(id)}`;

/** What the rulebook is told of the game for correcting the files: the army slot layout, when the tables are there. */
const layoutOf = (ctx) => ({ armySlots: ctx.tables?.rules?.armySlots || null });
/** The mini a unit ID stands for: the user's assignment, else the game data's, else null. */
export const unitSlug = (ctx, id) => ctx.user.names.units[id] || ctx.tables.builtinUnits[id] || null;

// The note of the version of what the files hold: { schema } (migrations.mjs).
const SCHEMA_FILE = 'schema.json';
// The files whose saving doesn't change what the page shows (see save)
const UNSEEN = new Set(['drafts', 'sentLog']);
// The long history files nobody edits by hand, written without spaces and line breaks (store.mjs writeJson)
const COMPACT = new Set(['progress', 'pvpHistory', 'gridHistory']);
/** The answer to a backup a newer tracker wrote (a request's 400). */
export const NEWER_BACKUP = 'This backup is from a newer version of the tracker. Update the tracker first.';

/**
 * Loads every file (missing ones start empty) and brings data of an older version up to date. `schema` and `steps`
 * are the version and the steps to it, for tests.
 */
export async function loadUserData(ctx, { schema = SCHEMA, steps } = {}) {
  const dir = ctx.paths.DATA;
  const read = (key, fallback) => ctx.readUserJson(path.join(dir, FILES[key]), fallback, SHAPES[key]);
  // The version first: data a newer tracker wrote is not put right by this one's rules, which may not know it all.
  const schemaFile = path.join(dir, SCHEMA_FILE);
  const noted = await readJson(schemaFile, null).catch(() => null);
  const from = schemaOf(noted?.schema);
  const newer = from > schema;
  const changes = new Map(); // property -> the number of changes started to it (see change)
  const notified = await read('sentLog', null); // (its missing parts are filled in below)
  const u = {
    names: await read('names', { accounts: {}, units: {} }),
    talents: await read('talents', {}),
    army: await read('army', {}),
    armies: await read('armies', {}),
    drafts: await read('drafts', {}),
    gridHistory: await read('gridHistory', {}),
    pvpHistory: await read('pvpHistory', {}),
    progress: await read('progress', {}),
    notifySettings: cleanSettings(await read('notifySettings', {})),
    appSettings: cleanAppSettings(await read('appSettings', {})),
    plans: await read('plans', {}),
    sentLog: { sent: {}, log: [], pending: [], ...notified },
    notifyBaseline: !notified, // first run: record what is already due without notifying
    /**
     * Saves one file. Writes to the same file are queued. Once it is saved, the page is
     * told that what it shows changed (the revision moves), so no change can forget to: but not for the army being
     * edited, saved as it is typed, which a redraw would take from under the player's hands, nor for the notifications
     * sent, which the page doesn't show.
     */
    async save(key) {
      await writeJson(path.join(dir, FILES[key]), u[key], { compact: COMPACT.has(key) });
      if (!UNSEEN.has(key)) ctx.bump?.();
    },
    /**
     * Makes a change the player asked for to one file with `fn()` and saves it, resolving to what fn returned. When the
     * file can't be written, what was changed goes back to what it was (unless another change came after it), so the
     * page doesn't show what the file doesn't hold, and the error is thrown.
     */
    async change(key, fn) {
      const before = structuredClone(u[key]);
      const mine = (changes.get(key) || 0) + 1;
      changes.set(key, mine);
      const out = await fn();
      try {
        await u.save(key);
      } catch (e) {
        if (changes.get(key) === mine) replaceContents(u[key], before);
        throw e;
      }
      return out;
    },

    // What the player enters. Each keeps of what it is given what the rules keep (rules.mjs), and saves its file:
    // nothing gets into the files that a load would have to put right. The handlers (http/handlers.mjs) have asked
    // the game data before, and say so to the page when a request can't be taken.
    /** Names an account; an empty name takes the name away. */
    setAccountName(id, name) {
      return u.change('names', () => {
        const kept = cleanAccountName(name);
        if (kept) u.names.accounts[id] = kept;
        else delete u.names.accounts[id];
      });
    },
    /** Assigns a mini to a unit ID; an empty slug takes the assignment away. */
    setUnitSlug(id, slug) {
      return u.change('names', () => {
        if (isSlug(slug)) u.names.units[id] = slug;
        else delete u.names.units[id];
      });
    },
    /** Keeps the talents picked for a unit, as the rulebook keeps them, and resolves to what was kept. */
    setTalents(account, unitId, picks) {
      return u.change('talents', () => {
        const kept = cleanPicks(picks);
        (u.talents[account] ??= {})[unitId] = kept;
        return kept;
      });
    },
    /** Keeps a unit's army slots, as the rulebook keeps them, and resolves to what was kept. */
    setArmySlots(account, unitId, slots) {
      return u.change('army', () => {
        const kept = cleanSlots(slots, ctx.tables?.rules?.armySlots);
        (u.army[account] ??= {})[unitId] = kept;
        return kept;
      });
    },
    /** Sets a reward goal, or clears it with null. */
    setPlan(account, eventId, plan) {
      return u.change('plans', () => {
        const mine = (u.plans[account] ??= {});
        const kept = cleanPlan(plan);
        if (kept) mine[eventId] = kept;
        else delete mine[eventId];
      });
    },
    /** Drops the reward goals over(eventId, goal) says are over. */
    dropPlans(over) {
      let dropped = 0;
      for (const mine of Object.values(u.plans)) {
        for (const [eventId, goal] of Object.entries(mine)) if (over(eventId, goal)) {
          delete mine[eventId];
          dropped++;
        }
      }
      return dropped ? u.save('plans') : null;
    },
    /**
     * Keeps the army being edited, moving its revision; resolves to the new revision. `base`, when given, is the
     * revision the page made it on: another one (another window saved one since) is refused (changedMeanwhile).
     */
    async setDraft(account, draft, base) {
      const at = draftRevOf(u.drafts[account]);
      if (Number.isInteger(base) && base !== at) throw changedMeanwhile({ draft: u.drafts[account] ?? null });
      u.drafts[account] = { ...cleanDraft(draft), draftRev: at + 1 };
      await u.save('drafts');
      return at + 1;
    },
    // Saved armies. What a saved army may be is the rulebook's (rules.mjs, cleanArmy), and how many an account keeps is
    // asked here, whichever way armies come in: a change that would keep more than LIMITS.savedArmies is refused
    // (tooManyArmies). A restored backup is taken as it is (backup.mjs): it never loses an army.
    /**
     * Adds a saved army, or puts it in the place of the one with its ID; resolves to the army as it is kept. Each save
     * moves its revision. `base`, when given, is the revision the page opened it at: a saved army that has another
     * one (it was changed since) is not saved over (changedMeanwhile).
     */
    async saveArmy(account, army, base) {
      const kept = cleanArmy(army);
      const list = u.armies[account] || [];
      const at = list.findIndex((a) => a.id === kept.id);
      if (at < 0 && list.length >= LIMITS.savedArmies) throw tooManyArmies();
      return u.change('armies', () => {
        const mine = (u.armies[account] ??= []);
        const i = mine.findIndex((a) => a.id === kept.id);
        if (i >= 0 && Number.isInteger(base) && revOf(mine[i]) !== base) throw changedMeanwhile({ army: mine[i] });
        kept.rev = i >= 0 ? revOf(mine[i]) + 1 : 1;
        if (i >= 0) mine[i] = kept;
        else mine.push(kept);
        return kept;
      });
    },
    /**
     * Changes the name, description or tags of a saved army (an Armory card's edit) in the copy that is kept, so that
     * edits of other fields, from another window or made just before, stay; resolves to the army as it is kept.
     */
    changeArmy(account, id, change) {
      return u.change('armies', () => {
        const mine = u.armies[account] || [];
        const i = mine.findIndex((a) => a.id === id);
        if (i < 0) throw Object.assign(new Error('This army is not in the Armory any more.'), { status: 400 });
        const fields = Object.fromEntries(CARD_FIELDS.filter((k) => k in change).map((k) => [k, change[k]]));
        mine[i] = { ...cleanArmy({ ...mine[i], ...fields }), rev: revOf(mine[i]) + 1 };
        return mine[i];
      });
    },
    deleteArmy(account, id) {
      return u.change('armies', () => {
        u.armies[account] = (u.armies[account] || []).filter((a) => a.id !== id);
      });
    },
    /**
     * Replaces all saved armies of an account; resolves to them as they are kept. Two with the same ID (an edited file
     * or backup) can't both be kept: the later one gets a new ID.
     */
    async setArmies(account, armies) {
      const kept = uniqueIds((Array.isArray(armies) ? armies : []).map((a) => cleanArmy(a)));
      // (an account that has more already, from a restored backup, keeps them: only more than it has is refused)
      if (kept.length > Math.max(LIMITS.savedArmies, (u.armies[account] || []).length)) throw tooManyArmies();
      return u.change('armies', () => {
        u.armies[account] = kept;
        return kept;
      });
    },
    /** The player's own result for an unexplained PvP entry, named by its id. False when not allowed. */
    async setPvpResult(account, id, result) {
      const entry = (u.pvpHistory[account] || []).find((e) => e.id === id);
      if (!manualResult(entry, result)) return false;
      // (when the player set it; the rest of an entry never changes)
      if (result) entry.manualAt = new Date().toISOString();
      else delete entry.manualAt;
      await u.save('pvpHistory');
      return true;
    },
    setNotifySettings(settings) {
      return u.change('notifySettings', () => replaceContents(u.notifySettings, cleanSettings(settings)));
    },
    /**
     * Changes the app settings `patch` names, in one write; a value that is no choice for one gives the default
     * (cleanAppSettings).
     */
    setAppSettings(patch) {
      return u.change('appSettings', () => replaceContents(u.appSettings, cleanAppSettings({ ...u.appSettings, ...patch })));
    },
    setAppSetting: (key, value) => u.setAppSettings({ [key]: value }),
    /** The accounts something is kept for in the player's files. */
    accountsKept() {
      const ids = new Set(Object.keys(u.names.accounts));
      for (const prop of Object.keys(BY_ACCOUNT)) for (const id of Object.keys(u[prop] || {})) ids.add(id);
      return [...ids];
    },
    /**
     * Removes everything kept for an account (one the save no longer has): its name, talents, army slots, saved
     * armies, the army being edited, goals and history, and the notification settings' choice of it. Resolves with
     * the properties that changed. The scan's file of it (state/) is the caller's.
     */
    async removeAccount(id) {
      const changed = [];
      if (id in u.names.accounts) {
        delete u.names.accounts[id];
        changed.push('names');
      }
      for (const prop of Object.keys(BY_ACCOUNT)) if (u[prop] && id in u[prop]) {
        delete u[prop][id];
        changed.push(prop);
      }
      if (u.notifySettings.account === id) {
        u.notifySettings.account = null;
        changed.push('notifySettings');
      }
      for (const prop of changed) await u.save(prop);
      return changed;
    },

    // What scans add. Each returns whether it changed something; the scanner saves the files once per scan (save).
    /** The day's progress sample from a snapshot (scan/history.mjs); 'progress' is then to be saved. */
    recordProgress: (account, snap, now, rules) => recordProgress(u.progress, account, snap, now, rules),
    /** A G.R.I.D. when it is a new one; 'gridHistory' is then to be saved. */
    recordGrid: (account, grid, now) => logGrid(u.gridHistory, account, grid, now),
    /** A PvP reading when it differs from the last one in `acc`; 'pvpHistory' is then to be saved. */
    recordPvp: (account, acc, cur, now, vpRules) => recordPvp(u.pvpHistory, account, acc, cur, now, vpRules),
    /** Takes over a PvP log kept elsewhere by an earlier tracker, unless the account has one here. */
    adoptPvpLog(account, log) {
      // (one that is not a list of readings as the tracker writes them is no log: it is left where it is)
      if (u.pvpHistory[account] || !Array.isArray(log) || !log.length || !log.every(rightReading)) return false;
      u.pvpHistory[account] = log;
      giveIds({ [account]: log });
      return true;
    },

    /**
     * Restores a backup file and saves what it restored. Resolves with { restored, leftOut, incomplete, corrected }:
     * the backup keys restored, those left out for what they hold, and of the restored ones those that lost some of
     * what they held for an account, and those some of whose entries were put right. Null when this isn't a backup.
     */
    async restore(backup) {
      if (schemaOf(backup?.schema) > schema) throw Object.assign(new Error(NEWER_BACKUP), { status: 400 });
      const leftOut = [];
      const draftRevs = Object.fromEntries(Object.entries(u.drafts).map(([account, d]) => [account, draftRevOf(d)]));
      const restored = restoreBackup(u.backupFiles(), backup, backupShape, leftOut);
      if (!restored) return null;
      // (notifications held back for later were for the data that was there: they would say what is no longer true)
      if (u.sentLog.pending.length) {
        u.sentLog.pending = [];
        await u.save('sentLog');
      }
      const { dropped, corrected } = u.repair();
      // (a backup from an older tracker; its steps leave alone what is already up to date)
      const migrated = schemaOf(backup.schema) < schema ? migrate(u, schemaOf(backup.schema), steps) : [];
      // (every draft gets a revision newer than any a window has, so none saves an older one over it)
      for (const [account, d] of Object.entries(u.drafts)) {
        if (isRecord(d)) d.draftRev = Math.max(draftRevs[account] ?? 0, draftRevOf(d)) + 1;
      }
      for (const prop of new Set([...restored.map((key) => BACKUP_KEYS[key]), ...migrated, 'drafts'])) await u.save(prop);
      const of = (props) => restored.filter((key) => props.includes(BACKUP_KEYS[key]));
      return { restored, leftOut, incomplete: of(dropped), corrected: of(corrected) };
    },
    /** The files a backup holds, by backup key. */
    backupFiles: () => Object.fromEntries(Object.entries(BACKUP_KEYS).map(([k, prop]) => [k, u[prop]])),
    /**
     * After a restore, fills in what older, partial or hand-edited backups may lack, drops what they hold for an
     * account that is something else than the tracker keeps there, and puts right the entries that are not as the
     * rules keep them (rules.mjs); each is noted as a problem. Returns { dropped, corrected }: the properties
     * something was dropped from, and those something was put right in.
     */
    repair() {
      fillIn();
      return { dropped: report([...dropBadParts(u), ...trimHistory(u)]),
        corrected: reportCorrected(correctFiles(u, layoutOf(ctx))) };
    },
  };
  const fillIn = () => {
    u.names.accounts ??= {};
    u.names.units ??= {};
    Object.assign(u.appSettings, cleanAppSettings(u.appSettings));
    Object.assign(u.notifySettings, cleanSettings(u.notifySettings));
  };
  /** Notes what was dropped as a problem (`kept`: { property: the copy of its file }); returns the properties. */
  const report = (dropped, kept = {}) => {
    for (const [prop, account, entries] of dropped) {
      const what = entries == null ? 'That part was left out; the other accounts in the file are as they were.'
        : `${entries === 1 ? 'One entry of its list was' : `${entries} entries of its list were`} left out; the rest is as it was.`;
      ctx.errorLog.add('data file', `${FILES[prop]} held something else than the tracker keeps for account ${shortAccount(account)}. `
        + `${what}${kept[prop] ? ` The file as it was is kept as ${path.basename(kept[prop])}.` : ''}`);
    }
    return [...new Set(dropped.map(([prop]) => prop))];
  };
  /** Notes what was put right as a problem (`kept` as in report); returns the properties. */
  const reportCorrected = (corrected, kept = {}) => {
    for (const [prop, account, entries] of corrected) {
      const one = entries === 1;
      const whose = account == null ? '' : ` for account ${shortAccount(account)}`;
      ctx.errorLog.add('data file', `${FILES[prop]} held ${one ? 'an entry' : `${entries} entries`}${whose} that ${one ? 'was' : 'were'} `
        + `not as the tracker keeps ${one ? 'it' : 'them'}. ${one ? 'It was' : 'They were'} put right, or left out where nothing `
        + `could be kept.${kept[prop] ? ` The file as it was is kept as ${path.basename(kept[prop])}.` : ''}`);
    }
    return [...new Set(corrected.map(([prop]) => prop))];
  };
  /**
   * Brings data of an older version up to date. Data of a newer tracker is used as it is: a newer version only adds to
   * the files.
   */
  const upgrade = async () => {
    if (newer) {
      ctx.errorLog.add('data version', `The tracker's folder was last used by a newer tracker (data version ${from}; this one `
        + `knows ${schema}). Its data is used as it is.`);
      return [];
    }
    const changed = from < schema ? migrate(u, from, steps) : [];
    if (noted?.schema !== schema) await writeJson(schemaFile, { schema });
    return changed;
  };
  // Data of an older version is kept as it was, before anything puts it right, as a backup file that Backup → Import
  // backup… reads; only when something then changes.
  const before = from < schema ? JSON.stringify(buildBackup(u.backupFiles(), new Date(), from)) : null;
  // A file something was dropped from or put right in is written as it is now, so the same is not found at every
  // start; a copy of it as it was stays beside it. With data of a newer tracker the problems are only noted: what this
  // tracker takes for wrong may be what the newer one keeps there.
  const gridsBack = newer ? 0 : await bringBackGrids(dir, u.gridHistory);
  fillIn();
  const files = newer ? Object.fromEntries(Object.keys(FILES).map((k) => [k, structuredClone(u[k])])) : u;
  const dropped = [...dropBadParts(files), ...trimHistory(files)], corrected = correctFiles(files, layoutOf(ctx));
  const kept = {};
  if (!newer) {
    for (const prop of new Set([...dropped, ...corrected].map(([p]) => p))) {
      kept[prop] = await keepCopy(path.join(dir, FILES[prop])).catch(() => null);
    }
  }
  const fixed = new Set([...report(dropped, kept), ...reportCorrected(corrected, kept)]);
  const migrated = await upgrade();
  const changed = newer ? [] : [...new Set([...fixed, ...migrated, ...(gridsBack ? ['gridHistory'] : [])])];
  if (before && changed.length) {
    await mkdir(ctx.paths.BACKUPS, { recursive: true });
    await writeJson(path.join(ctx.paths.BACKUPS, `rumble-tracker-backup-before-data-v${schema}.json`), JSON.parse(before));
  }
  for (const prop of changed) await u.save(prop);
  return u;
}

// A copy of the G.R.I.D. history set aside as damaged, and one whose G.R.I.D.s were brought back (bringBackGrids)
const GRIDS_ASIDE = `${playerFiles.FILES.find((f) => f.prop === 'gridHistory').file}.corrupt-`;
const GRIDS_BACK = '.brought-back-';

/**
 * Brings back into `gridHistory` the G.R.I.D.s of the copies of its file that were set aside as damaged. Tracker 0.7.13
 * took a mini's rarity for a number and set the whole history aside at each start, while it was fine. A G.R.I.D. comes
 * back to an account the file still has, unless it is there already (the same time seen and refresh); then all are in
 * the order they were seen. Each copy read is renamed to <name>.brought-back-<time>, so it is read once: a copy that
 * can't be read stays as it is. Resolves with the number of G.R.I.D.s brought back.
 */
export async function bringBackGrids(dir, gridHistory) {
  const names = (await readdir(dir).catch(() => [])).filter((n) => n.startsWith(GRIDS_ASIDE)).sort();
  const keyOf = (g) => `${g.seen}|${g.refresh}`;
  const timeOf = (g) => (typeof g.seen === 'number' ? g.seen : Date.parse(g.seen)) || 0;
  let back = 0;
  for (const name of names) {
    const file = path.join(dir, name);
    const copy = await readJson(file).catch(() => null);
    if (!isRecord(copy)) continue;
    for (const [account, list] of Object.entries(copy)) {
      const now = gridHistory[account];
      if (!Array.isArray(now) || !Array.isArray(list)) continue;
      const have = new Set(now.filter(isRecord).map(keyOf));
      const add = list.filter((g) => rightGrid(g) && !have.has(keyOf(g)));
      for (const g of add) {
        have.add(keyOf(g));
        now.push({ ...g, id: g.id ?? newId() });
      }
      back += add.length;
      if (add.length) now.sort((a, b) => timeOf(a) - timeOf(b));
    }
    await renameRetry(file, file.replace('.corrupt-', GRIDS_BACK)).catch(() => {});
  }
  if (back) console.log(`${back} G.R.I.D.s that were set aside were brought back into the G.R.I.D. history`);
  return back;
}

/** `armies` with a new ID for each one whose ID an earlier one has. */
function uniqueIds(armies) {
  const seen = new Set();
  return armies.map((a) => {
    const out = seen.has(a.id) ? { ...a, id: newId() } : a;
    seen.add(out.id);
    return out;
  });
}
