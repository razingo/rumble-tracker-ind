// Report a problem keeps a log of recent errors and builds the diagnostics a player can add to an issue. Nothing is
// sent automatically. All report text goes through clean(), which removes user names in paths, account and save IDs,
// login tokens, e-mail addresses and long encoded values.
import os from 'node:os';
import { host } from './host.mjs';
import { REPO } from '../web/scripts/lib/constants.js';
import launcherLog from '../desktop/launcher/log.cjs';
import talk from '../desktop/talk.cjs';
import { ago, utcText, localText } from './report-facts.mjs';

// Repository where issues are filed. RUMBLE_ISSUES_REPO points tests of the report flow at another repository.
export const ISSUES_REPO = process.env.RUMBLE_ISSUES_REPO || REPO;

/**
 * What this tracker says of itself to a request without the key, which is the launcher looking whether a tracker is
 * there and whose: the repository, the version and two hashes (desktop/talk.cjs).
 */
export const identity = (appVersion) => ({ repo: ISSUES_REPO, appVersion, owner: talk.ownerOf(os.homedir(), process.execPath) });

const MAX_ERRORS = 30;
const MAX_PER_SOURCE = 10; // (a page that fails in a loop does not push out the server's own errors)
const MAX_MESSAGE = 500;
const STILL_HAPPENING = 10 * 60 * 1000; // an error seen in the last ten minutes is still happening

const HOME = os.homedir();
const USER = (() => {
  try {
    return os.userInfo().username;
  } catch {
    return '';
  }
})();

/** Removes personal details from text. `home` and `userName` are this PC's (given by tests). */
export function clean(text, { home = HOME, userName = USER } = {}) {
  // (the same cleaning as the log's: desktop/launcher/log.cjs)
  return launcherLog.withoutPersonal(text, home, userName).slice(0, MAX_MESSAGE * 4);
}

/**
 * An error's message in one line, for the player: a failed program's message is its name, then its last lines of
 * output, of which the last one says why ("x.py failed:\n…\nValueError: …" becomes "x.py failed: ValueError: …").
 */
export function briefError(e) {
  const lines = String(e?.message ?? e).trim().split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return lines.length > 1 ? `${lines[0]} ${lines.at(-1)}` : lines[0] || 'unknown error';
}

/**
 * Recent distinct errors, newest last; repeats increment a counter. The first time an error is seen it is also written
 * to the log (`log`, console.log: tracker.log in the exe), as the errors here are in memory only and a restart
 * forgets them.
 */
export function createErrorLog({ log = console.log } = {}) {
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
      log(`Error noted [${src}]: ${msg}`);
      const ofSource = list.filter((e) => e.source === src);
      if (ofSource.length > MAX_PER_SOURCE) list.splice(list.indexOf(ofSource[0]), 1);
      if (list.length > MAX_ERRORS) list.shift();
    },
    list: () => list.map((e) => ({ ...e })),
    clear: () => { list.length = 0; },
  };
}

/** The first line of a report: how many errors, the newest one's source and age, and how the last read went. */
export function summaryLine({ errors, scan, now = Date.now() }) {
  const newest = errors.reduce((a, e) => (!a || Date.parse(e.last) > Date.parse(a.last) ? e : a), null);
  const read = scan?.lastError ? 'last read failed' : scan?.lastScan ? `last read ok ${ago(Date.parse(scan.lastScan), now)}`
    : 'no read yet';
  const errs = errors.length ? `${errors.length} error${errors.length === 1 ? '' : 's'}, newest ${ago(Date.parse(newest.last), now)}`
    : 'no errors';
  return clean(`${errs}, ${read}`);
}

/**
 * The report's details, cleaned: { about, errors }. `about` is a summary line, the time of the report, the tracker, the
 * game and the system, in lines, with `pc` (About this PC: server/report-facts.mjs) in it; `errors` the errors noted,
 * newest first, each one whole (it can run over several lines). The page shortens them to fit a link, the oldest
 * first (web/scripts/lib/issue-report.js).
 */
export function diagnostics({ appVersion, gameBuild, data, accounts, errors, page, pc = [], scan = null, now = Date.now(), offsetMin }) {
  const newestFirst = [...errors].sort((a, b) => Date.parse(b.last) - Date.parse(a.last));
  const lines = [
    `Summary: ${summaryLine({ errors, scan, now })}`,
    `Report made: ${localText(now, offsetMin)}`,
    `App version: ${appVersion || 'unknown'}`,
    `Game build (from the save): ${gameBuild || 'unknown'}`,
    `Game data: build ${data?.dataBuild || 'unknown'}, read ${data?.dataVersion || 'unknown'}${data?.stale
      ? ', older than the game' : ''}${data?.readError ? ` (last read failed: ${clean(data.readError)})` : ''}`,
    `Accounts found: ${accounts ?? 'unknown'}`,
    `System: ${os.type()} ${os.release()} ${os.arch()}, Node ${process.versions.node}${host.attached ? ' (standalone exe)' : ''}`,
    ...pc,
    ...(page ? [`Page: ${clean(page).slice(0, 200)}`] : []),
    '',
    errors.length ? `Recent errors (${errors.length}), newest first:` : 'Recent errors: none',
  ];
  return { about: lines.map(clean).join('\n'), errors: newestFirst.map((e) => clean(errorText(e, now))) };
}

/** One error: its source and message, how often, when first and last (in UTC) and whether it is still happening. */
function errorText(e, now) {
  const last = Date.parse(e.last);
  const still = now - last <= STILL_HAPPENING ? 'still happening' : `not seen since ${ago(last, now)}`;
  const when = e.count > 1 ? `x${e.count}, first ${utcText(Date.parse(e.first))}, last ${utcText(last)}` : utcText(last);
  return `- [${e.source}] ${e.message} (${when}; ${still})`;
}
