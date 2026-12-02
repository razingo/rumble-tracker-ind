// The banner when the game is newer than the tracker's game data, and the pop-up for a new version of the tracker.
import { $, post, openExternal, state } from './core.js';
import { refresh, keepRefreshing } from './data.js';
import { alertDialog } from './dialogs.js';
import { RELEASES_URL } from './lib/constants.js';
import { esc, megabytes } from './lib/format.js';

/**
 * The banner shown while the game is newer than the game data: it is being read again, or why it can't be. Also while
 * a new version of the tracker reads its game data anew.
 */
export function renderDataBanner() {
  const el = $('#dataBanner');
  const d = state?.dataStatus;
  if (!el) return;
  el.hidden = !(d?.stale || d?.reading || (d?.folderWrong && d?.canRead));
  if (el.hidden) return;
  if (d.folderWrong && !d.reading) {
    el.innerHTML = `<b>The tracker can't find Warcraft Rumble.</b> The game's folder it uses does not hold the game, so
      the game data can't be read again after a game patch. Give the right folder in Settings, under Warcraft Rumble's folder.`;
    return;
  }
  if (d.readingForTracker && !d.stale) {
    el.innerHTML = `<b>The tracker was updated.</b> This version reads its game data again from your game install, in
      the background; this page picks it up when it is done.`;
    return;
  }
  const now = d.reading ? 'The tracker is reading the new game data from your game install now; this page picks it up when it is done.'
    // (what went wrong is in Report a problem's details, not here)
    : d.readError ? `Reading the new game data did not work; the tracker tries again in about an hour and a half. If it keeps
      failing, a newer version of the tracker may be able to read it, and Report a problem has the details.`
      : d.canRead ? 'The tracker reads the new game data from your game install shortly.'
        : 'Run npm run build-gamedata to read the new game data.';
  el.innerHTML = `<b>The game was updated${d.stale ? ` to ${esc(d.gameBuild)}` : ''}.</b> The tracker's game data is from
    ${esc(d.dataBuild)}, so new minis, events or shop offers may be missing or unnamed for a moment. ${now}
    Your own progress is read from the game as usual.`;
}

/**
 * The pop-up for a new tracker version. Download now has the exe download, check and install it and restart; from
 * source, or without download checksums, it opens GitHub Releases instead. Later hides it until the tracker restarts.
 */
let updateShown = null; // what the dialog shows now, so it is only redrawn when that changes
export function renderUpdate() {
  const dlg = $('#updateDialog');
  const u = state?.update;
  // Keep showing it while the tracker restarts and the server is briefly gone.
  const busy = u && (u.state === 'downloading' || u.state === 'restarting');
  const show = u && (busy || !u.later);
  const wasRestarting = updateShown?.split(':')[1] === 'restarting'; // (what it showed: see the key below)
  if (!show && !(wasRestarting && state?.connError)) {
    if (dlg.open) dlg.close();
    updateShown = null;
    return;
  }
  if (!u) return;
  const pct = u.total ? Math.min(100, Math.floor((u.done / u.total) * 100)) : null;
  // (version and state first: the restart check above reads the state from it)
  const key = `${u.version}:${u.state}:${u.auto}:${u.error || ''}:${pct}:${u.state === 'downloading' && !u.total
    ? megabytes(u.done) : ''}`;
  if (key !== updateShown) {
    updateShown = key;
    const head = `<div class="dialog-head"><h2>Version ${esc(u.version)} is available</h2></div>`;
    let body;
    if (u.state === 'downloading') {
      const progress = pct != null ? `${pct}% (${megabytes(u.done)} of ${megabytes(u.total)} MB)` : `${megabytes(u.done || 0)} MB`;
      body = `<p>Downloading the new version… ${progress}</p>
        <div class="bar" role="progressbar" aria-label="Download" aria-valuemin="0" aria-valuemax="100"${
  pct != null ? ` aria-valuenow="${pct}"` : ''}><span style="width:${pct ?? 0}%"></span></div>`;
    } else if (u.state === 'restarting') body = '<p>Installing. The tracker restarts in a moment and this window reloads by itself.</p>';
    else {
      const canInstall = u.auto && u.state !== 'failed';
      body = `${u.state === 'failed' ? `<p class="text-warn">The update didn't work: ${esc(u.error || 'unknown error')}</p>` : ''}
        <p>${canInstall ? 'The tracker can download and install it now, then restart. Your data is kept.'
          : 'Download it from GitHub Releases, or build it; your data is kept.'}</p>
        <div class="dialog-actions dialog-foot"><button class="chip" data-update-later
          title="Hide this until the tracker starts again">Later</button><button class="button" data-update-now>${canInstall
          ? 'Download now' : 'Open GitHub Releases'}</button></div>`;
    }
    dlg.innerHTML = `<div class="dialog-form">${head}<div class="dialog-card">${body}</div></div>`;
  }
  // (not over another dialog, such as a report being written: it comes at the next refresh once that is closed)
  if (!dlg.open && !document.querySelector('dialog[open]')) dlg.showModal();
}

async function updateNow() {
  const u = state?.update;
  if (!u) return;
  if (!u.auto || u.state === 'failed') {
    openExternal(RELEASES_URL);
    return updateLater();
  }
  try {
    await post('/api/update', {});
  } catch (e) {
    alertDialog(e.message, { title: 'The update could not start' });
  }
  // (whether it started or not: the state says what the update does now, and is asked for at its pace)
  await refresh();
  keepRefreshing();
}
async function updateLater() {
  try {
    await post('/api/update/later', {});
  } catch {
    // the server is gone
  }
  if (state?.update) state.update.later = true;
  renderUpdate();
}

export function bindUpdate() {
  const dlg = $('#updateDialog');
  dlg.addEventListener('click', (e) => {
    if (e.target.closest('[data-update-now]')) updateNow();
    if (e.target.closest('[data-update-later]')) updateLater();
  });
  // Esc means Later, unless the update is already under way.
  dlg.addEventListener('cancel', (e) => {
    e.preventDefault();
    const st = state?.update?.state;
    if (st !== 'downloading' && st !== 'restarting') updateLater();
  });
}
