// App updates. The repository's latest release on GitHub names its version, its SHA256SUMS.txt the SHA-256 of its zip
// and exe, and SHA256SUMS.txt.sig a signature of that file made with the release key (signature.mjs). For Download
// now, the zip is downloaded from that release, both checksums are checked, and the exe is written to <data>/update/
// for the launcher to swap in. A release whose checksums are missing or not signed with the release key is offered
// as a new version all the same, to get from GitHub Releases, but never installed from here.
import { mkdir, writeFile, readdir, rm, rename, statfs, cp, stat } from 'node:fs/promises';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { readLimited } from '../download.mjs';
import { signedBy, RELEASE_KEY } from './signature.mjs';
import { REPO, EXE_NAME, MB, MINUTE, SECOND, HOUR } from '../../web/scripts/lib/constants.js';

const MAX_ZIP = 300 * MB;
const MAX_EXE = 200 * MB; // what the exe may inflate to (a small zip can hold far more than it looks)
const MAX_RELEASE = MB; // GitHub's answer about the latest release (a few KB)
const MAX_SUMS = 4096; // the checksum file, and its signature
export const SPACE_NEEDED = 400 * MB; // free on the disks the update is written to
export const IDLE_MS = MINUTE; // a download that gets no bytes this long has stalled
/** Where the update is asked for: GitHub, or for a test build only, a stand-in on this PC (tracker-update.mjs). */
export const GITHUB = { api: 'https://api.github.com', site: 'https://github.com' };
const releaseFiles = (sources) => `${sources.site}/${REPO}/releases/download/`;
export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

// What a failed check says, by what went wrong (the error's `kind`), and how long the next check waits (`retryAfter`)
const OFFLINE = 'This PC couldn\'t reach GitHub. The tracker checks again later.';
const PORTAL = 'Your network showed its own page instead of GitHub\'s answer (a sign-in page, say). The tracker checks '
  + 'again later.';
const UNREADABLE = 'The latest release could not be read. The tracker checks again later.';
const BUSY_DEFAULT = 30 * MINUTE;
const busyWords = (ms) => `GitHub is busy just now. The tracker checks again in about ${
  ms >= 90 * MINUTE ? `${Math.round(ms / HOUR)} hours` : `${Math.max(1, Math.round(ms / MINUTE))} minutes`}.`;

// Why a new version can only be had from GitHub Releases, for the pop-up (`manual` of latestRelease)
export const MANUAL = {
  'no-sums': 'This release has no checksums, so the tracker can\'t install it by itself.',
  'sums-unreached': 'The release\'s checksums couldn\'t be downloaded just now, so the tracker can\'t install it by '
    + 'itself. It tries again at the next check.',
  unsigned: 'This release isn\'t signed with the tracker\'s release key, so the tracker won\'t install it by itself.',
};

// What a failed download says to do
const GET_IT = 'Try again, or get the new version from GitHub Releases.';
const DAMAGED = `The download was damaged, so it was not installed. ${GET_IT}`;
/** An error in plain words, with what went wrong kept as its cause for the log, and more about it in `more`. */
const plain = (words, cause, more = {}) => Object.assign(
  new Error(words, { cause: cause instanceof Error ? cause : new Error(String(cause)) }), more);

/** How long GitHub asks to wait before the next request, from its answer's headers (ms), or null when it doesn't. */
export function waitAsked(headers, now = Date.now()) {
  const after = headers.get('retry-after');
  if (after) {
    const s = Number(after);
    const ms = Number.isFinite(s) ? s * SECOND : Date.parse(after) - now;
    if (ms > 0) return Math.min(ms, 6 * HOUR);
  }
  // (the hourly limit used up: GitHub says when it starts again)
  if (headers.get('x-ratelimit-remaining') === '0') {
    const reset = Number(headers.get('x-ratelimit-reset')) * SECOND - now;
    if (reset > 0) return Math.min(reset, 6 * HOUR);
  }
  return null;
}

/** Fetches `url`; when it can't be reached at all, rejects with `words` (kind 'offline'), the reason as its cause. */
async function ask(fetchImpl, url, options, words = OFFLINE) {
  try {
    return await fetchImpl(url, options);
  } catch (e) {
    throw plain(words, e, { kind: 'offline' });
  }
}

/** A small file of the release (the checksums or their signature), read only up to its size limit, or null. */
async function smallFile(fetchImpl, url) {
  try {
    const r = await fetchImpl(url, { redirect: 'follow', signal: AbortSignal.timeout(20 * SECOND) });
    if (!r.ok) return null;
    return await readLimited(r, MAX_SUMS, 'too large');
  } catch {
    return null;
  }
}

/** A release tag's version: its three numbers, with a v before them and anything after them left out. */
export const versionOfTag = (tag) => /^v?(\d+\.\d+\.\d+)(?:[-+._ ].*)?$/i.exec(String(tag || '').trim())?.[1] || null;

/**
 * The latest release: { version, app, manual, etag }. app ({ version, zip, zipSha256, exeSha256 }) is what Download now
 * needs, or null with `manual` saying why (a key of MANUAL) when the release can only be had from GitHub Releases.
 * `etag` and `previous` are the last answer's: GitHub then answers "not changed" without counting it against its
 * hourly limit, and `previous` is returned again. Rejects with words for the player, `kind` ('offline', 'busy',
 * 'portal' or 'other') and, for busy, `retryAfter` (ms).
 */
export async function latestRelease({ fetchImpl = fetch, sources = GITHUB, key = RELEASE_KEY, etag = null,
  previous = null } = {}) {
  const r = await ask(fetchImpl, `${sources.api}/repos/${REPO}/releases/latest`,
    { headers: { accept: 'application/vnd.github+json', ...(etag && previous ? { 'if-none-match': etag } : {}) },
      signal: AbortSignal.timeout(20 * SECOND) });
  if (r.status === 304 && previous) return { ...previous, etag };
  if (r.status === 403 || r.status === 429 || r.status >= 500) {
    const wait = waitAsked(r.headers) ?? BUSY_DEFAULT;
    throw plain(busyWords(wait), `GitHub answered ${r.status}`, { kind: 'busy', retryAfter: wait });
  }
  if (!r.ok) throw plain(UNREADABLE, `GitHub answered ${r.status}`, { kind: 'other' });
  // (a page in place of GitHub's answer, as a network's sign-in page gives, is no answer: it is read only so far)
  let release;
  try {
    release = JSON.parse((await readLimited(r, MAX_RELEASE, 'too large')).toString('utf8'));
  } catch (e) {
    throw plain(PORTAL, e, { kind: 'portal' });
  }
  if (!release || typeof release !== 'object' || Array.isArray(release)) {
    throw plain(UNREADABLE, 'GitHub answered with no release', { kind: 'other' });
  }
  const version = versionOfTag(release.tag_name);
  if (!version) throw plain('The latest release has no version number.', `tag ${release.tag_name}`, { kind: 'other' });
  const result = (app, manual) => ({ version, app, manual: app ? null : manual, etag: r.headers.get('etag') || null });
  const zip = `RumbleTracker-${version}-win-x64.zip`;
  // only this repository's own release files
  const asset = (name) => (release.assets || []).find((a) => a?.name === name
    && String(a.browser_download_url).startsWith(releaseFiles(sources)));
  const sumsAsset = asset('SHA256SUMS.txt'), sigAsset = asset('SHA256SUMS.txt.sig');
  if (!sumsAsset) return result(null, 'no-sums');
  if (!sigAsset) return result(null, 'unsigned');
  // Checksums that can't be had (no answer, or a connection lost) are as none for now: the next check tries again.
  const [sums, sig] = await Promise.all([smallFile(fetchImpl, sumsAsset.browser_download_url),
    smallFile(fetchImpl, sigAsset.browser_download_url)]);
  if (!sums || !sig) return result(null, 'sums-unreached');
  if (!signedBy(sums, sig.toString('utf8'), key)) return result(null, 'unsigned');
  const text = sums.toString('utf8');
  const sumOf = (name) => text.split(/\r?\n/).map((l) => l.trim().split(/\s+/)).find((p) => p[1]?.replace(/^\*/, '') === name)?.[0];
  const app = latestAppOf({ version, zip, zipSha256: sumOf(zip), exeSha256: sumOf(EXE_NAME) });
  return result(app, 'no-sums');
}

/** A release's download details, if they are well-formed: { version, zip, zipSha256, exeSha256 }, else null. */
export function latestAppOf(a) {
  if (!a || !/^\d+\.\d+\.\d+$/.test(a.version || '')) return null;
  if (a.zip !== `RumbleTracker-${a.version}-win-x64.zip`) return null;
  if (!/^[0-9a-f]{64}$/.test(a.zipSha256 || '') || !/^[0-9a-f]{64}$/.test(a.exeSha256 || '')) return null;
  return { version: a.version, zip: a.zip, zipSha256: a.zipSha256, exeSha256: a.exeSha256 };
}

export const zipUrl = (app, sources = GITHUB) => `${releaseFiles(sources)}v${app.version}/${app.zip}`;
/** Where the exe is in a release's zip: in the folder the zip is named after. */
export const exeInZip = (app) => `${app.zip.replace(/\.zip$/, '')}/${EXE_NAME}`;

/**
 * Returns the bytes of the zip entry named exactly `name` (its path in the zip). Deflate and stored only. Anything
 * that is not as a zip should be (an offset past its end, a zip64 entry, a cut directory) is "damaged".
 */
export function zipEntry(zip, name) {
  try {
    return readEntry(zip, name);
  } catch (e) {
    if (e.message === DAMAGED || e.message === 'The download is not a zip file.') throw e;
    throw new Error(DAMAGED, { cause: e });
  }
}
function readEntry(zip, name) {
  // The end-of-central-directory record is in the last 22 bytes, or a little earlier when the zip has a comment.
  let end = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 65535); i--) if (zip.readUInt32LE(i) === 0x06054b50) {
    end = i;
    break;
  }
  if (end < 0) throw new Error('The download is not a zip file.');
  const count = zip.readUInt16LE(end + 10);
  let p = zip.readUInt32LE(end + 16);
  for (let k = 0; k < count; k++) {
    if (zip.readUInt32LE(p) !== 0x02014b50) throw new Error(DAMAGED);
    const method = zip.readUInt16LE(p + 10);
    const compSize = zip.readUInt32LE(p + 20);
    const nameLen = zip.readUInt16LE(p + 28), extraLen = zip.readUInt16LE(p + 30), commentLen = zip.readUInt16LE(p + 32);
    const local = zip.readUInt32LE(p + 42);
    const entry = zip.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    p += 46 + nameLen + extraLen + commentLen;
    if (entry !== name) continue;
    if (compSize === 0xffffffff || local === 0xffffffff) throw new Error(DAMAGED); // (zip64: no release is one)
    if (zip.readUInt32LE(local) !== 0x04034b50) throw new Error(DAMAGED);
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    if (start + compSize > zip.length) throw new Error(DAMAGED);
    const data = zip.subarray(start, start + compSize);
    if (method === 0) return Buffer.from(data);
    if (method === 8) return inflateRawSync(data, { maxOutputLength: MAX_EXE });
    throw new Error(DAMAGED);
  }
  throw new Error(DAMAGED);
}

/** The names of a zip's entries (its central directory); [] for what is not a zip. */
export function zipNames(zip) {
  try {
    let end = -1;
    for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 65535); i--) if (zip.readUInt32LE(i) === 0x06054b50) {
      end = i;
      break;
    }
    if (end < 0) return [];
    const names = [];
    let p = zip.readUInt32LE(end + 16);
    for (let k = 0; k < zip.readUInt16LE(end + 10) && zip.readUInt32LE(p) === 0x02014b50; k++) {
      const nameLen = zip.readUInt16LE(p + 28);
      names.push(zip.subarray(p + 46, p + 46 + nameLen).toString('utf8'));
      p += 46 + nameLen + zip.readUInt16LE(p + 30) + zip.readUInt16LE(p + 32);
    }
    return names;
  } catch {
    return [];
  }
}

// The notices of a release's zip that go next to the exe, by their path in the zip's folder
const NOTICE_NAMES = new Set(['README.md', 'LICENSE.txt', 'NOTICE.md']);
const NOTICES_DIR = 'THIRD-PARTY-NOTICES';
const isNotice = (rel) => NOTICE_NAMES.has(rel)
  || (rel.startsWith(`${NOTICES_DIR}/`) && /^[\w.() -]+$/.test(rel.slice(NOTICES_DIR.length + 1)));

/** The free bytes of the disk `dir` is on (or of the nearest folder above it that is there), or null if unknown. */
async function freeBytes(dir) {
  for (let d = path.resolve(dir); ; d = path.dirname(d)) {
    try {
      const s = await statfs(d);
      return s.bavail * s.bsize;
    } catch (e) {
      if (e.code !== 'ENOENT' || path.dirname(d) === d) return null;
    }
  }
}

/** Rejects with plain words when a disk the update is written to has less than SPACE_NEEDED free. */
export async function checkSpace(dirs, free = freeBytes) {
  for (const dir of dirs) {
    const bytes = await free(dir);
    if (bytes != null && bytes < SPACE_NEEDED) {
      throw plain(`There is not enough free space on ${path.parse(path.resolve(dir)).root} for the update (it needs about `
        + `${Math.round(SPACE_NEEDED / MB)} MB). Free some space, then try again.`, `${bytes} bytes free in ${dir}`,
      { kind: 'space' });
    }
  }
}

/**
 * Downloads and verifies the release named by `app` (from latestAppOf); writes the exe into `dir`. Earlier downloads
 * there are removed, once the new one is checked. Returns the exe's path. The download stops when no bytes come for
 * `idleMs` (not after a set time: a slow line that keeps going finishes), and when `signal` is aborted (Cancel), with
 * `kind` 'cancelled'. `spaceIn` are the folders that need room (the exe's too); `fetchImpl`, `url` and `free` are for
 * tests.
 */
export async function downloadUpdate(app, dir, { fetchImpl = fetch, sources = GITHUB, url = zipUrl(app, sources),
  onProgress, signal = null, idleMs = IDLE_MS, spaceIn = [dir], free = freeBytes } = {}) {
  await checkSpace(spaceIn, free);
  const stop = new AbortController();
  let why = null; // 'idle' or 'cancelled', once the download was stopped
  const end = (reason) => {
    why ??= reason;
    stop.abort();
  };
  const onCancel = () => end('cancelled');
  if (signal?.aborted) onCancel();
  signal?.addEventListener('abort', onCancel);
  let idle = setTimeout(() => end('idle'), idleMs);
  const alive = () => {
    clearTimeout(idle);
    idle = setTimeout(() => end('idle'), idleMs);
  };
  const stopped = () => (why === 'cancelled'
    ? plain('The download was cancelled.', 'cancelled', { kind: 'cancelled' })
    : plain(`The download stalled: nothing came for ${Math.round(idleMs / SECOND)} seconds. ${GET_IT}`, 'idle'));
  let zip;
  try {
    let r;
    try {
      r = await ask(fetchImpl, url, { redirect: 'follow', signal: stop.signal },
        `The download couldn't reach GitHub (no internet connection?). ${GET_IT}`);
    } catch (e) {
      if (why) throw stopped();
      throw e;
    }
    if (!r.ok) throw plain(`The download failed. ${GET_IT}`, `GitHub answered ${r.status}`);
    const TOO_LARGE = 'The download is larger than a tracker release can be, so it was stopped.';
    try {
      zip = await readLimited(r, MAX_ZIP, TOO_LARGE, (done, total) => {
        alive();
        onProgress?.(done, total);
      });
    } catch (e) {
      if (why) throw stopped();
      if (e.message === TOO_LARGE) throw e;
      throw plain(`The download stopped before it finished. ${GET_IT}`, e); // (the connection was lost on the way)
    }
  } finally {
    clearTimeout(idle);
    signal?.removeEventListener('abort', onCancel);
  }
  if (sha256(zip) !== app.zipSha256) throw new Error(DAMAGED);
  const exe = zipEntry(zip, exeInZip(app));
  if (sha256(exe) !== app.exeSha256) throw new Error(DAMAGED);
  const file = path.join(dir, `RumbleTracker-${app.version}.exe`);
  try {
    // (written beside the earlier downloads first: they go only once this one is whole on the disk)
    await mkdir(dir, { recursive: true });
    const fresh = path.join(dir, `.${process.pid}.part`);
    await writeFile(fresh, exe);
    for (const name of await readdir(dir)) {
      if (name !== path.basename(fresh)) await rm(path.join(dir, name), { recursive: true, force: true });
    }
    await rename(fresh, file);
    await keepNotices(zip, app, dir);
  } catch (e) {
    throw plain(`The new version couldn't be saved on this PC (is the disk full?). ${GET_IT}`, e);
  }
  return file;
}

/**
 * Writes the zip's notices (README, licence, NOTICE.md and the licences of what the exe carries) to `dir`/notices, for
 * installNotices. A zip that has none, or notices that can't be kept, do not stop the update: the exe has its own copy.
 */
async function keepNotices(zip, app, dir) {
  const folder = `${app.zip.replace(/\.zip$/, '')}/`;
  try {
    const out = path.join(dir, 'notices');
    await rm(out, { recursive: true, force: true });
    for (const name of zipNames(zip)) {
      const rel = name.startsWith(folder) ? name.slice(folder.length) : '';
      if (!rel || !isNotice(rel)) continue;
      await mkdir(path.dirname(path.join(out, rel)), { recursive: true });
      await writeFile(path.join(out, rel), zipEntry(zip, name));
    }
  } catch {
    // (the notices are not kept: the new exe carries them, and shows them in Settings)
  }
}

/**
 * Puts the notices kept by an update (`from`) next to the exe, in `to`: the licence texts of what the exe carries are
 * replaced as a whole (one that is no longer carried goes), and the README only where there is one. Nothing happens
 * when `from` holds nothing.
 */
export async function installNotices(from, to) {
  if (!(await stat(from).catch(() => null))?.isDirectory()) return;
  const have = new Set(await readdir(from));
  if (!have.size) return;
  await mkdir(to, { recursive: true });
  if (have.has(NOTICES_DIR)) await rm(path.join(to, NOTICES_DIR), { recursive: true, force: true });
  for (const name of have) {
    if (name === 'README.md' && !(await stat(path.join(to, name)).catch(() => null))) continue;
    await cp(path.join(from, name), path.join(to, name), { recursive: true, force: true });
  }
}

/** Removes downloaded updates (after they were applied). */
export async function cleanUpdates(dir) {
  try {
    if ((await readdir(dir)).length) await rm(dir, { recursive: true, force: true });
  } catch {
    // none
  }
}
