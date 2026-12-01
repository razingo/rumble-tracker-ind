// Report a problem keeps a log of recent errors and builds the diagnostics a player can add to an issue. Nothing is
// sent automatically. All report text goes through clean(), which removes user names in paths, account and save IDs,
// login tokens, e-mail addresses and long encoded values.
import os from 'node:os';
import { host } from './host.mjs';
import { REPO } from '../web/scripts/lib/constants.js';

// Repository where issues are filed. RUMBLE_ISSUES_REPO points tests of the report flow at another repository.
export const ISSUES_REPO = process.env.RUMBLE_ISSUES_REPO || REPO;

const MAX_ERRORS = 30;
const MAX_MESSAGE = 500;

const HOME = os.homedir();
const USER = (() => {
  try {
    return os.userInfo().username;
  } catch {
    return '';
  }
})();
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Removes personal details from text. `home` and `userName` are this PC's (given by tests). */
export function clean(text, { home = HOME, userName = USER } = {}) {
  let s = String(text ?? '');
  // (only whole folder names: a word that happens to be the name, or a folder that only starts with it, stays)
  const end = '(?=[\\\\/]|$|["\'\\s:;,)])';
  for (const h of home ? [home, home.replace(/\\/g, '/')] : []) s = s.replace(new RegExp(escapeRe(h) + end, 'gi'), '~');
  if (userName) s = s.replace(new RegExp(`(?<=[\\\\/])${escapeRe(userName)}${end}`, 'gi'), '<user>');
  return s
    .replace(/eyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]*/g, '<token>')                 // JWTs (login / state tokens)
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '<email>')
    .replace(/\b[0-9a-f]{32}\b/gi, '<id>')                                  // account, save and unit IDs
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<id>')
    .replace(/[A-Za-z0-9+/=_-]{60,}/g, '<data>')                              // base64 save values
    .slice(0, MAX_MESSAGE * 4);
}

/**
 * An error's message in one line, for the player: a failed program's message is its name, then its last lines of
 * output, of which the last one says why ("x.py failed:\n…\nValueError: …" becomes "x.py failed: ValueError: …").
 */
export function briefError(e) {
  const lines = String(e?.message ?? e).trim().split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return lines.length > 1 ? `${lines[0]} ${lines.at(-1)}` : lines[0] || 'unknown error';
}

/** Recent distinct errors, newest last; repeats increment a counter. */
export function createErrorLog() {
  const list = [];
  return {
    add(source, message) {
      const msg = clean(message).slice(0, MAX_MESSAGE).trim();
      if (!msg) return;
      const src = clean(source).slice(0, 40);
      const t = new Date().toISOString();
      const same = list.find((e) => e.source === src && e.message === msg);
      if (same) {
        same.count++;
        same.last = t;
        return;
      }
      list.push({ source: src, message: msg, first: t, last: t, count: 1 });
      if (list.length > MAX_ERRORS) list.shift();
    },
    list: () => list.map((e) => ({ ...e })),
    clear: () => { list.length = 0; },
  };
}

/**
 * The report's details, cleaned: { about, errors }. `about` is the tracker, the game and the system, in lines;
 * `errors` the errors noted, oldest first, each one whole (it can run over several lines). The page shortens them
 * to fit a link (web/scripts/lib/issue-report.js).
 */
export function diagnostics({ appVersion, gameBuild, data, accounts, errors, page }) {
  const lines = [
    `App version: ${appVersion || 'unknown'}`,
    `Game build (from the save): ${gameBuild || 'unknown'}`,
    `Game data: build ${data?.dataBuild || 'unknown'}, read ${data?.dataVersion || 'unknown'}${data?.stale
      ? ', older than the game' : ''}${data?.readError ? ` (last read failed: ${clean(data.readError)})` : ''}`,
    `Accounts found: ${accounts ?? 'unknown'}`,
    `System: ${os.type()} ${os.release()} ${os.arch()}, Node ${process.versions.node}${host.attached ? ' (standalone exe)' : ''}`,
    ...(page ? [`Page: ${clean(page).slice(0, 200)}`] : []),
    '',
    errors.length ? `Recent errors (${errors.length}):` : 'Recent errors: none',
  ];
  return { about: lines.map(clean).join('\n'),
    errors: errors.map((e) => clean(`- [${e.source}] ${e.message}${e.count > 1 ? ` (x${e.count}, last ${e.last})` : ''} (${e.first})`)) };
}
