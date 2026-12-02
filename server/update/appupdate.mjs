// App updates. The repository's latest release on GitHub names its version, and its SHA256SUMS.txt the SHA-256 of
// its zip and exe (latestApp). For Download now, the zip is downloaded from that release, both checksums are checked,
// and the exe is written to <data>/update/ for the launcher to swap in.
// The checksums come from the same release as the zip, so they show the download arrived whole; who published it is
// taken on trust from GitHub, as it is when the zip is downloaded there by hand.
import { mkdir, writeFile, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { readLimited } from '../download.mjs';
import { REPO, EXE_NAME, MB, MINUTE, SECOND } from '../../web/scripts/lib/constants.js';

const MAX_ZIP = 300 * MB;
const MAX_EXE = 200 * MB; // what the exe may inflate to (a small zip can hold far more than it looks)
const RELEASE_FILES = `https://github.com/${REPO}/releases/download/`;
export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

// What a failed download says to do
const GET_IT = 'Try again, or get the new version from GitHub Releases.';
const DAMAGED = `The download was damaged, so it was not installed. ${GET_IT}`;
const LATER = 'GitHub couldn\'t be reached just now. The tracker checks again later.';
/** An error in plain words, with what went wrong kept as its cause for the log. */
const plain = (words, cause) => new Error(words, { cause: cause instanceof Error ? cause : new Error(String(cause)) });

/**
 * Asks GitHub, as fetch does; when GitHub can't be reached at all (no connection, or no answer in time), rejects with
 * `unreached` in plain words, the reason kept as its cause for the log.
 */
async function ask(fetchImpl, url, options, unreached) {
  try {
    return await fetchImpl(url, options);
  } catch (e) {
    throw new Error(unreached, { cause: e });
  }
}

/**
 * The latest release: { version, app }, where app ({ version, zip, zipSha256, exeSha256 }) is what Download now needs,
 * or null when the release has no checksum file to go by. Rejects when GitHub can't be asked or has no release.
 */
export async function latestRelease({ fetchImpl = fetch } = {}) {
  const r = await ask(fetchImpl, `https://api.github.com/repos/${REPO}/releases/latest`,
    { headers: { accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(20 * SECOND) },
    'GitHub couldn\'t be reached (no internet connection?). The tracker checks again later.');
  if (!r.ok) throw plain(LATER, `GitHub answered ${r.status}`);
  // (a page in place of GitHub's answer, as a network's sign-in page gives, is no answer)
  let release;
  try {
    release = await r.json();
  } catch (e) {
    throw plain(LATER, e);
  }
  if (!release || typeof release !== 'object') {
    throw plain('The latest release could not be read. The tracker checks again later.', 'GitHub answered with no release');
  }
  const version = String(release.tag_name || '').replace(/^v/, '');
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('The latest release has no version number.');
  const zip = `RumbleTracker-${version}-win-x64.zip`;
  const sums = (release.assets || []).find((a) => a.name === 'SHA256SUMS.txt');
  // only this repository's own release files
  if (!sums || !String(sums.browser_download_url).startsWith(RELEASE_FILES)) return { version, app: null };
  // Checksums that can't be had (no answer, or a connection lost) are as none: the new version is offered all the
  // same, to get from GitHub Releases, and the next check tries again.
  let text;
  try {
    const s = await fetchImpl(sums.browser_download_url, { redirect: 'follow', signal: AbortSignal.timeout(20 * SECOND) });
    if (!s.ok) return { version, app: null };
    text = (await s.text()).slice(0, 4096);
  } catch {
    return { version, app: null };
  }
  const sumOf = (name) => text.split(/\r?\n/).map((l) => l.trim().split(/\s+/)).find((p) => p[1]?.replace(/^\*/, '') === name)?.[0];
  return { version, app: latestAppOf({ version, zip, zipSha256: sumOf(zip), exeSha256: sumOf(EXE_NAME) }) };
}

/** A release's download details, if they are well-formed: { version, zip, zipSha256, exeSha256 }, else null. */
export function latestAppOf(a) {
  if (!a || !/^\d+\.\d+\.\d+$/.test(a.version || '')) return null;
  if (a.zip !== `RumbleTracker-${a.version}-win-x64.zip`) return null;
  if (!/^[0-9a-f]{64}$/.test(a.zipSha256 || '') || !/^[0-9a-f]{64}$/.test(a.exeSha256 || '')) return null;
  return { version: a.version, zip: a.zip, zipSha256: a.zipSha256, exeSha256: a.exeSha256 };
}

export const zipUrl = (app) => `https://github.com/${REPO}/releases/download/v${app.version}/${app.zip}`;

/** Returns the bytes of the zip entry whose name ends with `/${name}` (or equals it). Deflate and stored only. */
export function zipEntry(zip, name) {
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
    if (entry !== name && !entry.endsWith(`/${name}`)) continue;
    if (zip.readUInt32LE(local) !== 0x04034b50) throw new Error(DAMAGED);
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const data = zip.subarray(start, start + compSize);
    if (method === 0) return Buffer.from(data);
    if (method === 8) {
      try {
        return inflateRawSync(data, { maxOutputLength: MAX_EXE });
      } catch {
        throw new Error(DAMAGED);
      }
    }
    throw new Error(DAMAGED);
  }
  throw new Error(DAMAGED);
}

/**
 * Downloads and verifies the release named by `app` (from latestAppOf); writes the exe into `dir`. Earlier downloads
 * there are removed. Returns the exe's path. `fetchImpl` and `url` are for tests.
 */
export async function downloadUpdate(app, dir, { fetchImpl = fetch, url = zipUrl(app), onProgress } = {}) {
  const r = await ask(fetchImpl, url, { redirect: 'follow', signal: AbortSignal.timeout(10 * MINUTE) },
    `The download couldn't reach GitHub (no internet connection?). ${GET_IT}`);
  if (!r.ok) throw plain(`The download failed. ${GET_IT}`, `GitHub answered ${r.status}`);
  const TOO_LARGE = 'The download is larger than a tracker release can be, so it was stopped.';
  let zip;
  try {
    zip = await readLimited(r, MAX_ZIP, TOO_LARGE, onProgress);
  } catch (e) {
    if (e.message === TOO_LARGE) throw e;
    throw plain(`The download stopped before it finished. ${GET_IT}`, e); // (the connection was lost on the way)
  }
  if (sha256(zip) !== app.zipSha256) throw new Error(DAMAGED);
  const exe = zipEntry(zip, EXE_NAME);
  if (sha256(exe) !== app.exeSha256) throw new Error(DAMAGED);
  const file = path.join(dir, `RumbleTracker-${app.version}.exe`);
  try {
    await rm(dir, { recursive: true, force: true });
    await mkdir(dir, { recursive: true });
    await writeFile(file, exe);
  } catch (e) {
    throw plain(`The new version couldn't be saved on this PC (is the disk full?). ${GET_IT}`, e);
  }
  return file;
}

/** Removes downloaded updates (after they were applied). */
export async function cleanUpdates(dir) {
  try {
    if ((await readdir(dir)).length) await rm(dir, { recursive: true, force: true });
  } catch {
    // none
  }
}
