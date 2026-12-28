import { mkdir, readdir, rm, stat, readFile } from 'node:fs/promises';
import path from 'node:path';
import playerFiles from '../desktop/launcher/player-files.cjs';
import { recordDay } from '../web/scripts/lib/format.js';
import { SCHEMA } from './migrations.mjs';
import { writeSynced, tmpNameFor, renameRetry } from './store.mjs';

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
export const KEEP_DAYS = 7;
const DAILY = /^rumble-tracker-backup-(\d{4}-\d{2}-\d{2})\.json$/;
/** A backup's file name, for automatic backups and exports alike. `day` is a local YYYY-MM-DD. */
export const backupFileName = (day) => `rumble-tracker-backup-${day}.json`;

/** Writes today's backup into `dir` and deletes those older than KEEP_DAYS. Returns the file's path. */
export async function writeDailyBackup(dir, files, { now = new Date(), keepDays = KEEP_DAYS } = {}) {
  // (a day that begins again, after a flight west, leaves the backup of its first time alone: the last day's is
  // written)
  const days = (await readdir(dir).catch(() => [])).map((n) => DAILY.exec(n)?.[1]).filter(Boolean);
  const file = await writeBackupFile(dir, backupFileName(recordDay(days, now)), files, now);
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
    await renameRetry(tmp, file);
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

/**
 * When a backup file was made and its size: { created, size }, or null when it is not there. The time is the one the
 * backup itself holds, as copying a file can give it a new one; the file's own only when that can't be read.
 */
async function backupInfo(dir, name) {
  const st = await stat(path.join(dir, name)).catch(() => null);
  if (!st) return null;
  const backup = await loadBackupFile(dir, name).catch(() => null);
  const made = new Date(backup?.created ?? NaN);
  return { created: (Number.isNaN(made.getTime()) ? st.mtime : made).toISOString(), size: st.size };
}

/** When the copy from before the last restore was made: { created, size }, or null when there is none. */
export const beforeRestoreInfo = (dir) => backupInfo(dir, BEFORE_RESTORE);

/**
 * Reads a backup file in `dir`. What is wrong with it is thrown as an error with the plain reason and `status`: 404
 * when it is gone, 400 when it is damaged, 503 when it can't be opened just now (another program holds it, or the
 * tracker may not open it). `what` is what the reasons call it.
 */
export async function loadBackupFile(dir, name, what = 'That backup') {
  let text;
  try {
    text = await readFile(path.join(dir, name), 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT') throw Object.assign(new Error(`${what} is not there any more.`), { status: 404 });
    throw Object.assign(new Error(`${what} could not be opened. Another program may be using it, or the tracker may not be `
      + 'allowed to read it. Try again in a moment.'), { status: 503 });
  }
  try {
    return JSON.parse(text.replace(/^﻿/, ''));
  } catch {
    throw Object.assign(new Error(`${what} is damaged (it is not valid JSON), so it can't be restored.`), { status: 400 });
  }
}

/** Reads the copy from before the last restore (loadBackupFile). */
export const loadBeforeRestore = (dir) => loadBackupFile(dir, BEFORE_RESTORE, 'The copy from before the last restore');

/** Reads the copy from before the last restore, or null. */
export const readBeforeRestore = (dir) => loadBeforeRestore(dir).catch(() => null);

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
    const info = await backupInfo(dir, n);
    if (info) out.push({ day: m[1], ...info });
  }
  return out.sort((a, b) => b.day.localeCompare(a.day));
}

/** Reads the automatic backup of a day (YYYY-MM-DD), as loadBackupFile. */
export function loadDailyBackup(dir, day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day))) {
    return Promise.reject(Object.assign(new Error('That backup is not there any more.'), { status: 404 }));
  }
  return loadBackupFile(dir, backupFileName(day));
}

/** Reads the automatic backup of a day (YYYY-MM-DD), or null. */
export const readDailyBackup = (dir, day) => loadDailyBackup(dir, day).catch(() => null);

// Files earlier versions left that nothing reads any more, deleted at start: in the data folder, those versions up to
// 0.7.6 wrote; in the backups, the copies kept before data was brought to a new version, once they are this old.
const LEFTOVERS = ['changes.json', 'device.json'];
const BEFORE_DATA = /^rumble-tracker-backup-before-data-v\d+\.json$/;
export const BEFORE_DATA_KEEP_DAYS = 90;

/** Deletes what earlier versions left (above). Resolves with the names deleted. */
export async function removeLeftovers(dataDir, backupsDir, now = Date.now()) {
  const gone = [];
  for (const name of LEFTOVERS) {
    if (await rm(path.join(dataDir, name)).then(() => true, () => false)) gone.push(name);
  }
  for (const name of await readdir(backupsDir).catch(() => [])) {
    if (!BEFORE_DATA.test(name)) continue;
    const st = await stat(path.join(backupsDir, name)).catch(() => null);
    if (!st || now - st.mtimeMs < BEFORE_DATA_KEEP_DAYS * 24 * 3600 * 1000) continue;
    if (await rm(path.join(backupsDir, name)).then(() => true, () => false)) gone.push(name);
  }
  return gone;
}
