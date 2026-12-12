// The page as a whole: it binds the tabs, switches between them and draws the header and what every tab shares.
// Each tab is its own module, core.js holds what they share, and data.js asks the tracker for its state and saves
// what the player changed. Loading this file starts nothing: start.js calls boot().
import { renderArmory, bindArmory } from './armory.js';
import { renderArmy, bindArmy } from './army.js';
import { offerUnsavedArmy } from './army-draft.js';
import { bindBackupMenu } from './backup.js';
import { renderCalendar, bindCalendar } from './calendar.js';
import { bindClosing } from './closing.js';
import { renderCurrencies, renderSummary, renderNeeds, renderPlanner, renderFilters, renderGrid, renderEvents,
  bindCollection } from './collection.js';
import { $, store, post, state, ui } from './core.js';
import { refresh, save, keepRefreshing, loadTablesAtStart, onState, noAnswer, lostTracker } from './data.js';
import { alertDialog } from './dialogs.js';
import { panel, renderDrawer, bindDrawer } from './drawer.js';
import { renderGridTab } from './grid.js';
import { SECOND } from './lib/constants.js';
import { esc, ago, plural } from './lib/format.js';
import { LIMITS, tidyText } from './lib/limits.js';
import { renderProgress } from './progress.js';
import { quitTracker } from './quit.js';
import { renderPvp, bindPvp } from './pvp.js';
import { bindRedraws, requestRedraw } from './redraw.js';
import { renderReportBadge, bindReport } from './report.js';
import { tickPage } from './tick.js';
import { bindSettings } from './settings.js';
import { renderDataBanner, renderUpdate, bindUpdate } from './update.js';

/** Starts the page: binds what is on it, shows the tab last open, and asks the tracker for its state from then on. */
export async function boot() {
  bindClosing(); // first, so the window can close while the page loads
  bindRedraws(render);
  onState(shown);
  // (the tables are tried again when the tracker does not answer at once: it may be busy for a moment)
  await loadTablesAtStart(() => { $('#status').textContent = 'Loading the game data...'; });
  $('#accountLabel').maxLength = LIMITS.accountName;
  bindHeader();
  bindBackupMenu();
  bindUpdate();
  bindCollection();
  bindDrawer();
  bindArmy();
  bindArmory();
  bindCalendar();
  bindPvp();
  bindSettings();
  bindReport();
  for (const b of document.querySelectorAll('[data-tab]')) b.addEventListener('click', () => setTab(b.dataset.tab));
  // Left and Right move between the tabs, Home and End go to the first and the last, as a tab list is expected to
  document.querySelector('[role="tablist"]').addEventListener('keydown', (e) => {
    const all = [...e.currentTarget.querySelectorAll('[data-tab]')], at = all.indexOf(document.activeElement);
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: all.length - 1 }[e.key];
    if (at < 0 || to === undefined) return;
    e.preventDefault();
    const next = all[(to + all.length) % all.length];
    setTab(next.dataset.tab);
    next.focus();
  });
  setTab(ui.tab);
  // F5 reloads the page, also in the tracker's window, which turns the browser's own keys off (desktop/window.ps1)
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'F5' || e.ctrlKey || e.altKey || e.metaKey) return;
    e.preventDefault();
    location.reload();
  });
  // a #tab typed into the address is followed
  addEventListener('hashchange', () => {
    const tab = location.hash.slice(1);
    if (tab !== ui.tab && document.querySelector(`[data-tab="${CSS.escape(tab)}"]`)) setTab(tab);
  });
  await refresh();
  keepRefreshing();
  // In view: the tracker looks for a newer version now (it may have sat in the tray since its last daily look).
  const lookForUpdate = () => post('/api/update/check', {}).then(() => refresh(), () => {});
  lookForUpdate();
  // Back in view, so refresh at once instead of waiting for the slow pace.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    tick(); // (times written a while ago are written again at once)
    refresh();
    keepRefreshing();
    lookForUpdate();
  });
  setInterval(renderStatus, SECOND);
  setInterval(tick, TICK);
}

const TICK = 30 * SECOND;
// The tabs that show times and drawn again on a tick. The Calendar and the G.R.I.D. write theirs in place (tick.js).
const TIMED_TABS = ['collection', 'pvp', 'progress'];

/**
 * The half-minute tick, also made when the window is shown again: the countdowns of the open tab are written in place,
 * the tabs that show "5 minutes ago" are drawn again (keeping the player's place: redraw.js), and a tab whose
 * countdown has run out is drawn once to move what ended. A hidden window is left alone.
 */
export function tick() {
  if (document.hidden || !state) return;
  const ended = tickPage(document.querySelector(`#tab-${ui.tab}`) || document, Date.now());
  if (ended || TIMED_TABS.includes(ui.tab)) requestRedraw();
}

/**
 * A click on a notification names the tab it is about: this window opens it, once. A click made before this window
 * opened (a minute or more) is not followed, nor is one already followed (the number is kept across a reload).
 */
function followClick() {
  const ask = state?.showTab;
  if (!ask?.n || ask.n === store.get('showTabN', 0)) return;
  store.set('showTabN', ask.n);
  if (Date.now() - ask.at < CLICK_FRESH && ask.tab !== ui.tab && document.querySelector(`[data-tab="${CSS.escape(ask.tab)}"]`)) {
    setTab(ask.tab);
  }
}
const CLICK_FRESH = 60 * SECOND;

/** What a refresh of the state brought (data.js): the parts of the page that show it are drawn again. */
function shown(what, { changed } = {}) {
  followClick();
  // After an update the tracker is a new version, so load its page.
  if (what === 'version') return location.reload();
  if (what === 'new') {
    $('#quitButton').hidden = !state.standalone;
    if (state.appVersion) {
      $('#appVersion').textContent = `v${state.appVersion}`;
      $('#appVersion').hidden = false;
    }
    if (changed) requestRedraw();
    // (an army not saved as the window last closed is offered back, once its account is shown)
    offerUnsavedArmy().catch(() => {});
  }
  if (what !== 'error' && what !== 'status') renderUpdate();
  renderStatus();
  renderLostBanner();
  renderReportBadge();
}

// What the banner says when the window lost its tracker (data.js lostTracker): from the exe, and from source.
export const LOST_TRACKER = '<b>This window lost the tracker.</b> Close it, then open the tracker again from its tray icon or '
  + 'the Start menu.';
export const LOST_TRACKER_SOURCE = '<b>This page lost the tracker.</b> Start it again with npm start, then reload this page.';
/** The banner on top of every tab while the window has lost its tracker. */
function renderLostBanner() {
  const el = $('#lostBanner');
  if (!el) return;
  const lost = lostTracker();
  el.hidden = !lost;
  // (a key refused is only ever the exe's: from source the tracker has no key)
  const html = !lost ? '' : lost === 'key' || state?.standalone !== false ? LOST_TRACKER : LOST_TRACKER_SOURCE;
  if (el.innerHTML !== html) el.innerHTML = html;
}

/** The Collection tab, which is made of several parts. */
function renderCollectionTab() {
  if (!state) return;
  renderCurrencies();
  renderSummary();
  renderNeeds();
  renderPlanner();
  renderFilters();
  renderGrid();
  renderEvents();
}

// Each tab's page: only the one that is open is drawn, and a tab opened later is drawn then
const TAB_PAGES = { collection: renderCollectionTab, army: renderArmy, armory: renderArmory, calendar: renderCalendar,
  pvp: renderPvp, grid: renderGridTab, progress: renderProgress };

// How far each tab was scrolled when the player left it
const scrolls = {};

function setTab(tab) {
  if (tab !== ui.tab) scrolls[ui.tab] = window.scrollY;
  ui.tab = tab;
  store.set('tab', tab);
  if (location.hash.slice(1) !== tab) history.replaceState(null, '', `#${tab}`);
  for (const b of document.querySelectorAll('[data-tab]')) {
    b.setAttribute('aria-selected', String(b.dataset.tab === tab));
    b.tabIndex = b.dataset.tab === tab ? 0 : -1; // (Tab reaches the open one; the arrows reach the others)
  }
  for (const page of document.querySelectorAll('main[id^="tab-"]')) page.hidden = page.id !== `tab-${tab}`;
  TAB_PAGES[tab]?.();
  // (a tab not seen before opens at its top; a tab drawn after its tables load is put back once it has its height)
  const back = scrolls[tab] || 0;
  window.scrollTo(0, back);
  if (back && window.scrollY !== back) requestAnimationFrame(() => window.scrollTo(0, back));
}

function render() {
  if (!state) return;
  renderDataBanner();
  renderAccounts();
  TAB_PAGES[ui.tab]?.();
  if (panel.open) renderDrawer();
}

let statusShown = ''; // the status line as it was last written
function renderStatus() {
  const el = $('#status');
  const err = state ? state.connError || state.drawError || state.tablesError || state.lastError : noAnswer();
  if (!state && !err) return;
  const live = state ? `${state.gameRunning === false ? 'Game closed' : 'Live'} · last read ${ago(state.lastScan)}` : '';
  // (the whole text is the tooltip: the line cuts a long one short)
  const html = `<span class="dot"></span><span class="status-text" title="${esc(err || live)}">${err ? esc(err) : live}</span>`;
  const cls = `status${err ? ' error' : state?.gameRunning === false ? ' idle' : ''}`;
  // (written only when it changed: writing it each second cancels a text selected in it)
  if (html + cls !== statusShown) {
    statusShown = html + cls;
    el.className = cls;
    el.innerHTML = html;
  }
  // (a screen reader is told when a problem comes or goes, not each second as the time since the last read changes)
  const alert = $('#statusAlert');
  if (alert.textContent !== (err || '')) alert.textContent = err || '';
}

let accountsShown = ''; // the account list as it was last written
function renderAccounts() {
  const sel = $('#account');
  const options = state.accounts.map((a) => `<option value="${a.id}"
    ${a.id === state.account ? 'selected' : ''}>${esc(a.label)} (${plural(a.units, 'mini')})</option>`).join('')
    || '<option>No Rumble data found on this PC</option>';
  // (written only when it changed: writing it closes the list while it is open)
  if (options !== accountsShown) sel.innerHTML = accountsShown = options;
  const current = state.accounts.find((a) => a.id === state.account);
  const input = $('#accountLabel');
  if (document.activeElement !== input) input.value = current?.name || '';
  // (a name typed with no account to keep it for would be dropped at the next redraw)
  input.disabled = !current;
  input.title = current ? NAME_TITLE : 'There is no account to name yet';
}

const NAME_TITLE = 'A name for this account, kept on this PC';
export const NAME_USED = 'That name is used by another account.';

function bindHeader() {
  $('#account').addEventListener('change', (e) => {
    ui.account = e.target.value;
    store.set('account', ui.account);
    refresh({ fresh: true });
  });
  $('#accountLabel').addEventListener('change', async (e) => {
    if (!state?.account) return;
    const typed = tidyText(e.target.value).toLowerCase();
    const used = typed && state.accounts.some((a) => a.id !== state.account && (a.name || '').toLowerCase() === typed);
    try {
      if (used) throw new Error(NAME_USED);
      await save('/api/name', { kind: 'account', id: state.account, value: e.target.value });
    } catch (err) {
      // (the field goes back to the name that is kept at once, then keeps the focus with its text picked)
      const input = $('#accountLabel');
      input.value = state?.accounts.find((a) => a.id === state.account)?.name || '';
      await alertDialog(err.message, { title: 'Not saved' });
      input.focus();
      input.select();
    }
  });
  $('#quitButton').addEventListener('click', quitTracker);
}
