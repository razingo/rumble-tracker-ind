// The Backup menu: exporting, importing a file, and the automatic backups the tracker writes.
import { armyDraft } from './army-draft.js';
import { $, getJson, post } from './core.js';
import { refresh } from './data.js';
import { confirmDialog, alertDialog, showDialog } from './dialogs.js';
import { esc, dateTime, shortDay, recordDay, timeOnly } from './lib/format.js';


/**
 * Puts back what the player had before the last restore, without asking: they just pressed Undo restore (or Redo
 * restore after an undo, which puts back what the undo replaced). `again` is how many undos came before this one.
 */
const undoRestore = (again) => restoreBackup(null, () => post('/api/backups/restore', { before: true }, { limit: 0 }), again + 1);

/**
 * Asks first, then restores a backup by calling restore(). `what` names it, as in "the backup from …"; with none it
 * doesn't ask (an undo). The tracker keeps what it replaces, so the message offers to undo it, or after an undo to
 * redo the restore. `undos` is how many undos in a row this is (0 for a restore).
 */
async function restoreBackup(what, restore, undos = 0) {
  const message = 'This replaces what you entered (names, talents, army slots, armies, the army you\'re editing, goals and '
    + `settings) and the G.R.I.D., PvP and progress history with ${what}. You can undo it afterwards.`;
  // (an undo from the menu is asked as an undo)
  const asUndo = undos % 2 === 1;
  if (what && !(await confirmDialog(message, { title: asUndo ? 'Undo the last restore?' : 'Restore this backup?',
    ok: asUndo ? 'Undo restore' : 'Restore', danger: true }))) return;
  try {
    const r = await restore();
    armyDraft.forget(); // the draft comes from the restored data
    await refresh({ fresh: true });
    // (each part named as the tracker calls it: desktop/launcher/player-files.cjs)
    const named = (keys) => keys.map((k) => r.labels?.[k] || k).join(', ');
    const notes = [
      r.leftOut?.length ? `Left out, as they were damaged or not from the tracker: ${named(r.leftOut)}.` : '',
      r.incomplete?.length ? `Restored only in part, as some of what they held was damaged: ${
        named(r.incomplete)}. Report a problem lists what was left out.` : '',
      r.corrected?.length ? `Some entries were fixed: ${named(r.corrected)}. Report a `
        + 'problem says how many.' : '',
    ].filter(Boolean).map((n) => `\n\n${n}`).join('');
    if (!r.restored.length) {
      alertDialog(`Nothing in this backup could be restored.${notes}`, { title: 'Not restored' });
      return;
    }
    // (an undo puts back what was there before: a second one puts back the restore again)
    const undone = undos % 2 === 1;
    // (said plainly which data is there now: a restore and its undo look much alike otherwise. The arrows turn
    // clockwise and green for a restore, back and amber for an undo)
    const again = await showDialog({ title: undone ? 'Restore undone' : 'Backup restored', icon: restoreIcon(undone),
      message: undone ? `Your data is back as it was before the restore: ${named(r.restored)}. Redo restore brings the `
        + `backup's data back.${notes}`
        : `Your data is now the backup's: ${named(r.restored)}. Undo restore puts back what you had a moment ago.${notes}`,
      // (OK goes first: Esc gives the first button's value, and closing a dialog must not change the data)
      buttons: [{ label: 'OK', value: false, primary: true }, { label: undone ? 'Redo restore' : 'Undo restore', value: true }] });
    if (again) await undoRestore(undos);
  } catch (err) {
    alertDialog(err.message, { title: 'Not restored' });
  }
}

/** Turning arrows beside a restore's title: green and clockwise for a restore, amber and back for its undo. */
const restoreIcon = (back) => `<svg class="restore-turn${back ? ' back' : ''}" viewBox="0 0 24 24" aria-hidden="true">
  <path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/></svg>`;

/** The automatic backups in the Backup menu. */
async function renderBackupList() {
  const el = $('#backupList');
  try {
    const { backups, beforeRestore } = await getJson('/api/backups', 'the automatic backups');
    // (the day a backup is written under now, also after a flight west)
    const today = recordDay(backups.map((b) => b.day));
    const label = (day) => (day === today ? 'today' : shortDay(`${day}T12:00:00`));
    // (when it was saved shows beside it: the day's backup is replaced through the day)
    const name = (b) => (b.day === today ? 'Today' : shortDay(`${b.day}T12:00:00`));
    const undo = beforeRestore ? `<button data-backup-undo
      title="Put back what the last restore replaced (on ${esc(dateTime(beforeRestore.created))})">Undo the last restore</button>`
      : '';
    el.innerHTML = undo + (backups.length
      ? backups.map((b) => `<button data-backup-day="${esc(b.day)}" data-backup-label="${esc(label(b.day))}"
        title="Restore the backup saved ${esc(dateTime(b.created))}"><span>${esc(name(b))}</span><small>${
          esc(timeOnly(b.created))}</small></button>`).join('')
      : '<p class="small muted">None yet. The tracker saves one when it starts, every 24 hours and when it stops.</p>');
  } catch (err) {
    el.innerHTML = `<p class="small muted">${esc(err.message)}</p>`;
  }
}

export function bindBackupMenu() {
  const menu = $('#backupMenu');
  const setMenu = (open) => {
    menu.hidden = !open;
    $('#backupButton').setAttribute('aria-expanded', String(open));
    if (open) renderBackupList();
  };
  $('#backupButton').addEventListener('click', (e) => {
    e.stopPropagation();
    setMenu(menu.hidden);
  });
  document.addEventListener('click', (e) => { if (!menu.hidden && !e.target.closest('.backup')) setMenu(false); });
  // From the keyboard: Esc closes the menu and gives the focus back, and so does moving the focus out of it
  const backup = menu.closest('.backup');
  backup.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || menu.hidden) return;
    e.stopPropagation();
    setMenu(false);
    $('#backupButton').focus();
  });
  backup.addEventListener('focusout', (e) => {
    if (!menu.hidden && e.relatedTarget && !backup.contains(e.relatedTarget)) setMenu(false);
  });
  menu.querySelector('a').addEventListener('click', () => setTimeout(() => setMenu(false), 0));
  $('#backupImport').addEventListener('click', () => $('#backupFile').click());
  $('#backupList').addEventListener('click', async (e) => {
    if (e.target.closest('[data-backup-undo]')) {
      setMenu(false);
      await restoreBackup('what you had before the last restore',
        () => post('/api/backups/restore', { before: true }, { limit: 0 }), 1);
      return;
    }
    const b = e.target.closest('[data-backup-day]');
    if (!b) return;
    setMenu(false);
    await restoreBackup(`the automatic backup from ${b.dataset.backupLabel}`,
      () => post('/api/backups/restore', { day: b.dataset.backupDay }, { limit: 0 }));
  });
  $('#backupFile').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    setMenu(false);
    if (!file) return;
    let backup;
    try {
      backup = JSON.parse(await file.text());
    } catch {
      alertDialog('This file isn\'t a tracker backup, or it is damaged. Pick a file saved with Export backup.',
        { title: 'Not restored' });
      return;
    }
    // (a file that holds no backup, `null` included, is refused by the server like any other)
    await restoreBackup(`the backup from ${backup?.created ? dateTime(backup.created) : 'an unknown date'}`,
      () => post('/api/restore', { backup }, { limit: 0 }));
  });
}
