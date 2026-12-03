// The tracker's state as the page has it: asking the server for it, at the pace the page needs, and sending a change
// the player made, after which the page is brought up to date. One place for it, so that every tab saves the same way:
// save(), and the page then shows what the tracker kept. It knows nothing of the tabs or of the page's elements: what
// is drawn hears of new state through onState().
import { getJson, post, state, setTables, setState, resetTableCaches, ui } from './core.js';
import { SECOND, MINUTE, SCAN_MS } from './lib/constants.js';

/** Loads the game tables every tab uses: the rules and the minis. */
export async function loadTables() {
  const [rules, minis] = await Promise.all([
    getJson('/static/rules.json', 'the game rules'),
    getJson('/static/minis.json', 'the list of minis'),
  ]);
  setTables(rules, minis);
}

/** After the game data was read again, loads the game tables again. The tabs reload theirs when next needed. */
async function reloadTables() {
  try {
    await loadTables();
    resetTableCaches();
  } catch {
    // Keep the old tables; tried again at the next change.
  }
}

// What hears of the state: each is called with what a refresh brought.
//   'new'      another state than the page had (`changed`: whether it is another revision or account, so that what is
//              drawn from it is to be drawn again)
//   'live'     the same state, with its live parts (the last read, problems, the update) as they are now
//   'error'    the tracker did not answer; state.connError says why
//   'version'  the tracker is another version than the page: the page is to be loaded again
const listeners = [];
export const onState = (fn) => { listeners.push(fn); };
const tell = (what, more = {}) => { for (const fn of listeners) fn(what, more); };

// State that changes without a new revision (the server's liveState).
export const LIVE_FIELDS = ['lastScan', 'lastError', 'problems', 'gameRunning', 'update', 'launcherAsking', 'closeWindow'];

// An answer that comes in after a later request was made is left out: it was asked before the account was switched
// or a backup restored, and would put the page back to what it showed then.
let asked = 0;
let failure = null; // why the tracker did not answer while the page has no state yet (the status line says it)
/** Why the tracker did not answer when the page has nothing to show yet, or null. */
export const noAnswer = () => failure;
/**
 * Asks the tracker for its state and takes it over. With `fresh`, what the page has is let go of first, so the whole
 * state is asked for whatever its revision (after a restore, or for another account).
 */
export async function refresh({ fresh = false } = {}) {
  if (fresh) setState(null);
  const mine = ++asked;
  try {
    const q = new URLSearchParams();
    if (ui.account) q.set('account', ui.account);
    // Given the revision the page has, the server answers an unchanged state with the live fields only.
    if (state && !state.connError) {
      q.set('rev', String(state.rev));
      q.set('for', String(state.account));
    }
    const s = await getJson(`/api/state?${q}`, 'the tracker\'s state');
    if (mine !== asked) return;
    if (s.unchanged && state) {
      for (const k of LIVE_FIELDS) state[k] = s[k];
      state.connError = null;
      tell('live');
      return;
    }
    // After an update the tracker is a new version, so its page is to be loaded.
    if (state?.appVersion && s.appVersion && s.appVersion !== state.appVersion) {
      tell('version');
      return;
    }
    // The game data was read again, so reload the tables before anything is drawn.
    const dataVersion = s.dataStatus?.dataVersion || null;
    if (state && dataVersion !== state.dataStatus?.dataVersion) await reloadTables();
    // (a newer request, as for another account picked meanwhile, has answered: this one is no longer what is shown)
    if (mine !== asked) return;
    const changed = !state || s.rev !== state.rev || s.account !== state.account;
    setState(s);
    failure = null;
    ui.account = s.account;
    state.connError = null;
    tell('new', { changed });
  } catch (e) {
    if (mine !== asked) return;
    if (state) state.connError = e.message;
    else failure = e.message;
    tell('error');
  }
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
// the game runs and shortly after), it asks just after each read, so "last read" counts up from "just now".
const POLL_MS = 5 * SECOND, POLL_HIDDEN_MS = MINUTE, POLL_UPDATE_MS = SECOND;
const AFTER_READ_MS = 300; // the read itself takes up to about 0.1 s
/** How long to wait before the state is asked for again, in ms. */
export function nextRefreshMs(now = Date.now(), hidden = !!globalThis.document?.hidden) {
  if (state?.update?.state === 'downloading') return POLL_UPDATE_MS;
  if (hidden) return POLL_HIDDEN_MS;
  const wait = Date.parse(state?.lastScan || '') + SCAN_MS + AFTER_READ_MS - now;
  // when the reads stop (the game closed) or are late, the usual pace
  return wait > 0 && wait <= SCAN_MS + AFTER_READ_MS ? wait : POLL_MS;
}
let timer = null;
/** Asks for the state again and again, at the pace above, counted from now. */
export function keepRefreshing() {
  clearTimeout(timer);
  timer = setTimeout(async () => {
    await refresh();
    keepRefreshing();
  }, nextRefreshMs());
}
