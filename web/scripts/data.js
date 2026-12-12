// The tracker's state as the page has it: asking the server for it, at the pace the page needs, and sending a change
// the player made, after which the page is brought up to date. One place for it, so that every tab saves the same way:
// save(), and the page then shows what the tracker kept. It knows nothing of the tabs or of the page's elements: what
// is drawn hears of new state through onState().
// What is asked and what is drawn are kept apart: a tab that fails to draw is told as such (not as a lost connection),
// and drawn again at the next refresh; and a refresh, whatever happens in it, always sets the next one.
import { WAIT, getJson, post, state, setTables, setState, resetTableCaches, ui, reportError } from './core.js';
import { SECOND, MINUTE, SCAN_MS } from './lib/constants.js';

/** Loads the game tables every tab uses: the rules and the minis. */
export async function loadTables() {
  const [rules, minis] = await Promise.all([
    getJson('/static/rules.json', 'the game rules'),
    getJson('/static/minis.json', 'the list of minis'),
  ]);
  setTables(rules, minis);
}

const START_TRIES = 3;
/**
 * Loads the game tables as the page starts. One the tracker did not answer, or refused, is tried again: up to
 * START_TRIES times, WAIT.startRetry apart, `waiting()` being told before each wait. Other errors are thrown at once.
 */
export async function loadTablesAtStart(waiting = () => {}) {
  for (let tries = 1; ; tries++) {
    try {
      return await loadTables();
    } catch (e) {
      if (!(e.lost || e.timeout || e.status) || tries >= START_TRIES) throw e;
      waiting();
      await new Promise((r) => { setTimeout(r, WAIT.startRetry); });
    }
  }
}

// The game tables the page has are those of one of the tracker's loads of them (dataStatus.tablesId, which changes at
// every load, also of game data that names no version). When the tracker has loaded others, the page loads them too
// before it draws; one that fails is tried again at every refresh, and said in the status line after a few.
export const TABLES_FAILED = 'The new game data could not be loaded into this page. Press F5 to load the page again.';
const TABLES_TRIES = 3;
let tablesFrom = null; // the tracker's load the page's tables are from
let tablesFailed = 0; // failed loads in a row
/** Loads the tables of the tracker's load `wanted` when the page has others. Returns whether it loaded them. */
async function tablesInStep(wanted) {
  if (wanted == null || wanted === tablesFrom) return false;
  try {
    await loadTables();
    resetTableCaches();
    tablesFrom = wanted;
    tablesFailed = 0;
    return true;
  } catch {
    tablesFailed++; // (the page keeps the tables it has, and tries again at the next refresh)
    return false;
  }
}

// What hears of the state: each is called with what a refresh brought.
//   'new'      another state than the page had (`changed`: whether it is another revision or account, so that what is
//              drawn from it is to be drawn again)
//   'live'     the same state, with its live parts (the last read, problems, the update) as they are now
//   'error'    the tracker did not answer; state.connError says why
//   'status'   what the status line says changed, after a tab failed to draw or drew again (state.drawError)
//   'version'  the tracker is another version than the page: the page is to be loaded again
const listeners = [];
export const onState = (fn) => { listeners.push(fn); };
export const DRAW_FAILED = 'Part of this tab could not be drawn. The page tries again at the next refresh; Report a problem has '
  + 'the details.';
let drawFailed = false; // the last drawing threw: the next refresh draws again
/** Tells each listener; one that throws (a tab that fails to draw) is reported, and does not stop the others. */
function tell(what, more = {}) {
  let failed = null;
  for (const fn of listeners) {
    try {
      fn(what, more);
    } catch (e) {
      failed ??= e;
    }
  }
  if (failed) reportError(failed);
  if (what !== 'new' && what !== 'live') return;
  const was = drawFailed;
  drawFailed = !!failed;
  if (state) state.drawError = drawFailed ? DRAW_FAILED : null;
  if (was !== drawFailed) tell('status');
}

// State that changes without a new revision (the server's liveState).
export const LIVE_FIELDS = ['lastScan', 'lastError', 'problems', 'gameRunning', 'update', 'launcherAsking', 'closeWindow',
  'restores', 'showTab'];

// A window can lose its tracker: the tracker restarted with another key (it refuses this window's key, for good), or
// it moved to another port or quit (nothing answers). The page then says so, and stops asking (lost key) or asks once a
// minute (no answer), in case it comes back.
const REFUSALS = 3; // refusals of the key in a row
let refused = 0;
let silentSince = null; // when the tracker stopped answering
let lost = null; // 'key' | 'gone' | null
/** Why the window lost its tracker ('key': it refuses this window; 'gone': no answer for a minute), or null. */
export const lostTracker = () => lost;
function noted(e) {
  if (e.code === 'not_this_window') {
    if (++refused >= REFUSALS) lost = 'key';
    return;
  }
  refused = 0;
  // (while an update installs, the tracker restarts: the update's pop-up says so)
  if (!(e.lost || e.timeout) || state?.update?.state === 'restarting') {
    silentSince = null;
    return;
  }
  silentSince ??= Date.now();
  if (Date.now() - silentSince >= WAIT.lost) lost = 'gone';
}

// An answer that comes in after a later request was made is left out: it was asked before the account was switched
// or a backup restored, and would put the page back to what it showed then.
let asked = 0;
let failure = null; // why the tracker did not answer while the page has no state yet (the status line says it)
/** Why the tracker did not answer when the page has nothing to show yet, or null. */
export const noAnswer = () => failure;
export const NOT_ANSWERED = 'The tracker did not answer in time. The page keeps asking.';
/**
 * Asks the tracker for its state and takes it over. With `fresh`, what the page has is let go of first, so the whole
 * state is asked for whatever its revision (after a restore, or for another account).
 */
export async function refresh({ fresh = false } = {}) {
  if (fresh) setState(null);
  const mine = ++asked;
  let s;
  try {
    const q = new URLSearchParams();
    if (ui.account) q.set('account', ui.account);
    // Given the revision the page has (and its draft's), the server answers an unchanged state with the live fields
    // only.
    if (state && !state.connError) {
      q.set('rev', String(state.rev));
      q.set('for', String(state.account));
      q.set('draft', String(state.draft?.draftRev ?? 0));
    }
    q.set('lean', '1'); // (without the PvP log: the PvP tab asks for that apart, pvp.js)
    s = await getJson(`/api/state?${q}`, 'the tracker\'s state');
  } catch (e) {
    if (mine !== asked) return;
    noted(e);
    const why = e.timeout ? NOT_ANSWERED : e.message;
    if (state) state.connError = why;
    else failure = why;
    tell('error');
    return;
  }
  if (mine !== asked) return;
  refused = 0;
  silentSince = null;
  lost = null;
  if (s.unchanged && state) {
    for (const k of LIVE_FIELDS) state[k] = s[k];
    state.connError = null;
    // (tables that failed to load are tried again; a tab that failed to draw is drawn again)
    const reloaded = await tablesInStep(state.dataStatus?.tablesId);
    if (mine !== asked) return;
    state.tablesError = tablesFailed >= TABLES_TRIES ? TABLES_FAILED : null;
    if (reloaded || drawFailed) tell('new', { changed: true });
    else tell('live');
    return;
  }
  // After an update the tracker is a new version, so its page is to be loaded.
  if (state?.appVersion && s.appVersion && s.appVersion !== state.appVersion) {
    tell('version');
    return;
  }
  // The game data was read again, so reload the tables before anything is drawn. (The first answer is of the tables
  // the page loaded as it started.)
  const wanted = s.dataStatus?.tablesId ?? null;
  let reloaded = false;
  if (tablesFrom === null) tablesFrom = wanted;
  else reloaded = await tablesInStep(wanted);
  // (a newer request, as for another account picked meanwhile, has answered: this one is no longer what is shown)
  if (mine !== asked) return;
  const changed = !state || s.rev !== state.rev || s.account !== state.account || reloaded || drawFailed;
  setState(s);
  failure = null;
  ui.account = s.account;
  state.connError = null;
  state.tablesError = tablesFailed >= TABLES_TRIES ? TABLES_FAILED : null;
  tell('new', { changed });
}

/**
 * Sends a change the player made, then brings the page up to date, and resolves with the tracker's answer. When the
 * tracker does not take the change, nothing is asked anew: this rejects with the reason, a sentence to show as it is.
 */
export async function save(url, body) {
  const answer = await post(url, body);
  await refresh();
  return answer;
}

// The page asks for the state every 5 seconds, every 60 seconds while its window is minimized or hidden, and every
// second while an update downloads, so the progress bar moves. While the server reads the save (every SCAN_MS, while
// the game runs and shortly after), it asks just after each read, so "last read" counts up from "just now". Once the
// tracker has not answered for a minute, it asks once a minute.
const POLL_MS = 5 * SECOND, POLL_HIDDEN_MS = MINUTE, POLL_UPDATE_MS = SECOND;
const AFTER_READ_MS = 300; // the read itself takes up to about 0.1 s
/** How long to wait before the state is asked for again, in ms. */
export function nextRefreshMs(now = Date.now(), hidden = !!globalThis.document?.hidden) {
  if (lost === 'gone') return WAIT.lostPoll;
  if (WAIT.poll) return WAIT.poll;
  if (state?.update?.state === 'downloading') return POLL_UPDATE_MS;
  if (hidden) return POLL_HIDDEN_MS;
  const wait = Date.parse(state?.lastScan || '') + SCAN_MS + AFTER_READ_MS - now;
  // when the reads stop (the game closed) or are late, the usual pace
  return wait > 0 && wait <= SCAN_MS + AFTER_READ_MS ? wait : POLL_MS;
}
let timer = null;
/**
 * Asks for the state again and again, at the pace above, counted from now. The next time is set whatever the refresh
 * did; a window the tracker refuses for good asks no more.
 */
export function keepRefreshing() {
  clearTimeout(timer);
  if (lost === 'key') return;
  timer = setTimeout(async () => {
    try {
      await refresh();
    } catch (e) {
      reportError(e);
    } finally {
      keepRefreshing();
    }
  }, nextRefreshMs());
}
