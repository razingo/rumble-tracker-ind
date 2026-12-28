// What every page module shares: the game tables, the server's state, the selected account and tab, and request
// helpers. It imports nothing, so any module can use it.
export const $ = (s, el = document) => el.querySelector(s);
// The page's settings in local storage, reached through window, which tests don't have.
export const store = {
  get(k, d) {
    try {
      const v = globalThis.window?.localStorage.getItem(k);
      return v == null ? d : JSON.parse(v);
    } catch {
      return d;
    }
  },
  set(k, v) {
    try {
      globalThis.window?.localStorage.setItem(k, JSON.stringify(v));
    } catch {
      // storage unavailable
    }
  },
  /** Moves a value saved under an older key to its current one, once. */
  rename(from, to) {
    try {
      const ls = globalThis.window?.localStorage;
      const v = ls?.getItem(from);
      if (v == null) return;
      if (ls.getItem(to) == null) ls.setItem(to, v);
      ls.removeItem(from);
    } catch {
      // storage unavailable
    }
  },
};

/** The URL of a game image, as in imageUrl('rewards', 'Tome_Epic'). */
// What every picture on the page has: loaded when it is near the screen, decoded off the main thread, and not dragged
// as a file (a drag that starts on a card or a slot is the page's own)
export const LAZY = 'loading="lazy" decoding="async" draggable="false"';
export const imageUrl = (folder, name) => `/static/${folder}/${encodeURIComponent(name)}.webp`;
/**
 * The portrait of a mini for lists, cards and slots, up to 72 pixels wide. Data an earlier version read has only the
 * large one (`art`), which the leader's slot and the side panel always show.
 */
export const smallArt = (m) => m.artSmall || m.art;

const NOT_RESPONDING = 'The tracker has stopped. Start RumbleTracker.exe again.';
// (a request given up on: what it asked for, or what it would have changed)
export const NOT_IN_TIME = 'The tracker did not answer in time. Try again in a moment.';
export const NOT_SAVED_IN_TIME = 'The tracker did not answer in time, so this may not be saved. Try again in a moment.';

// How long the page waits, in ms (the tests make them short): a request gives up after `request` (a busy tracker, or a
// connection left half open after the PC slept, would otherwise keep it waiting for ever); `startRetry` is the wait
// between tries of the game tables at start; `poll` stands in for the usual pace of the refresh when it is set; after
// `lost` with no answer the window says it lost its tracker, and then asks every `lostPoll` (data.js).
export const WAIT = { request: 15 * 1000, startRetry: 2 * 1000, poll: 0, lost: 60 * 1000, lostPoll: 60 * 1000 };

/**
 * Sends a request and returns its JSON answer. Errors are sentences the page can show as they are: one with no answer
 * at all (the connection was lost) has `lost`, one not answered in time has `timeout`, one the tracker answered has
 * its `status` and `code`, and `answer`, what it said. `limit` is how long to wait (0: as long as it takes, for what
 * takes long on purpose); `late` is the sentence for one given up on.
 */
async function request(url, options, what, { limit = WAIT.request, late = NOT_IN_TIME } = {}) {
  const stop = new AbortController();
  let timer = null;
  const timedOut = new Promise((_, reject) => {
    if (limit) timer = setTimeout(() => reject(Object.assign(new Error(late), { timeout: true })), limit);
  });
  timedOut.catch(() => {}); // (one not waited for is no unhandled rejection)
  try {
    const work = (async () => {
      let r;
      try {
        r = await fetch(url, { ...options, signal: stop.signal });
      } catch {
        throw Object.assign(new Error(NOT_RESPONDING), { lost: true });
      }
      return [r, await r.json().catch(() => null)];
    })();
    work.catch(() => {});
    const [r, data] = await Promise.race([work, timedOut]);
    if (!r.ok) {
      const message = data?.error || `Could not ${what}. Please try again; if it keeps happening, Report a problem has the details.`;
      throw Object.assign(new Error(message), { status: r.status, code: data?.code, answer: data });
    }
    if (data === null) throw new Error(`Could not ${what}: the tracker's answer was damaged. Please try again.`);
    return data;
  } catch (e) {
    if (e.timeout) stop.abort(); // (the connection is let go of)
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Loads JSON. `what` names it for error messages, as in "the event schedule". `limit`: how long to wait, in ms (0: as
 * long as it takes).
 */
export const getJson = (url, what, { limit } = {}) => request(url, undefined, `load ${what}`, { limit });

/**
 * Sends JSON. `limit` as getJson: 0 for what takes long on purpose (a restore, moving the data folder, uninstall,
 * quit), which giving up on would not stop in the tracker.
 */
export const post = (url, body, { limit } = {}) => request(url, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
}, 'do that', { limit, late: NOT_SAVED_IN_TIME });

/** Tells the problem list of an error that was caught, as an uncaught one is told (report.js listens for them). */
export function reportError(e) {
  const w = globalThis.window;
  if (!w?.ErrorEvent) return;
  w.dispatchEvent(new w.ErrorEvent('error', { message: e?.message || String(e), error: e }));
}

/**
 * Shows a short status message in `el`. `kind` is 'good', 'warn', 'code' (shown as code, for copying by hand) or
 * nothing; the element keeps its other classes.
 */
export function showMessage(el, text, kind = '') {
  if (!el) return;
  el.textContent = text;
  el.classList.remove('text-good', 'text-warn', 'mono');
  if (kind) el.classList.add({ good: 'text-good', warn: 'text-warn', code: 'mono' }[kind]);
}

/** Copies text to the clipboard. Returns false when the browser blocks it. */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Shows another of the page's tabs, as a click on its button does (app.js switches the tabs). */
export function openTab(tab) {
  document.querySelector(`[data-tab="${CSS.escape(tab)}"]`)?.click();
}

/** Opens an outside link in a new browser tab. The exe's window opens it in the default browser instead. */
export function openExternal(url) {
  window.open(url, '_blank', 'noopener,noreferrer');
}

// Only this module assigns these (setTables, setState); the other modules see the current values.
export let RULES, MINIS, BY_SLUG, TAG_ICONS;
export let FAMILIES = []; // the factions minis are filed under, in the order their filters are shown
export let PAIR_ICONS = {}; // the faction pairs with a combined icon: { AllianceHorde: 'icons/fam/AllianceHorde.webp' }
export let state = null; // the server's state for the selected account (/api/state)

/** rules.json and minis.json. */
export function setTables(rules, minisFile) {
  RULES = rules;
  MINIS = minisFile.minis;
  // (data without these two is from an early version, whose icons were PNG)
  TAG_ICONS = { Wildcard: 'icons/Wildcard.png', Leader: 'icons/Leader.png', ...(minisFile.tagIcons || {}) };
  FAMILIES = minisFile.families || [];
  // (data an earlier version read has only the pairs' names, and their icons as PNG)
  PAIR_ICONS = minisFile.pairIcons
    || Object.fromEntries((minisFile.familyPairs || []).map((pair) => [pair, `icons/fam/${pair}.png`]));
  BY_SLUG = new Map(MINIS.map((m) => [m.slug, m]));
}
export const setState = (s) => { state = s; };

// Tabs keep the game tables they load. After the game data was read again, those are dropped and loaded when needed.
const tableResets = [];
export const onTablesReload = (fn) => { tableResets.push(fn); };
export const resetTableCaches = () => { for (const fn of tableResets) fn(); };
/**
 * A game table a tab loads once and keeps until the game data is read again. Returns load(), which resolves to the
 * table. `keep(table)` is told of it when it is loaded (and of null when it is dropped), for a tab that reads it as it
 * draws; `parse` makes what is kept from what the file holds.
 */
export function cachedTable(url, what, { parse = (x) => x, keep = () => {} } = {}) {
  let table = null, loading = null; // (what is loading is shared by those who ask meanwhile)
  onTablesReload(() => { table = loading = null; keep(null); });
  return async () => {
    if (table) return table;
    const mine = (loading ??= getJson(url, what).then(parse));
    try {
      const got = await mine;
      if (loading === mine) {
        table = got;
        loading = null;
        keep(got);
      }
      return got;
    } catch (e) {
      if (loading === mine) loading = null; // (asked for again next time)
      throw e;
    }
  };
}
/** The tab to start on: the address's #tab, else the last one, when the page has such a tab (tests have no page). */
const startTab = (names) => {
  const exists = (name) => !!name && (!globalThis.document || !!globalThis.document.querySelector(`[data-tab="${CSS.escape(name)}"]`));
  return names.find(exists) || 'collection';
};
// The selected account and tab, kept between visits; each tab keeps its own state.
export const ui = {
  account: store.get('account', null),
  tab: startTab([globalThis.location?.hash.slice(1), store.get('tab', null)]),
};
