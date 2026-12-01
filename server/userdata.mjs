// The user's own files in the data folder: what they entered, and history the save can't give back. Everything that
// changes them goes through the object loadUserData returns, so there is one place that knows what changed. The rest
// of the server reads its parts (user.armies, user.talents, ...) and leaves them as they are.
import path from 'node:path';
import { mkdir } from 'node:fs/promises';
import { readJson, writeJson, isRecord, keepCopy } from './store.mjs';
import { buildBackup, restoreBackup, replaceContents } from './backup.mjs';
import { createChangeLog, changesShape } from './changes.mjs';
import { SCHEMA, migrate, schemaOf, giveIds } from './migrations.mjs';
import { cleanSettings } from './notifications/notify.mjs';
import { manualResult } from './game/pvp.mjs';
import { cleanArmy, cleanDraft, cleanPicks, cleanSlots, cleanPlan, cleanAccountName, isSlug, correctFiles } from './rules.mjs';
import { recordProgress, logGrid, recordPvp } from './scan/history.mjs';
import folder from '../desktop/launcher/folder.cjs';
import { CLOSE_CHOICES } from '../web/scripts/lib/constants.js';
import { newId } from '../web/scripts/lib/ids.js';
import { LIMITS } from '../web/scripts/lib/limits.js';

/** The answer to a change that would keep more saved armies than an account may have (a request's 400). */
const tooManyArmies = () => Object.assign(new Error(`You can keep at most ${LIMITS.savedArmies} saved armies. Delete one `
  + 'first.'), { status: 400 });

// property -> file name
const FILES = {
  names: 'names.json',              // { accounts: { id: name }, units: { unitId: slug } }
  talents: 'talents.json',          // { [account]: { [unitId]: [talent index] } }
  army: 'army.json',                // army slots: { [account]: { [unitId]: [{ type, tier, boost? } x7] } }
  armies: 'armies.json',            // saved armies: { [account]: [{ id, name, leader, minis, talents, description, tags }] }
  drafts: 'drafts.json',            // army being edited, per account (auto-saved by the page)
  gridHistory: 'grid_history.json', // G.R.I.D.s seen: { [account]: [{ seen, refresh, items }] } (offer cooldowns)
  pvpHistory: 'pvp_history.json',   // PvP readings and inferred matches: { [account]: [entry] } (game/pvp.mjs)
  progress: 'progress.json',        // daily samples: { [account]: { first, days: [...] } }
  notifySettings: 'notifications.json',
  appSettings: 'settings.json',     // { closeWindow: 'ask' | 'tray' | 'quit' (the exe only), checkUpdates }
  plans: 'plans.json',              // reward goals: { [account]: { [eventId]: { cost, label, set } } }
  sentLog: 'notified.json',         // { sent: { key: time }, log, pending }; pending ones wait for quiet hours to end
};

// The files that tell of the player and their game accounts, which are the same wherever the tracker runs. The others
// (drafts, the settings, the notifications sent) belong to this install: they tell of this PC and this window.
// Backups hold both. docs/DATA-FORMAT.md has the list with the reasons.
export const PLAYER_FILES = ['names', 'talents', 'army', 'armies', 'plans', 'pvpHistory', 'gridHistory', 'progress'];

// Backup key to property. Backups hold everything the player entered and the history the save can't give back; the
// scan snapshots in state/ are left out, as the next scan rebuilds them.
// The keys are the launcher's list of what a backup holds (PROFILE); most are the property's name too.
const OTHER_NAME = { grid_history: 'gridHistory', pvp_history: 'pvpHistory', notifications: 'notifySettings', settings: 'appSettings' };
export const BACKUP_KEYS = Object.fromEntries(folder.PROFILE.map((key) => [key, OTHER_NAME[key] || key]));

// (a part that is not there is filled in when read; one that is something else makes the file a damaged one)
const parts = (kinds) => (v) => isRecord(v) && Object.entries(kinds).every(([k, ok]) => v[k] === undefined || ok(v[k]));
// What a file holds when it is more than an object with named parts, by property.
const SHAPES = {
  names: parts({ accounts: isRecord, units: isRecord }),
  sentLog: parts({ sent: isRecord, log: Array.isArray, pending: Array.isArray }),
};
/** Whether `value` is what a backup may hold under `key`: a restore leaves out a part that is something else. */
export const backupShape = (key, value) => (SHAPES[BACKUP_KEYS[key]] || isRecord)(value);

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

/** App settings with unknown or missing values replaced by the defaults. */
export const cleanAppSettings = (s) => ({
  closeWindow: isCloseChoice(s?.closeWindow) ? s.closeWindow : 'ask',
  checkUpdates: s?.checkUpdates !== false, // whether GitHub is asked for the latest version (update/tracker-update.mjs)
});

/** The name the user gave an account, else a short form of its ID. */
export const accountLabel = (ctx, id) => ctx.user.names.accounts[id] || `Account …${id.slice(16, 24)}`;

/** What the rulebook is told of the game for correcting the files: the army slot layout, when the tables are there. */
const layoutOf = (ctx) => ({ armySlots: ctx.tables?.rules?.armySlots || null });
/** The mini a unit ID stands for: the user's assignment, else the game data's, else null. */
export const unitSlug = (ctx, id) => ctx.user.names.units[id] || ctx.tables.builtinUnits[id] || null;

// The note of the version of what the files hold: { schema } (migrations.mjs).
const SCHEMA_FILE = 'schema.json';
// This install: { id, created }. It names the copy of the tracker that made a change, so it belongs to the data
// folder on this PC and is not in backups.
const DEVICE_FILE = 'device.json';
// What changed and when (changes.mjs). It tells of this data folder, so it is not in backups: a restore is noted as
// a change of what it restored.
const CHANGES_FILE = 'changes.json';
const isDevice = (v) => isRecord(v) && typeof v.id === 'string' && !!v.id;

/**
 * Loads every file (missing ones start empty) and brings data of an older version up to date. `schema` and `steps`
 * are the version and the steps to it, for tests.
 */
export async function loadUserData(ctx, { schema = SCHEMA, steps } = {}) {
  const dir = ctx.paths.DATA;
  const read = (key, fallback) => ctx.readUserJson(path.join(dir, FILES[key]), fallback, SHAPES[key]);
  let changes = null; // the notes of what changed, once the files are loaded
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
    /** Saves one file, and notes what changed in it. Writes to the same file are queued. */
    async save(key) {
      const noted = changes?.tracks(key) && changes.note(key, u[key]);
      await writeJson(path.join(dir, FILES[key]), u[key]);
      if (noted) await writeJson(path.join(dir, CHANGES_FILE), changes.log);
    },

    // What the player enters. Each keeps of what it is given what the rules keep (rules.mjs), and saves its file:
    // nothing gets into the files that a load would have to put right. The handlers (http/handlers.mjs) have asked
    // the game data before, and say so to the page when a request can't be taken.
    /** Names an account; an empty name takes the name away. */
    setAccountName(id, name) {
      const kept = cleanAccountName(name);
      if (kept) u.names.accounts[id] = kept;
      else delete u.names.accounts[id];
      return u.save('names');
    },
    /** Assigns a mini to a unit ID; an empty slug takes the assignment away. */
    setUnitSlug(id, slug) {
      if (isSlug(slug)) u.names.units[id] = slug;
      else delete u.names.units[id];
      return u.save('names');
    },
    /** Keeps the talents picked for a unit, as the rulebook keeps them, and resolves to what was kept. */
    async setTalents(account, unitId, picks) {
      const kept = cleanPicks(picks);
      (u.talents[account] ??= {})[unitId] = kept;
      await u.save('talents');
      return kept;
    },
    setArmySlots(account, unitId, slots) {
      (u.army[account] ??= {})[unitId] = cleanSlots(slots, ctx.tables?.rules?.armySlots);
      return u.save('army');
    },
    /** Sets a reward goal, or clears it with null. */
    setPlan(account, eventId, plan) {
      const mine = (u.plans[account] ??= {});
      const kept = cleanPlan(plan);
      if (kept) mine[eventId] = kept;
      else delete mine[eventId];
      return u.save('plans');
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
    setDraft(account, draft) {
      u.drafts[account] = cleanDraft(draft);
      return u.save('drafts');
    },
    // Saved armies. What a saved army may be is the rulebook's (rules.mjs, cleanArmy), and how many an account keeps is
    // asked here, whichever way armies come in: a change that would keep more than LIMITS.savedArmies is refused
    // (tooManyArmies). A restored backup is taken as it is (backup.mjs): it never loses an army.
    /** Adds a saved army, or puts it in the place of the one with its ID; resolves to the army as it is kept. */
    async saveArmy(account, army) {
      const kept = cleanArmy(army);
      const list = (u.armies[account] ??= []);
      const at = list.findIndex((a) => a.id === kept.id);
      if (at >= 0) list[at] = kept;
      else if (list.length >= LIMITS.savedArmies) throw tooManyArmies();
      else list.push(kept);
      await u.save('armies');
      return kept;
    },
    deleteArmy(account, id) {
      u.armies[account] = (u.armies[account] || []).filter((a) => a.id !== id);
      return u.save('armies');
    },
    /** Replaces all saved armies of an account; resolves to them as they are kept. */
    async setArmies(account, armies) {
      const kept = (Array.isArray(armies) ? armies : []).map((a) => cleanArmy(a));
      if (kept.length > LIMITS.savedArmies) throw tooManyArmies();
      u.armies[account] = kept;
      await u.save('armies');
      return kept;
    },
    /** The player's own result for an unexplained PvP entry, named by { id } or { t }. False when not allowed. */
    async setPvpResult(account, { id, t }, result) {
      const entry = (u.pvpHistory[account] || []).find((e) => (id == null ? e.t === t : e.id === id));
      if (!manualResult(entry, result)) return false;
      // (when the player set it; the rest of an entry never changes)
      if (result) entry.manualAt = new Date().toISOString();
      else delete entry.manualAt;
      await u.save('pvpHistory');
      return true;
    },
    setNotifySettings(settings) {
      replaceContents(u.notifySettings, cleanSettings(settings));
      return u.save('notifySettings');
    },
    /** Changes one app setting; a value that is no choice for it gives the default (cleanAppSettings). */
    setAppSetting(key, value) {
      u.appSettings = cleanAppSettings({ ...u.appSettings, [key]: value });
      return u.save('appSettings');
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
      if (u.pvpHistory[account]) return false;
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
      const leftOut = [];
      const restored = restoreBackup(u.backupFiles(), backup, backupShape, leftOut);
      if (!restored) return null;
      const { dropped, corrected } = u.repair();
      // (a backup from an older tracker; its steps leave alone what is already up to date)
      const migrated = schemaOf(backup.schema) < schema ? migrate(u, schemaOf(backup.schema), steps) : [];
      for (const prop of new Set([...restored.map((key) => BACKUP_KEYS[key]), ...migrated])) await u.save(prop);
      const of = (props) => restored.filter((key) => props.includes(BACKUP_KEYS[key]));
      return { restored, leftOut, incomplete: of(dropped), corrected: of(corrected) };
    },
    /** The player's files (PLAYER_FILES), by backup key. */
    playerFiles: () => Object.fromEntries(Object.entries(BACKUP_KEYS).filter(([, prop]) => PLAYER_FILES.includes(prop))
      .map(([k, prop]) => [k, u[prop]])),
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
      return { dropped: report(dropBadParts(u)), corrected: reportCorrected(correctFiles(u, layoutOf(ctx))) };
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
      ctx.errorLog.add('data file', `${FILES[prop]} held something else than the tracker keeps for account …${account.slice(16, 24)}. `
        + `${what}${kept[prop] ? ` The file as it was is kept as ${path.basename(kept[prop])}.` : ''}`);
    }
    return [...new Set(dropped.map(([prop]) => prop))];
  };
  /** Notes what was put right as a problem (`kept` as in report); returns the properties. */
  const reportCorrected = (corrected, kept = {}) => {
    for (const [prop, account, entries] of corrected) {
      const one = entries === 1;
      const whose = account == null ? '' : ` for account …${account.slice(16, 24)}`;
      ctx.errorLog.add('data file', `${FILES[prop]} held ${one ? 'an entry' : `${entries} entries`}${whose} that ${one ? 'was' : 'were'} `
        + `not as the tracker keeps ${one ? 'it' : 'them'}. ${one ? 'It was' : 'They were'} put right, or left out where nothing `
        + `could be kept.${kept[prop] ? ` The file as it was is kept as ${path.basename(kept[prop])}.` : ''}`);
    }
    return [...new Set(corrected.map(([prop]) => prop))];
  };
  /**
   * Brings data of an older version up to date. The data as it was is kept as a backup file first, which Backup →
   * Import backup… reads. Data of a newer tracker is used as it is: a newer version only adds to the files.
   */
  const upgrade = async () => {
    const file = path.join(dir, SCHEMA_FILE);
    const noted = await readJson(file, null).catch(() => null);
    const from = schemaOf(noted?.schema);
    if (from > schema) {
      ctx.errorLog.add('data version', `The data folder was last used by a newer tracker (data version ${from}; this one `
        + `knows ${schema}). Its data is used as it is.`);
      return;
    }
    if (from < schema) {
      const before = JSON.stringify(buildBackup(u.backupFiles(), new Date(), from));
      const changed = migrate(u, from, steps);
      if (changed.length) {
        await mkdir(ctx.paths.BACKUPS, { recursive: true });
        await writeJson(path.join(ctx.paths.BACKUPS, `rumble-tracker-backup-before-data-v${schema}.json`), JSON.parse(before));
        for (const prop of changed) await u.save(prop);
      }
    }
    if (noted?.schema !== schema) await writeJson(file, { schema });
  };
  // A file something was dropped from or put right in is written as it is now, so the same is not found at every
  // start; a copy of it as it was stays beside it.
  fillIn();
  const dropped = dropBadParts(u), corrected = correctFiles(u, layoutOf(ctx)), kept = {};
  for (const prop of new Set([...dropped, ...corrected].map(([p]) => p))) {
    kept[prop] = await keepCopy(path.join(dir, FILES[prop])).catch(() => null);
  }
  for (const prop of new Set([...report(dropped, kept), ...reportCorrected(corrected, kept)])) await u.save(prop);
  await upgrade();
  // (set up after the steps above, which are no change the player made)
  changes = createChangeLog(await ctx.readUserJson(path.join(dir, CHANGES_FILE), {}, changesShape), u);
  u.changes = changes.log;
  u.device = await readJson(path.join(dir, DEVICE_FILE), null).then((v) => (isDevice(v) ? v : null), () => null);
  if (!u.device) {
    u.device = { id: newId(), created: new Date().toISOString() };
    await writeJson(path.join(dir, DEVICE_FILE), u.device);
  }
  return u;
}
