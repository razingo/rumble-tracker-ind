import { mkdir, rename, readdir, rm, stat, readFile } from 'node:fs/promises';
import path from 'node:path';
import playerFiles from '../desktop/launcher/player-files.cjs';
import { localDay } from '../web/scripts/lib/format.js';
import { SCHEMA } from './migrations.mjs';
import { writeSynced, tmpNameFor } from './store.mjs';

// A backup is one JSON file with everything the player entered and the history the save can't give back. The launcher
// makes one too, of a folder it takes over, so both build it with desktop/launcher/player-files.cjs.
const { BACKUP_FORMAT } = playerFiles;

/**
 * `files` maps each data file's name (without .json) to its contents. `schema` is the version of what the files hold
 * (migrations.mjs); `version` is that of the backup file itself.
 */
export const buildBackup = (files, now = new Date(), schema = SCHEMA) => playerFiles.buildBackup(files, now, schema);

/** Whether `backup` is a backup file the tracker can restore. */
export const isBackup = (backup) => Boolean(backup && backup.format === BACKUP_FORMAT && backup.data
  && typeof backup.data === 'object');

/**
 * Replaces an object's contents in place (other code holds references to it). A key named __proto__ (a file read from
 * JSON can have one as an own key) is left out: copying it would change what kind of object the target is.
 */
export function replaceContents(target, source) {
  for (const k of Object.keys(target)) delete target[k];
  for (const [k, v] of Object.entries(source)) if (k !== '__proto__') target[k] = v;
}

/**
 * Restores a backup into `files` in place. Keys missing from the backup (older or partial backups) are left as they
 * are, and so is one whose part holds something else than `shape(key, value)` passes (a backup edited by hand).
 * Returns the restored keys, or null if this isn't a backup. `leftOut`, when given, gets the keys the backup has that
 * were not restored for what they hold.
 */
export function restoreBackup(files, backup, shape = () => true, leftOut = []) {
  if (!isBackup(backup)) return null;
  const restored = [];
  for (const [key, obj] of Object.entries(files)) {
    const incoming = backup.data[key];
    if (incoming === undefined) continue;
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming) || !shape(key, incoming)) {
      leftOut.push(key);
      continue;
    }
    replaceContents(obj, incoming);
    restored.push(key);
  }
  return restored;
}

// Automatic backups keep one file per local day, replaced by later backups that day, and are deleted after KEEP_DAYS.
const KEEP_DAYS = 7;
const DAILY = /^rumble-tracker-backup-(\d{4}-\d{2}-\d{2})\.json$/;
/** A backup's file name, for automatic backups and exports alike. `day` is a local YYYY-MM-DD. */
export const backupFileName = (day) => `rumble-tracker-backup-${day}.json`;

/** Writes today's backup into `dir` and deletes those older than KEEP_DAYS. Returns the file's path. */
export async function writeDailyBackup(dir, files, { now = new Date(), keepDays = KEEP_DAYS } = {}) {
  const file = await writeBackupFile(dir, backupFileName(localDay(now)), files, now);
  // The newest ones by their names are kept, not those within so many days of the clock: a clock that jumped ahead once
  // would make every earlier backup look old and delete them all. The one just written always stays.
  const daily = (await readdir(dir)).filter((n) => DAILY.test(n)).sort().reverse();
  for (const n of daily.slice(keepDays)) if (path.join(dir, n) !== file) await rm(path.join(dir, n), { force: true });
  return file;
}

/** Writes a backup of `files` as `name` in `dir`, whole or not at all. Returns its path. */
async function writeBackupFile(dir, name, files, now) {
  await mkdir(dir, { recursive: true });
  const file = path.join(dir, name);
  const tmp = tmpNameFor(file);
  try {
    await writeSynced(tmp, JSON.stringify(buildBackup(files, now)));
    await rename(tmp, file);
  } catch (e) {
    await rm(tmp, { force: true }).catch(() => {});
    throw e;
  }
  return file;
}

// What the player had just before a restore, so a restore can be undone: one file, replaced by the next restore.
// The daily backups can't do it, as today's is written again with the restored data when the tracker stops.
const BEFORE_RESTORE = 'rumble-tracker-backup-before-restore.json';

/** Keeps `files` as they are now, before a restore replaces them. */
export const writeBeforeRestore = (dir, files, now = new Date()) => writeBackupFile(dir, BEFORE_RESTORE, files, now);

/** When the copy from before the last restore was made: { created, size }, or null when there is none. */
export async function beforeRestoreInfo(dir) {
  const st = await stat(path.join(dir, BEFORE_RESTORE)).catch(() => null);
  return st ? { created: st.mtime.toISOString(), size: st.size } : null;
}

/** Reads the copy from before the last restore, or null. */
export async function readBeforeRestore(dir) {
  try {
    return JSON.parse(await readFile(path.join(dir, BEFORE_RESTORE), 'utf8'));
  } catch {
    return null;
  }
}

/** The automatic backups, newest first: [{ day, created, size }]. */
export async function listDailyBackups(dir) {
  let names;
  try {
    names = await readdir(dir);
  } catch {
    return [];
  }
  const out = [];
  for (const n of names) {
    const m = DAILY.exec(n);
    if (!m) continue;
    const st = await stat(path.join(dir, n)).catch(() => null);
    if (st) out.push({ day: m[1], created: st.mtime.toISOString(), size: st.size });
  }
  return out.sort((a, b) => b.day.localeCompare(a.day));
}

/** Reads the automatic backup of a day (YYYY-MM-DD), or null. */
export async function readDailyBackup(dir, day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day))) return null;
  try {
    return JSON.parse(await readFile(path.join(dir, backupFileName(day)), 'utf8'));
  } catch {
    return null;
  }
}
