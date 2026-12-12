// The facts about this PC and this run that a problem report carries (server/report.mjs puts them in its text).
// Nothing here names the Windows user or gives a full path: a place is told by its kind (Downloads, OneDrive, temp,
// zip, ...), a time as a length ago.
import os from 'node:os';
import path from 'node:path';
import { statfs } from 'node:fs/promises';
import { host } from './host.mjs';
import { regQuery } from './platform/windows/registry.mjs';

const MINUTE = 60 * 1000;

/**
 * The kind of place `p` is: 'inside a zip', 'temp', 'OneDrive', 'Downloads', 'Desktop', 'Documents', 'Program Files',
 * 'your user folder', 'a network share' or 'another place'. Never the path. `home` and `env` are this PC's (given by
 * tests).
 */
export function pathKind(p, { home = os.homedir(), env = process.env } = {}) {
  if (!p) return 'unknown';
  const w = path.win32;
  const whole = (x) => w.resolve(String(x)).replace(/[\\/]+$/, '').toLowerCase();
  const full = whole(p);
  const parts = full.split('\\');
  if (parts.some((s) => /^temp\d+_.*\.zip$/.test(s))) return 'inside a zip';
  const temps = [env.TEMP, env.TMP, env.LOCALAPPDATA && w.join(env.LOCALAPPDATA, 'Temp')].filter(Boolean).map(whole);
  if (temps.some((t) => full === t || full.startsWith(`${t}\\`))) return 'temp';
  if (parts.some((s) => s.startsWith('onedrive'))) return 'OneDrive';
  if (parts.includes('downloads')) return 'Downloads';
  if (parts.includes('desktop')) return 'Desktop';
  if (parts.includes('documents')) return 'Documents';
  if (parts.some((s) => s === 'program files' || s === 'program files (x86)')) return 'Program Files';
  if (full.startsWith('\\\\')) return 'a network share';
  if (home && (full === whole(home) || full.startsWith(`${whole(home)}\\`))) return 'your user folder';
  return 'another place';
}

/** "4 min ago", "2 h ago", "3 days ago", "just now"; `at` and `now` in ms. */
export function ago(at, now) {
  if (now - at < MINUTE) return 'just now';
  const min = Math.round((now - at) / MINUTE);
  if (min < 90) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

/** "2026-12-12 14:03:22" for a moment, in UTC, with no milliseconds. */
export const utcText = (at) => `${new Date(at).toISOString().slice(0, 19).replace('T', ' ')} UTC`;

/**
 * The moment as the player's clock shows it, with the offset: "2026-12-12 14:03:22 (UTC+01:00)". `offsetMin` is minutes
 * east of UTC (the clock's own, unless a test gives one).
 */
export function localText(at, offsetMin = -new Date(at).getTimezoneOffset()) {
  const shifted = new Date(at + offsetMin * MINUTE).toISOString().slice(0, 19).replace('T', ' ');
  const abs = Math.abs(offsetMin);
  const sign = offsetMin < 0 ? '-' : '+';
  return `${shifted} (UTC${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')})`;
}

/** The Edge WebView2 runtime's version from what `reg query` printed for its key (a `pv` value), or null. */
export function parseWebView2(output) {
  const m = /^\s*pv\s+REG_SZ\s+(\d+(?:\.\d+)+)\s*$/im.exec(String(output || ''));
  return m ? m[1] : null;
}

const WEBVIEW2 = '{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';
const WEBVIEW2_KEYS = [`HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\EdgeUpdate\\Clients\\${WEBVIEW2}`,
  `HKLM\\SOFTWARE\\Microsoft\\EdgeUpdate\\Clients\\${WEBVIEW2}`, `HKCU\\Software\\Microsoft\\EdgeUpdate\\Clients\\${WEBVIEW2}`];
let webView2Known; // (read once: it does not change while the tracker runs)
/** The WebView2 runtime's version, or null when Windows has none. */
export function webView2Version() {
  webView2Known ??= (async () => {
    for (const key of WEBVIEW2_KEYS) {
      const { out } = await regQuery([key, '/v', 'pv']);
      const v = parseWebView2(out);
      if (v) return v;
    }
    return null;
  })().catch(() => null);
  return webView2Known;
}

/** Bytes as "12.3 GB". */
export const gigabytes = (bytes) => `${(bytes / 1024 ** 3).toFixed(1)} GB`;

/** "3 h 5 min" for a number of seconds a program has run. */
export function upFor(seconds) {
  const min = Math.floor(seconds / 60);
  if (min < 1) return 'under a minute';
  const h = Math.floor(min / 60);
  return h ? `${h} h ${min % 60} min` : `${min} min`;
}

/** The app settings that are not as they start: [`name: value`]. */
export function changedSettings(app, notify, given) {
  const out = [];
  if (app?.closeWindow && app.closeWindow !== 'ask') out.push(`closing the window: ${app.closeWindow}`);
  if (app?.checkUpdates === false) out.push('update checks: off');
  if (given) out.push('game folder given by hand');
  const on = Object.entries(notify || {}).filter(([, v]) => v === true).map(([k]) => k);
  if (on.length) out.push(`notifications on: ${on.join(', ')}`);
  return out;
}

/**
 * The lines of "About this PC", from the context `ctx` (what the tracker knows) and `now`. `env`, `home` and
 * `webview2` (a version, or null; read from Windows when not given) are this PC's, given by tests.
 */
export async function pcFacts(ctx, { now = Date.now(), home = os.homedir(), env = process.env, exe = process.execPath,
  gameFolder = '', givenFolder = '', webview2 } = {}) {
  const standalone = host.attached;
  const wv = standalone ? (webview2 === undefined ? await webView2Version() : webview2) : undefined;
  const free = await statfs(ctx.paths.DATA).then((s) => gigabytes(s.bavail * s.bsize), () => null);
  const running = ctx.game?.running?.();
  const upd = ctx.appUpdate?.settingsView?.() || {};
  const set = changedSettings(ctx.user?.appSettings, ctx.user?.notifySettings, givenFolder);
  return [
    standalone ? `Program: the standalone exe, in ${pathKind(exe, { home, env })}` : 'Program: run from source (Node)',
    ...(standalone ? [`WebView2: ${wv ? `runtime ${wv}` : 'not found'}`,
      'PowerShell language mode: full (the exe does not start when it is locked down)'] : []),
    `Game: ${gameFolder ? `found, in ${pathKind(gameFolder, { home, env })}` : 'not found'}, ${running === true ? 'running now'
      : running === false ? 'not running' : 'running not known'}`,
    `Tracker's folder: ${pathKind(ctx.paths.DATA, { home, env })}${free ? `, ${free} free` : ''}`,
    `Locale: ${Intl.DateTimeFormat().resolvedOptions().locale}`,
    `Settings not at their start: ${set.length ? set.join('; ') : 'none'}`,
    `Last update check: ${upd.lastUpdateCheck ? `${ago(Date.parse(upd.lastUpdateCheck), now)}${upd.updateCheckError
      ? ', failed' : ', ok'}` : 'none yet'}`,
    `Tracker running for: ${upFor(process.uptime())}`,
  ];
}

/** The one line of the log at a start: version, Windows build, where the exe is, whether the game was found. */
export const startLine = ({ version, exe, gameFound, standalone, home, env }) => `Started: version ${version || 'unknown'}, `
  + `${os.type()} ${os.release()} ${os.arch()}, ${standalone ? `exe in ${pathKind(exe, { home, env })}` : 'from source'}, `
  + `game ${gameFound ? 'found' : 'not found'}`;
