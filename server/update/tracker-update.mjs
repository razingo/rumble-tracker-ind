// A newer version of the tracker, from finding it to installing it. It is looked for on GitHub (the latest release of
// the tracker's repository) at start, when the window opens and once a day, unless that is turned off in Settings; the
// only thing sent is the request itself. A newer version shows the update pop-up (and one notification). "Later" hides
// the pop-up for a day, or until a newer release, across restarts. "Download now", in a released exe only (one built
// by hand is told of a new version and left as it is), downloads and checks it (appupdate.mjs), has the launcher
// install it, and stops once the new version runs. A download can be cancelled; one that failed can be tried again.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { latestRelease, downloadUpdate, installNotices, MANUAL, GITHUB } from './appupdate.mjs';
import { RELEASE_KEY } from './signature.mjs';
import { useProxy } from './proxy.mjs';
import { compareVersions } from '../game/model.mjs';
import { host } from '../host.mjs';
import { readJson, writeJson, isRecord } from '../store.mjs';
import { MINUTE, DAY } from '../../web/scripts/lib/constants.js';

export const CHECK_AGAIN_MS = 5 * MINUTE; // a check asked for by the page (checkIfDue), at the soonest
export const AFTER_FAILURE_MS = 30 * MINUTE; // and after a check that failed
export const LATER_MS = DAY; // how long Later hides the pop-up

/**
 * Where the update is looked for, and the key its checksums must be signed with: GitHub and the release key, except
 * in a test build (tools/build-release.mjs --test-build), where RUMBLE_TEST_GITHUB names a stand-in on this PC and
 * RUMBLE_TEST_KEY the file of its public key. A released exe never reads them.
 */
export function updateSources(ctx, env = process.env) {
  if (!ctx.testBuild || !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(env.RUMBLE_TEST_GITHUB || '')) {
    return { sources: GITHUB, key: RELEASE_KEY };
  }
  let key = RELEASE_KEY;
  try {
    if (env.RUMBLE_TEST_KEY) key = readFileSync(env.RUMBLE_TEST_KEY, 'utf8');
  } catch {
    // the release key, which the stand-in's files are not signed with
  }
  return { sources: { api: env.RUMBLE_TEST_GITHUB, site: env.RUMBLE_TEST_GITHUB }, key };
}

/**
 * The tracker's update. onNews() runs when a newer version is first seen; shutdown(reason) stops the tracker cleanly
 * once the new version runs. latest() and download() reach GitHub (appupdate.mjs); tests hand in their own, and a
 * `proxy()` that sets none.
 */
export function createTrackerUpdate(ctx, { onNews = () => {}, shutdown = () => {}, latest = latestRelease,
  download = downloadUpdate, applyDelay = 1500, now = Date.now, proxy = useProxy, sources = null,
  exeDir = path.dirname(process.execPath) } = {}) {
  const where = sources || updateSources(ctx);
  // what was found (newVersion, latestApp: the checksums for downloading it, manual: why it can only be had from
  // GitHub Releases), when it was last looked for, why that failed and when the next check may be, and a download:
  // its state (null, 'downloading', 'restarting' or 'failed'), error and progress
  const u = { newVersion: null, latestApp: null, manual: null, lastCheck: null, checkError: null, notBefore: 0,
    retryAfter: 0, state: null, error: null, done: 0, total: 0 };
  let last = null; // GitHub's last answer and its tag, so an unchanged one is not sent again
  let later = null; // { version, until }: Later, kept in the data folder
  let laterRead = false;
  let cancel = null; // stops the download under way
  const busy = () => u.state === 'downloading' || u.state === 'restarting';
  let running = null;
  let proxySet = null;
  const LATER_FILE = path.join(ctx.paths.STATE, 'update-later.json');

  async function readLater() {
    if (laterRead) return;
    laterRead = true;
    const saved = await readJson(LATER_FILE, null).catch(() => null);
    if (isRecord(saved) && typeof saved.version === 'string' && Number.isFinite(saved.until)) later = saved;
  }
  const laterHides = () => !!later && later.version === u.newVersion && now() < later.until;

  // A version found, or none. Another version than the one a download failed for starts afresh.
  function found(newVersion, latestApp, manual) {
    if (newVersion !== u.newVersion && !busy()) Object.assign(u, { state: null, error: null, done: 0, total: 0 });
    Object.assign(u, { newVersion, latestApp, manual });
  }

  async function run() {
    await readLater();
    if (!ctx.user.appSettings.checkUpdates) {
      if (u.newVersion) {
        found(null, null, null);
        ctx.bump();
      }
      return;
    }
    proxySet ??= proxy().catch(() => null);
    await proxySet;
    u.lastCheck = new Date(now()).toISOString();
    try {
      const release = await latest({ sources: where.sources, key: where.key, etag: last?.etag, previous: last });
      last = release;
      const newer = ctx.appVersion && compareVersions(release.version, ctx.appVersion) > 0;
      const newVersion = newer ? release.version : null;
      const latestApp = newer ? release.app : null;
      const manual = newer && !latestApp ? release.manual || null : null;
      u.checkError = null;
      u.notBefore = 0;
      u.retryAfter = 0;
      if (newVersion === u.newVersion && manual === u.manual
        && JSON.stringify(latestApp) === JSON.stringify(u.latestApp)) return;
      const first = newVersion && newVersion !== u.newVersion;
      found(newVersion, latestApp, manual);
      ctx.bump();
      if (first) onNews();
    } catch (e) {
      // (offline, or GitHub not answering: Settings says so in plain words, the log has why. GitHub busy says when
      // it may be asked again, and the checks wait at least that long; the page's checks wait half an hour.)
      u.checkError = e.message;
      u.notBefore = now() + Math.max(e.retryAfter || 0, AFTER_FAILURE_MS);
      u.retryAfter = e.retryAfter || 0;
      console.log(`Update check failed: ${e.message}${e.cause ? ` (${e.cause.message})` : ''}`);
      ctx.bump();
    }
  }

  /** An update that didn't work: the page says `message`; the log and the problem list have `why` too. */
  function fail(message, why) {
    const detail = why ? `${message} (${why})` : message;
    console.log(`App update failed: ${detail}`);
    ctx.errorLog.add('app update', detail);
    Object.assign(u, { state: 'failed', error: message });
    ctx.bump();
  }

  /** Runs one check, or joins the one running. A check GitHub asked to wait for waits. */
  function check() {
    if (u.retryAfter && now() < u.notBefore) return Promise.resolve();
    running ??= run().finally(() => { running = null; });
    return running;
  }

  return {
    check,

    /** The page's check when its window comes into view: only when the last one is a few minutes old. */
    async checkIfDue() {
      const lastAt = Date.parse(u.lastCheck || '') || 0;
      if (now() - lastAt > CHECK_AGAIN_MS && now() >= u.notBefore) await check();
    },

    /** Later in the update pop-up: hides it for a day, or until a newer version is found, also after a restart. */
    async later() {
      if (!u.newVersion) return;
      later = { version: u.newVersion, until: now() + LATER_MS };
      laterRead = true;
      ctx.bump();
      await writeJson(LATER_FILE, later).catch((e) => console.log(`Later could not be kept: ${e.message}`));
    },

    /** Download now, or Try again after a failure: [status, body]. The download goes on after the answer. */
    async start() {
      // Try again looks at the release once more first: one whose files were put right since, under the same version,
      // is then the one downloaded, and not the one that failed.
      if (u.state === 'failed') await check();
      const app = ctx.official ? u.latestApp : null;
      if (!app || app.version !== u.newVersion) return [409, { error: 'No update to install.' }];
      if (busy()) return [200, { ok: true }];
      Object.assign(u, { state: 'downloading', error: null, done: 0, total: 0 });
      ctx.bump();
      const stop = new AbortController();
      cancel = () => stop.abort();
      (async () => {
        try {
          console.log(`App update: downloading ${app.version}`);
          const exe = await download(app, ctx.paths.UPDATE, { sources: where.sources, signal: stop.signal,
            spaceIn: [ctx.paths.UPDATE, ...(ctx.standalone ? [exeDir] : [])],
            onProgress: (done, total) => Object.assign(u, { done, total }) });
          cancel = null;
          u.state = 'restarting';
          ctx.bump();
          // A moment for the page to show it, then the launcher swaps the exe and starts it, and this instance stops
          // cleanly once the new one says it runs (the launcher puts this one back when it doesn't).
          await new Promise((r) => setTimeout(r, applyDelay));
          // (the new version's licence texts next to the exe; the exe has its own copy, so a failure is only noted)
          await installNotices(path.join(ctx.paths.UPDATE, 'notices'), exeDir)
            .catch((e) => console.log(`App update: the notices could not be written next to the exe: ${e.message}`));
          await host.applyUpdate({ exe, version: app.version, sha256: app.exeSha256 });
          shutdown(`App update: restarting as ${app.version}`);
        } catch (e) {
          cancel = null;
          if (e.kind === 'cancelled') {
            console.log('App update: the download was cancelled');
            Object.assign(u, { state: null, error: null, done: 0, total: 0 });
            ctx.bump();
            return;
          }
          fail(e.message, e.cause?.message);
        }
      })();
      return [200, { ok: true }];
    },

    /** Cancel in the pop-up: stops the download (not the install, once it began). */
    cancel() {
      if (u.state !== 'downloading' || !cancel) return [409, { error: 'There is no download to cancel.' }];
      cancel();
      return [200, { ok: true }];
    },

    /** The newer version found, or null. */
    get newVersion() {
      return u.newVersion;
    },

    /**
     * For the page: { version, auto, manual, state, error, later, done, total }, or null when this is the latest.
     * `manual` says why the new version can only be had from GitHub Releases (in an exe that installs updates).
     */
    view() {
      if (!u.newVersion) return null;
      return {
        version: u.newVersion,
        auto: ctx.official && !!u.latestApp, // can download and install itself
        manual: ctx.official && !u.latestApp && u.manual ? MANUAL[u.manual] || null : null,
        state: u.state, error: u.error, later: laterHides(), done: u.done, total: u.total,
      };
    },

    /** For Settings: when a newer version was last looked for, and why that failed if it did. */
    settingsView: () => ({ lastUpdateCheck: u.lastCheck, updateCheckError: u.checkError }),
  };
}
