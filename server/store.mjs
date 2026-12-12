// The player's JSON files. Writes to one file are queued and go through a unique temporary file, so saves can't
// collide. A damaged file, or one that holds something else than the tracker keeps in it, is moved aside instead of
// stopping the tracker.
import { readFile, open, rename, rm, copyFile, readdir } from 'node:fs/promises';
import path from 'node:path';

/** Resolves after `ms` (the one wait the server's modules share). */
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const queues = new Map(); // path -> promise of the last queued write

/** The current time for a file name, as in 2026-11-20T01-30-00-000Z. */
const fileTimestamp = () => new Date().toISOString().replace(/[:.]/g, '-');
let tmpCounter = 0;

/**
 * Writes `body` to a new file `p` and flushes it to the disk before returning, so a rename that follows can't leave
 * an empty file after a power cut. Files this small cost nothing to flush.
 */
export async function writeSynced(p, body) {
  const file = await open(p, 'w');
  try {
    await file.writeFile(body);
    await file.sync();
  } finally {
    await file.close();
  }
}

/** A name for a temporary file beside `p`, new on every call. */
export const tmpNameFor = (p) => `${p}.${process.pid}-${++tmpCounter}.tmp`;

// A file another program holds for a moment (a virus scanner, a backup tool) makes Windows refuse a rename: such a
// rename is tried again, RENAME_TRIES times in all, RENAME_WAIT_MS apart.
const BUSY = ['EPERM', 'EBUSY', 'EACCES'];
const RENAME_TRIES = 10;
const RENAME_WAIT_MS = 250;

/** Renames `a` to `b`, trying again `tries` times in all while Windows says the file is busy. */
export async function renameRetry(a, b, tries = RENAME_TRIES) {
  for (let i = 1; ; i++) {
    try {
      return await rename(a, b);
    } catch (e) {
      if (i >= tries || !BUSY.includes(e.code)) throw e;
      await sleep(RENAME_WAIT_MS);
    }
  }
}

// How many copies of a damaged file (<name>.corrupt-<time>) are kept beside it; older ones are deleted.
export const CORRUPT_KEPT = 3;

/** Deletes the oldest copies of `p` as a damaged file, so CORRUPT_KEPT stay. */
export async function pruneCorrupt(p) {
  const dir = path.dirname(p), prefix = `${path.basename(p)}.corrupt-`;
  const names = (await readdir(dir).catch(() => [])).filter((n) => n.startsWith(prefix)).sort();
  // (the time in the name sorts as text)
  for (const n of names.slice(0, -CORRUPT_KEPT)) await rm(path.join(dir, n), { force: true }).catch(() => {});
}

/** Whether a value read from a file is an object with named parts: not null, a list, a number or text. */
export const isRecord = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * Reads a JSON file. A missing file gives `fallback`, or throws without one. A file that isn't valid JSON, or that
 * holds something `shape(value)` does not pass, throws, unless `onCorrupt` is given. Then the file is renamed to
 * <name>.corrupt-<time>, onCorrupt(file, movedTo) is called and `fallback` is returned.
 */
export async function readJson(p, fallback, { onCorrupt, shape } = {}) {
  let text;
  try {
    text = await readFile(p, 'utf8');
  } catch (e) {
    if (e.code === 'ENOENT' && fallback !== undefined) return fallback;
    throw e;
  }
  let why;
  try {
    // JSON.parse rejects a byte-order mark
    const value = JSON.parse(text.replace(/^\uFEFF/, ''));
    if (!shape || shape(value)) return value;
    why = 'does not hold what the tracker keeps in it';
  } catch (e) {
    why = `is not valid JSON: ${e.message}`;
  }
  if (!onCorrupt || fallback === undefined) throw Object.assign(new Error(`${path.basename(p)} ${why}`), { code: 'BAD_JSON' });
  const moved = `${p}.corrupt-${fileTimestamp()}`;
  await renameRetry(p, moved);
  await pruneCorrupt(p);
  onCorrupt(p, moved);
  return fallback;
}

/**
 * Keeps a copy of a file as it is now, beside it, as <name>.corrupt-<time>: for a file that is about to be written
 * without a part of it. Resolves with the copy's path.
 */
export async function keepCopy(p) {
  const copy = `${p}.corrupt-${fileTimestamp()}`;
  await copyFile(p, copy);
  await pruneCorrupt(p);
  return copy;
}

/**
 * Writes a JSON file atomically. Writes to the same file run one at a time, in call order. `compact` leaves out the
 * spaces and line breaks: for the long history files nobody edits by hand, where they would be most of the file.
 */
export function writeJson(p, value, { compact = false } = {}) {
  // (the value as it is now, even if the write waits)
  const body = (compact ? JSON.stringify(value) : JSON.stringify(value, null, 2)) + '\n';
  const run = async () => {
    const tmp = tmpNameFor(p);
    try {
      await writeSynced(tmp, body);
      await renameRetry(tmp, p);
    } catch (e) {
      await rm(tmp, { force: true }).catch(() => {});
      throw e;
    }
  };
  const prev = queues.get(p) || Promise.resolve();
  const next = prev.then(run, run);
  queues.set(p, next);
  next.finally(() => { if (queues.get(p) === next) queues.delete(p); }).catch(() => {});
  return next;
}

/**
 * Puts the folder `from` in the place of `to`. The old one is moved aside first and only deleted once the new one is
 * there and `check()` passed, so a failure leaves the old one where it was (and the new one back in `from`). A scanner
 * or a closing window may hold a file for a moment: a move that is refused for that is tried again for a few seconds.
 */
export async function replaceFolder(from, to, { check = async () => {} } = {}) {
  const move = (a, b) => renameRetry(a, b, 21);
  const old = `${to}-old`;
  await rm(old, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  const had = await move(to, old).then(() => true, (e) => { if (e.code === 'ENOENT') return false; throw e; });
  try {
    await move(from, to);
  } catch (e) {
    if (had) await move(old, to).catch(() => {});
    throw e;
  }
  try {
    await check();
  } catch (e) {
    await move(to, from).catch(() => {});
    if (had) await move(old, to).catch(() => {});
    throw e;
  }
  await rm(old, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }).catch(() => {});
}

/** Resolves once every queued write has finished (successfully or not). */
export async function flushWrites() {
  while (queues.size) await Promise.allSettled([...queues.values()]);
}
