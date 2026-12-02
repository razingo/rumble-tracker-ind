// A newer version of the tracker, from finding it to installing it. It is looked for on GitHub (the latest release of
// the tracker's repository) at start, when the window opens and once a day, unless that is turned off in Settings; the
// only thing sent is the request itself. A newer version shows the update pop-up (and one notification). "Later" hides
// the pop-up for that version until the tracker restarts. "Download now", in a released exe only (one built by hand is
// told of a new version and left as it is), downloads and checks it (appupdate.mjs), has the launcher install it, then
// stops so the new version can start. A download that failed says so until it is tried again, or a newer version is
// found: that one starts afresh.
import { latestRelease, downloadUpdate } from './appupdate.mjs';
import { compareVersions } from '../game/model.mjs';
import { host } from '../host.mjs';
import { MINUTE } from '../../web/scripts/lib/constants.js';

export const CHECK_AGAIN_MS = 5 * MINUTE; // a check asked for by the page (checkIfDue), at the soonest

/**
 * The tracker's update. onNews() runs when a newer version is first seen; shutdown(reason) stops the tracker cleanly
 * once the launcher has the new version. latest() and download() reach GitHub (appupdate.mjs); tests hand in their own.
 */
export function createTrackerUpdate(ctx, { onNews = () => {}, shutdown = () => {}, latest = latestRelease,
  download = downloadUpdate, applyDelay = 1500, now = Date.now } = {}) {
  // what was found (newVersion, latestApp: the checksums for downloading it), when it was last looked for and why that
  // failed, and a download: its state (null, 'downloading', 'restarting' or 'failed'), error and progress
  const u = { newVersion: null, latestApp: null, lastCheck: null, checkError: null,
    state: null, error: null, later: null, done: 0, total: 0 };
  const busy = () => u.state === 'downloading' || u.state === 'restarting';
  let running = null;

  // A version found, or none. Another version than the one a download failed for starts afresh.
  function found(newVersion, latestApp) {
    if (newVersion !== u.newVersion && !busy()) Object.assign(u, { state: null, error: null, done: 0, total: 0 });
    Object.assign(u, { newVersion, latestApp });
  }

  async function run() {
    if (!ctx.user.appSettings.checkUpdates) {
      if (u.newVersion) {
        found(null, null);
        ctx.bump();
      }
      return;
    }
    u.lastCheck = new Date(now()).toISOString();
    try {
      const release = await latest();
      const newer = ctx.appVersion && compareVersions(release.version, ctx.appVersion) > 0;
      const newVersion = newer ? release.version : null;
      const latestApp = newer ? release.app : null;
      u.checkError = null;
      if (newVersion === u.newVersion && JSON.stringify(latestApp) === JSON.stringify(u.latestApp)) return;
      const first = newVersion && newVersion !== u.newVersion;
      found(newVersion, latestApp);
      ctx.bump();
      if (first) onNews();
    } catch (e) {
      // (offline, or GitHub not answering: Settings says so in plain words, the log has why; the next check tries
      // again)
      u.checkError = e.message;
      console.log(`Update check failed: ${e.message}${e.cause ? ` (${e.cause.message})` : ''}`);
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

  /** Runs one check, or joins the one running. */
  function check() {
    running ??= run().finally(() => { running = null; });
    return running;
  }

  return {
    check,

    /** The page's check when its window comes into view: only when the last one is a few minutes old. */
    async checkIfDue() {
      const last = Date.parse(u.lastCheck || '') || 0;
      if (now() - last > CHECK_AGAIN_MS) await check();
    },

    /** Later in the update pop-up: hides it for this version until the tracker restarts. */
    later() {
      u.later = u.newVersion;
      ctx.bump();
    },

    /** Download now: [status, body]. The download goes on after the answer; view() tells how it does. */
    async start() {
      const app = ctx.official ? u.latestApp : null;
      if (!app || app.version !== u.newVersion) return [409, { error: 'No update to install.' }];
      if (busy()) return [200, { ok: true }];
      Object.assign(u, { state: 'downloading', error: null, done: 0, total: 0 });
      ctx.bump();
      (async () => {
        try {
          console.log(`App update: downloading ${app.version}`);
          const exe = await download(app, ctx.paths.UPDATE, { onProgress: (done, total) => Object.assign(u, { done, total }) });
          u.state = 'restarting';
          ctx.bump();
          // A moment for the page to show it, then the launcher swaps the exe and this instance stops cleanly.
          await new Promise((r) => setTimeout(r, applyDelay));
          await host.applyUpdate({ exe, version: app.version, sha256: app.exeSha256 });
          shutdown(`App update: restarting as ${app.version}`);
        } catch (e) {
          fail(e.message, e.cause?.message);
        }
      })();
      return [200, { ok: true }];
    },

    /** The newer version found, or null. */
    get newVersion() {
      return u.newVersion;
    },

    /** For the page: { version, auto, state, error, later, done, total }, or null when this is the latest. */
    view() {
      if (!u.newVersion) return null;
      return {
        version: u.newVersion,
        auto: ctx.official && !!u.latestApp, // can download and install itself
        state: u.state, error: u.error, later: u.later === u.newVersion, done: u.done, total: u.total,
      };
    },

    /** For Settings: when a newer version was last looked for, and why that failed if it did. */
    settingsView: () => ({ lastUpdateCheck: u.lastCheck, updateCheckError: u.checkError }),
  };
}
