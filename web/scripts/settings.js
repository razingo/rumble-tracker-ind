// The Settings dialog, a card for each section: Start with Windows, what closing the window does, the game's folder
// and the tracker's own, the notifications and uninstalling. The server keeps the settings and sends the notifications,
// also while the page is closed.
import { $, getJson, post, showMessage, state } from './core.js';
import { showDialog, confirmDialog, alertDialog, ENTER_STAYS } from './dialogs.js';
import { pickFolder } from './folder-picker.js';
import { CLOSE_CHOICES } from './lib/constants.js';
import { esc, dateTime, ago } from './lib/format.js';
import { redraw } from './redraw.js';

let notify = null; // { settings, types, log, pending, playing, away }
// { startWithWindows, closeWindow (both null from source), checkUpdates, lastUpdateCheck, updateCheckError, gameFolder,
// gameFolderUsed, storageFolder (null from source) }
let general = null;
let gone = []; // accounts the tracker keeps something for that the game's save no longer has: [{ id, label }]

async function loadSettings() {
  let accounts;
  [notify, general, { accounts }] = await Promise.all([
    getJson('/api/notifications', 'the notification settings'),
    getJson('/api/settings', 'the settings'),
    getJson('/api/accounts/gone', 'the accounts'),
  ]);
  gone = accounts || [];
}

/** The accounts the game's save no longer has, each with a button that removes what the tracker keeps for it. */
function goneSection() {
  if (!gone.length) return '';
  return `<p class="muted small">The tracker still keeps names, armies, goals and history for these accounts, but the
    game on this PC no longer has them.</p>
    <ul class="gone-accounts">${gone.map((a) => `<li><span>${esc(a.label)}</span><button type="button" class="chip danger"
      data-remove-account="${esc(a.id)}">Remove saved data for this account…</button></li>`).join('')}</ul>`;
}

/** Removes what is kept for an account the save no longer has, once confirmed; a backup is written first. */
async function removeAccount(dlg, id) {
  const a = gone.find((x) => x.id === id);
  if (!a || !(await confirmDialog(`Remove everything the tracker kept for ${a.label}? A backup is written first.`,
    { title: 'Remove saved data?', ok: 'Remove', danger: true }))) return;
  try {
    await post('/api/accounts/remove', { id });
  } catch (err) {
    return alertDialog(err.message, { title: 'Not removed' });
  }
  gone = gone.filter((x) => x.id !== id);
  renderSettings();
}

/** One section of the dialog, in a card of its own; nothing when it has nothing to show. */
const section = (title, body, kind = '') => (body ? `<section class="dialog-card ${kind}"><h3>${title}</h3>${body}</section>` : '');

const dialogHead = `${ENTER_STAYS}<div class="dialog-head"><h2>Settings</h2><button class="chip" value="close"
  aria-label="Close" title="Close">✕</button></div>`;

/**
 * A folder field with buttons beside it: one to pick the folder from a list (the page's own folder picker), one that
 * opens the folder in Explorer (`which`: game or storage), and one that applies what was typed (`apply`: Move or Use),
 * which shows once the text differs from what is saved. Typing and leaving the field do nothing: Enter or that button,
 * or a pick with Browse…, is what acts.
 */
const folderField = (id, label, input, which, there, apply) => `<label class="folder-label" for="${id}">${label}</label>
    <div class="folder-row"><input type="text" id="${id}" spellcheck="false" ${input}>
      <button type="button" class="chip" data-commit-folder="${which}" hidden>${apply}</button>
      <button type="button" class="chip" data-browse-folder="${which}" title="Pick the folder from a list">Browse…</button>
      <button type="button" class="chip folder-open" data-open-folder="${which}" title="Open this folder"
        aria-label="Open this folder" ${there ? '' : 'disabled'}><svg viewBox="0 0 20 20" aria-hidden="true"><path
        d="M2 5.5A1.5 1.5 0 0 1 3.5 4h4l2 2h7A1.5 1.5 0 0 1 18 7.5V8H5.2a2 2 0 0 0-1.9 1.4L2 13.6Zm3.2 4h13.3a1 1 0 0 1 1 1.3l-1.3
        4.2a1.5 1.5 0 0 1-1.4 1H3.1a1 1 0 0 1-1-1.3l1.7-4.5a1.5 1.5 0 0 1 1.4-.7Z"/></svg></button></div>
    <p class="muted small folder-pending" data-pending-folder="${which}" hidden>Not applied yet. Press Enter or click ${apply}.</p>`;

/** The game's folder, where the tracker reads its game data from the game: the one found, or one given by hand. */
function gameFolderSection() {
  if (!general) return '';
  return `${folderField('gameFolder', 'Warcraft Rumble\'s folder', `data-setting="gameFolder" value="${esc(general.gameFolder)}"
      placeholder="${esc(general.gameFolderUsed || 'D:\\Games\\Warcraft Rumble')}"`, 'game', general.gameFolderUsed, 'Use')}
    <p class="muted small">${general.gameFolderUsed ? `The game data is read from ${esc(general.gameFolderUsed)}.`
      : 'The game was not found on this PC. Install it and start it once, then the tracker finds it by itself.'} Fill this in
      only if that is wrong: the folder that holds WarcraftRumble.exe. Leave it empty to have the tracker look for the game.</p>`;
}

/** The folder the tracker keeps its files in (only the exe has a choice), and moving it. */
function storageSection() {
  if (!general?.storageFolder) return '';
  const field = folderField('storageFolder', 'The tracker\'s folder', `data-storage value="${esc(general.storageFolder)}"`,
    'storage', true, 'Move');
  return `${field}
    <p class="muted small">Everything the tracker keeps is here: your data, what it reads from the game and its own
      program files. To move it, pick or type another folder, such as D:\\Games. The tracker makes a folder of its own named
      RumbleTracker in it, moves its files there and restarts.</p>`;
}

/** How the page waits for the tracker to start again after a Move (ms; the tests make them short). */
export const MOVE_TIMING = { every: 2000, stay: 30000, silent: 10 * 60000 };

const MOVE_STAYED = 'The tracker did not restart. Your files are still where they were. You can try Move again from Settings.';
const MOVE_SILENT = (from, to) => `The tracker has not come back. The move may have failed. Your files are in ${from} or in ${to}. `
  + 'Start RumbleTracker.exe again; it tells you where it found them.';

/**
 * The page after Move: it asks the tracker every MOVE_TIMING.every ms. One that still answers after MOVE_TIMING.stay
 * did not begin to restart, and one that stopped answering and has not come back after MOVE_TIMING.silent may have
 * failed: either is said, with a Close button. One that comes back after being gone is shown the page again.
 */
function waitForMove(from, to) {
  const page = (head, text, close) => {
    const closeButton = close ? '<p><button type="button" class="chip">Close</button></p>' : '';
    document.body.innerHTML = `<main class="quit-page"><h1></h1><p></p>${closeButton}</main>`;
    document.body.querySelector('h1').textContent = head;
    document.body.querySelector('p').textContent = text;
    document.body.querySelector('button')?.addEventListener('click', () => window.close());
  };
  page('The tracker\'s files are being moved', 'This window closes in a moment, and the tracker starts again once they are moved.');
  const began = Date.now();
  let downSince = null, wasDown = false, said = '';
  const look = async () => {
    const answers = await fetch('/api/settings', { cache: 'no-store' }).then((r) => r.ok, () => false);
    const now = Date.now();
    if (answers) {
      if (wasDown) return window.location.reload(); // (the tracker is back: this window shows it)
      downSince = null;
      if (now - began >= MOVE_TIMING.stay && said !== 'stay') { said = 'stay'; page('The tracker did not restart', MOVE_STAYED, true); }
    } else {
      wasDown = true;
      downSince ??= now;
      if (now - downSince >= MOVE_TIMING.silent && said !== 'silent') {
        said = 'silent';
        page('The tracker has not come back', MOVE_SILENT(from, to), true);
      }
    }
    // (the page is what keeps it going; a test's program is not held by it)
    setTimeout(look, MOVE_TIMING.every).unref?.();
  };
  setTimeout(look, MOVE_TIMING.every).unref?.();
}

/** Whether `typed` is the folder the tracker's files are in, or the one it makes its own folder in. */
function sameFolder(typed, current) {
  const plain = (p) => p.trim().replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase();
  return plain(typed) === plain(current) || `${plain(typed)}\\rumbletracker` === plain(current);
}

/**
 * Moves the tracker's files to `folder` (a typed folder or a picked one), once confirmed; the tracker restarts for
 * it.
 */
async function moveStorage(dlg, el, folder) {
  const back = () => { el.value = general.storageFolder; };
  if (!folder) return back();
  if (sameFolder(folder, general.storageFolder)) {
    back();
    return alertDialog('The tracker\'s files are already there.', { title: 'Not moved' });
  }
  if (!(await confirmDialog(`The tracker makes a folder of its own named RumbleTracker in ${folder} and moves all its `
    + 'files there. It closes, moves them, and starts again; that can take a few minutes.',
  { title: 'Move the tracker\'s files?', ok: 'Move' }))) return back();
  let moved;
  try {
    moved = await post('/api/storage', { folder }, { limit: 0 });
  } catch (err) {
    back();
    return alertDialog(err.message, { title: 'Not moved' });
  }
  const from = general.storageFolder;
  dlg.close();
  waitForMove(from, moved?.folder || folder);
}

/** When a newer version was last looked for, or why that did not work. */
function lastCheck() {
  // (the reason is a sentence of its own)
  if (general.updateCheckError) return ` The last check did not work. ${esc(general.updateCheckError)}`;
  return general.lastUpdateCheck ? ` Last checked ${esc(ago(general.lastUpdateCheck))}.` : '';
}

/** Start with Windows and what closing the window does, which only the exe has, and the check for new versions. */
function generalSection() {
  const autostart = general?.startWithWindows == null
    ? '<p class="muted small">Start with Windows is available in RumbleTracker.exe.</p>'
    : `<label class="dialog-toggle"><input type="checkbox" data-setting="startWithWindows"
      ${general.startWithWindows ? 'checked' : ''}> Start with Windows</label>
      <p class="muted small">Starts in the tray when you sign in to Windows (no window), so notifications arrive
        without opening the tracker.</p>${general.startWithWindowsOffInWindows ? `
      <p class="small text-warn" data-startup-off>Turned off in Windows' Startup settings, so the tracker does not start with
        Windows. Tick the box to turn it on again, or open Windows' settings.</p>
      <div class="dialog-actions"><button type="button" class="chip" data-open-startup>Open Startup settings</button></div>` : ''}`;
  const close = general?.closeWindow == null ? '' : `<label class="close-window">When I close the window
      <select data-setting="closeWindow">${Object.entries(CLOSE_CHOICES).map(([value, label]) =>
        `<option value="${value}" ${general.closeWindow === value ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
      <p class="muted small">In the tray, notifications still arrive. "Ask me" asks once, and your answer is kept here.</p>`;
  const updates = general?.checkUpdates == null ? '' : `<label class="dialog-toggle"><input type="checkbox"
      data-setting="checkUpdates" ${general.checkUpdates ? 'checked' : ''}> Check for new versions</label>
      <p class="muted small">Asks GitHub for the tracker's latest version when the tracker starts, when its window comes
        into view, and once a day. GitHub sees your PC's internet address, as any website does; nothing else is
        sent.${general.checkUpdates ? lastCheck() : ''}</p>`;
  return `${autostart}${close}${updates}${gameFolderSection()}${storageSection()}<span class="dialog-message small"
    data-setting-message role="status"></span>`;
}

/** One notification type: on or off, its warning time if it has one, and whether it is sent while playing. */
function notificationRow(t) {
  const v = notify.settings.types[t.id];
  const hours = t.hoursBefore ? `<span class="notify-hours">· warn <input type="number" min="1" max="72"
    value="${v.hoursBefore}" data-notify-type="${t.id}" data-notify-field="hoursBefore"
    aria-label="Hours before the end to warn about ${esc(t.label)}" title="How many hours before the end you are told">
    hours before the end</span>` : '';
  return `<tr>
    <td><label class="notify-on"><input type="checkbox" data-notify-type="${t.id}" data-notify-field="on"
      ${v.on ? 'checked' : ''}> ${esc(t.label)}</label>
      ${hours}</td>
    <td class="notify-play"><input type="checkbox" data-notify-type="${t.id}" data-notify-field="whenPlaying"
      ${v.whenPlaying ? 'checked' : ''} ${v.on ? '' : 'disabled'} aria-label="Also while the game is running: ${esc(t.label)}"></td>
  </tr>`;
}

function notificationsSection() {
  const s = notify.settings;
  const accounts = state?.accounts || [];
  return `<p class="muted small">They keep coming while the tracker runs, even with this window closed.</p>
    <label class="dialog-toggle"><input type="checkbox" data-notify-field="enabled"
      ${s.enabled ? 'checked' : ''}> Send notifications</label>
    <label class="notify-account">For <select data-notify-field="account">
      <option value="">all accounts</option>
      ${accounts.map((a) => `<option value="${a.id}" ${s.account === a.id ? 'selected' : ''}>${esc(a.label)}</option>`).join('')}
      ${notify.away ? `<option value="${notify.away.id}" selected>${esc(notify.away.label)} (not on this PC)</option>` : ''}
    </select></label>
    ${notify.away ? `<p class="muted small text-warn">Nothing is sent for ${esc(notify.away.label)} until it is on this PC
      again. Pick another account, or all accounts, to get notifications now.</p>` : ''}
    <table class="notify-table${s.enabled ? '' : ' off'}">
      <thead><tr><th></th><th title="Tick to get these while the game is running too">Also while<br>playing</th></tr></thead>
      <tbody>${notify.types.map(notificationRow).join('')}</tbody>
    </table>
    <p class="muted small">Types left unticked under "Also while playing" wait while you play and arrive once the game
      closes${notify.playing ? ' (it is running now)' : ''}. Reward goals are set in an event's reward tree on the Calendar.</p>
    <div class="notify-quiet">
      <label><input type="checkbox" data-notify-field="quiet.on" ${s.quiet.on ? 'checked' : ''}> Quiet hours</label>
      <input type="time" data-notify-field="quiet.from" value="${esc(s.quiet.from)}" aria-label="Quiet hours start"
        title="When quiet hours start"> to <input type="time"
        data-notify-field="quiet.to" value="${esc(s.quiet.to)}" aria-label="Quiet hours end" title="When quiet hours end">
      <span class="muted small">held until they end${notify.pending ? ` · ${notify.pending} waiting` : ''}</span>
    </div>
    <div class="dialog-actions"><button type="button" class="chip" data-notify-test
      title="Check that Windows shows the tracker's notifications">Send a test notification</button><span
      class="dialog-message small" role="status"></span></div>`;
}

/** Why a notification in the list was not shown. */
const notDelivered = (n) => (n.expired ? '(expired, event ended)' : n.gaveUp ? '(Windows refused it)' : '(not delivered)');

/** The latest notifications sent, and whether Windows took them. */
function recentSection() {
  const item = (n) => `<li><span class="muted small">${esc(dateTime(n.t))}</span><span><b>${esc(n.title)}</b> <span
    class="small">${esc(n.body)}</span>${n.delivered ? '' : ` <span class="text-warn small">${notDelivered(n)}</span>`}</span></li>`;
  return `${notify.log.length
    ? `<ul class="notify-log">${notify.log.map(item).join('')}</ul>`
    : '<p class="muted small">No notifications sent yet. Each one is listed here when it is sent.</p>'}`;
}

/** The licences of the tracker and of what it carries, which the Licences button opens. */
function aboutSection() {
  return `<p class="muted small">An unofficial fan tool, not affiliated with Blizzard Entertainment. The tracker is MIT licensed;
    the licences of what it carries (Node.js, WebView2, the fonts and the game-data reader's Python) are kept with it.</p>
    <div class="dialog-actions"><button type="button" class="chip" data-open-licences>Licences</button></div>`;
}

/** Shows the licence texts in a dialog of their own over Settings. */
async function openLicences() {
  let box = $('#licencesDialog');
  if (!box) {
    box = document.createElement('dialog');
    box.id = 'licencesDialog';
    box.className = 'dialog';
    box.setAttribute('aria-label', 'Licences');
    box.addEventListener('click', (e) => { if (e.target === box) box.close(); });
    document.body.append(box);
  }
  const head = `${ENTER_STAYS}<div class="dialog-head"><h2>Licences</h2><button class="chip" value="close" aria-label="Close"
    title="Close">✕</button></div>`;
  box.innerHTML = `<form method="dialog" class="dialog-form">${head}<p>Loading…</p></form>`;
  box.showModal();
  try {
    const { files } = await getJson('/api/licences', 'the licences');
    box.innerHTML = `<form method="dialog" class="dialog-form">${head}<div class="dialog-card">${files.map((f, i) => `
      <details class="report-details"${i === 0 ? ' open' : ''}><summary>${esc(f.name)}</summary><pre>${esc(f.text)}</pre></details>`)
    .join('')}</div></form>`;
  } catch (err) {
    box.innerHTML = `<form method="dialog" class="dialog-form">${head}
      <p class="dialog-message small text-warn">${esc(err.message)}</p></form>`;
  }
}

/** Uninstall, only in the exe. */
function uninstallSection() {
  if (!state?.standalone) return '';
  return `<p class="muted small">Removes the tracker and everything it stored from this PC.</p>
    <div class="dialog-actions"><button type="button" class="chip danger" data-uninstall>Uninstall the tracker…</button></div>`;
}

const UNINSTALL_MESSAGE = 'This removes RumbleTracker.exe and everything the tracker keeps on this PC: your names, '
  + 'talents, army slots, armies, goals, notification history, G.R.I.D. history, other history and settings, the '
  + 'automatic backups, the game data, the Start menu shortcut and Start with Windows. It can\'t be undone. '
  + 'Warcraft Rumble itself and your progress in the game are not touched.\n\nIf you '
  + 'might come back, keep a backup: your names, talents, army slots, armies, goals, notification history, G.R.I.D. '
  + 'history, other history and settings are saved to a file you pick, and Backup → Import backup in a new tracker '
  + 'brings them back.';

/**
 * Saves the backup (what Backup → Export backup gives) to a file the user picks. Returns whether it was saved; when
 * the user cancels the choice of a file, nothing is said.
 */
async function saveBackupAs() {
  try {
    const res = await fetch('/api/backup');
    if (!res.ok) throw new Error('The tracker couldn\'t make the backup.');
    const text = await res.text();
    const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '')?.[1] || 'rumble-tracker-backup.json';
    const file = await window.showSaveFilePicker({ suggestedName: name,
      types: [{ description: 'Tracker backup', accept: { 'application/json': ['.json'] } }] });
    const out = await file.createWritable();
    await out.write(text);
    await out.close();
    return true;
  } catch (err) {
    if (err.name !== 'AbortError') {
      await alertDialog('The backup was not saved, so nothing was uninstalled. Save one with Backup → '
        + 'Export backup, then uninstall.', { title: 'Not uninstalled' });
    }
    return false;
  }
}

async function uninstall(dlg) {
  const choice = await showDialog({ title: 'Uninstall the tracker?', message: UNINSTALL_MESSAGE, buttons: [
    { label: 'Cancel', value: null }, { label: 'Uninstall everything', value: 'all', danger: true },
    { label: 'Uninstall, keep a backup', value: 'keep', primary: true }] });
  if (!choice || (choice === 'keep' && !(await saveBackupAs()))) return;
  try {
    await post('/api/uninstall', {}, { limit: 0 });
  } catch (err) {
    return alertDialog(err.message, { title: 'Not uninstalled' });
  }
  dlg.close();
  document.body.innerHTML = '<main class="quit-page"><h1>The tracker is being removed</h1>'
    + '<p>This window closes in a moment. A message then tells you when everything is removed, or what is left.</p></main>';
}

/** What names a field of the dialog across a redraw: its id, or the notification setting it is. */
const fieldKey = (el) => el.id || (el.dataset.notifyField ? `${el.dataset.notifyType || ''}/${el.dataset.notifyField}` : '');
/** Whether a field is one of the two folder fields. */
const isFolderField = (el) => 'storage' in el.dataset || el.dataset.setting === 'gameFolder';
const TYPED = 'input[type="text"], input[type="number"], input[type="time"]';

/**
 * Draws the dialog again. What was typed in the other fields and not saved stays (`saved`, the field that was just
 * saved, takes what the tracker kept instead).
 */
function renderSettings(saved = null) {
  const dlg = $('#settingsDialog');
  if (!notify) {
    dlg.innerHTML = `<form method="dialog" class="dialog-form">${dialogHead}<p>Loading…</p></form>`;
    return;
  }
  // (a setting that was changed keeps the focus)
  const skip = saved ? fieldKey(saved) : '';
  const typed = [...dlg.querySelectorAll(TYPED)].filter((el) => el.value !== el.defaultValue && fieldKey(el) && fieldKey(el) !== skip)
    .map((el) => [fieldKey(el), el.value]);
  redraw(dlg, () => {
    dlg.innerHTML = `<form method="dialog" class="dialog-form">${dialogHead}${section('General', generalSection())}
      ${section('Notifications', notificationsSection())}${section('Sent notifications', recentSection())}
      ${section('Accounts no longer in the game', goneSection())}
      ${section('About', aboutSection())}
      ${section('Uninstall', uninstallSection(), 'danger')}</form>`;
    for (const [key, value] of typed) {
      const field = [...dlg.querySelectorAll(TYPED)].find((el) => fieldKey(el) === key);
      if (!field) continue;
      field.value = value;
      if (isFolderField(field)) showPending(dlg, field);
    }
  });
}

const notifyMessage = (dlg) => dlg.querySelector('.dialog-message:not([data-setting-message])');

async function openSettings(dlg) {
  // (what the last opening read is not shown: the values are read anew, and meanwhile the dialog says it is loading)
  notify = null;
  general = null;
  gone = [];
  dlg.showModal();
  renderSettings();
  try {
    await loadSettings();
    renderSettings();
  } catch (err) {
    dlg.innerHTML = `<form method="dialog" class="dialog-form">${dialogHead}
      <p class="dialog-message small text-warn">${esc(err.message)}</p></form>`;
  }
}

/**
 * What a folder field is doing: a question to answer or a pick under way. Only one at a time, so a pick that comes
 * while a question is open (or the other way round) is left out and cannot race it.
 */
let busy = false;
const alone = async (fn) => {
  if (busy) return;
  busy = true;
  try {
    await fn();
  } finally {
    busy = false;
  }
};

/**
 * Applies what a folder field holds: the game's folder is checked and saved, and a move of the tracker's folder is
 * asked about first.
 */
const commitFolder = (dlg, which, value) => (which === 'storage' ? moveStorage(dlg, dlg.querySelector('#storageFolder'), value.trim())
  : saveGeneral(dlg, dlg.querySelector('#gameFolder'), value));

/**
 * Asks for a folder with the page's folder picker and applies it, as a typed one is by Enter: what was typed in the
 * field is not used.
 */
function browse(dlg, which) {
  return alone(async () => {
    const picked = await pickFolder(which === 'storage'
      ? { title: 'Where should the tracker keep its files?', start: general.storageFolder, above: true,
        note: 'The tracker makes a folder of its own named RumbleTracker in the folder you pick.' }
      : { title: 'Where is Warcraft Rumble?', start: general.gameFolder || general.gameFolderUsed,
        note: 'Pick the folder that holds WarcraftRumble.exe.' });
    // (Settings may have been drawn again meanwhile, so the field is looked up now)
    const field = dlg.querySelector(which === 'storage' ? '#storageFolder' : '#gameFolder');
    if (picked === null || !field) return;
    field.value = picked;
    await commitFolder(dlg, which, picked);
  });
}

/** Shows the button that applies a folder field, and its hint, while the text differs from what is saved. */
function showPending(dlg, field) {
  const which = field.id === 'storageFolder' ? 'storage' : 'game';
  const saved = which === 'storage' ? general.storageFolder : general.gameFolder;
  const differs = field.value.trim() !== (saved || '');
  dlg.querySelector(`[data-commit-folder="${which}"]`).hidden = !differs;
  dlg.querySelector(`[data-pending-folder="${which}"]`).hidden = !differs;
}

/** Saves one of the general settings or the game's folder; on failure the field goes back to what is saved. */
async function saveGeneral(dlg, el, value = el.value) {
  const msg = dlg.querySelector('[data-setting-message]');
  try {
    general = await post('/api/settings', { [el.dataset.setting]: el.type === 'checkbox' ? el.checked : value });
    // (what closing the window does is answered from the page's state, web/scripts/closing.js: it holds at once)
    if (state && general.closeWindow != null) state.closeWindow = general.closeWindow;
    // redraw first, so the lines under the fields say what holds now (the folder in use, the last check)
    renderSettings(el);
    showMessage(dlg.querySelector('[data-setting-message]'), 'Saved.', 'good');
  } catch (err) {
    if (el.type === 'checkbox') el.checked = !el.checked;
    else el.value = general[el.dataset.setting];
    showMessage(msg, `Not saved. ${err.message}`, 'warn');
  }
}

/** What is wrong with the value typed in a notification setting (a sentence for the player), or '' when it is fine. */
function refusal(el, s) {
  const field = el.dataset.notifyField;
  if (field === 'hoursBefore') {
    if (el.value.trim() === '') return 'Type a whole number of hours, 1 to 72. The old one is kept.';
    return Number.isInteger(Number(el.value)) ? '' : 'Use a whole number of hours, 1 to 72. The old one is kept.';
  }
  if (field === 'quiet.from' || field === 'quiet.to') {
    const other = s.quiet[field === 'quiet.from' ? 'to' : 'from'];
    return el.value === other ? 'Start and end must be different. Switch quiet hours off to get all notifications.' : '';
  }
  return '';
}

/** Saves a notification setting; on failure the dialog goes back to what is saved. */
async function changeNotification(dlg, el) {
  const field = el.dataset.notifyField;
  const saved = structuredClone(notify.settings);
  const s = notify.settings;
  // (a box that holds no whole number, or two quiet times that are one, are not saved: the dialog shows what it had)
  const refused = refusal(el, s);
  if (refused) {
    if (field === 'hoursBefore') el.value = s.types[el.dataset.notifyType].hoursBefore;
    else el.value = s.quiet[field.slice('quiet.'.length)];
    showMessage(notifyMessage(dlg), refused, 'warn');
    return;
  }
  const value = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value;
  if (el.dataset.notifyType) s.types[el.dataset.notifyType][field] = value;
  else if (field.startsWith('quiet.')) s.quiet[field.slice('quiet.'.length)] = value;
  else if (field === 'account') s.account = value || null;
  else s[field] = value;
  let result = ['Saved.', 'good'];
  try {
    notify.settings = (await post('/api/notifications', { settings: s })).settings;
  } catch (err) {
    notify.settings = saved;
    result = [`Not saved. ${err.message}`, 'warn'];
  }
  // redraw first, so the message isn't replaced
  renderSettings(el);
  showMessage(notifyMessage(dlg), ...result);
}

async function sendTest(dlg) {
  showMessage(notifyMessage(dlg), 'Sending…');
  let result = ['Sent. Check the corner of your screen.', 'good'];
  try {
    await post('/api/notifications/test', {});
  } catch (err) {
    result = [err.message, 'warn'];
  }
  // (the list of what was sent is read again; if that fails, the one shown stays)
  await loadSettings().then(renderSettings, () => {});
  showMessage(notifyMessage(dlg), ...result);
}

export function bindSettings() {
  const dlg = $('#settingsDialog');
  $('#settingsButton').addEventListener('click', () => openSettings(dlg));
  // A folder field acts only on Enter, its own button or a pick (not on the change event, which Esc, a click on the
  // backdrop and a click elsewhere also send): leaving it with text in it applies nothing.
  dlg.addEventListener('change', (e) => {
    if (isFolderField(e.target)) return;
    if (e.target.dataset.setting) saveGeneral(dlg, e.target);
    else if (e.target.dataset.notifyField && notify) changeNotification(dlg, e.target);
  });
  dlg.addEventListener('input', (e) => { if (isFolderField(e.target)) showPending(dlg, e.target); });
  dlg.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !isFolderField(e.target)) return;
    e.preventDefault();
    const which = e.target.id === 'storageFolder' ? 'storage' : 'game';
    alone(() => commitFolder(dlg, which, e.target.value));
  });
  dlg.addEventListener('click', (e) => {
    // a click on the backdrop closes the dialog
    if (e.target === dlg) dlg.close();
    else if (e.target.closest('[data-notify-test]')) sendTest(dlg);
    else if (e.target.closest('[data-open-licences]')) openLicences();
    else if (e.target.closest('[data-uninstall]')) uninstall(dlg);
    else if (e.target.closest('[data-remove-account]')) removeAccount(dlg, e.target.closest('[data-remove-account]').dataset.removeAccount);
    else if (e.target.closest('[data-commit-folder]')) {
      const which = e.target.closest('[data-commit-folder]').dataset.commitFolder;
      alone(() => commitFolder(dlg, which, dlg.querySelector(which === 'storage' ? '#storageFolder' : '#gameFolder').value));
    } else if (e.target.closest('[data-open-startup]')) {
      post('/api/open-startup-settings', {})
        .catch((err) => showMessage(dlg.querySelector('[data-setting-message]'), err.message, 'warn'));
    } else if (e.target.closest('[data-browse-folder]')) browse(dlg, e.target.closest('[data-browse-folder]').dataset.browseFolder);
    else if (e.target.closest('[data-open-folder]')) {
      // (a folder that is gone is said where the settings say what happened)
      post('/api/open-folder', { which: e.target.closest('[data-open-folder]').dataset.openFolder })
        .catch((err) => showMessage(dlg.querySelector('[data-setting-message]'), err.message, 'warn'));
    }
  });
}
