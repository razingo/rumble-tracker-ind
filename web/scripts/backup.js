// The Backup menu: exporting, importing a file, and the automatic backups the tracker writes.
import { armyDraft } from './army-draft.js';
import { $, getJson, post } from './core.js';
import { refresh } from './data.js';
import { confirmDialog, alertDialog, showDialog } from './dialogs.js';
import { esc, dateTime, shortDay, localDay } from './lib/format.js';


/** Puts back what the player had before the last restore, without asking: they just pressed Undo restore. */
const undoRestore = () => restoreBackup(null, () => post('/api/backups/restore', { before: true }));

/**
 * Asks first, then restores a backup by calling restore(). `what` names it, as in "the backup from …"; with none it
 * doesn't ask. The tracker keeps what it replaces, so the message offers Undo restore.
 */
async function restoreBackup(what, restore) {
  const message = 'This replaces what you entered (names, talents, army slots, armies, goals and settings) and the '
    + `G.R.I.D., PvP and progress history with ${what}. You can undo it afterwards.`;
  if (what && !(await confirmDialog(message, { title: 'Restore this backup?', ok: 'Restore' }))) return;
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
    const undo = await showDialog({ title: 'Backup restored', message: `Restored ${named(r.restored)}.${notes}`,
      buttons: [{ label: 'Undo restore', value: true }, { label: 'OK', value: false, primary: true }] });
    if (undo) await undoRestore();
  } catch (err) {
    alertDialog(err.message, { title: 'Not restored' });
  }
}

/** The automatic backups in the Backup menu. */
async function renderBackupList() {
  const el = $('#backupList');
  try {
    const { backups, beforeRestore } = await getJson('/api/backups', 'the automatic backups');
    const today = localDay();
    const label = (day) => (day === today ? 'today' : shortDay(`${day}T12:00:00`));
    const undo = beforeRestore ? `<button role="menuitem" data-backup-undo
      title="Put back what you had before the restore on ${esc(dateTime(beforeRestore.created))}">Undo the last restore</button>`
      : '';
    el.innerHTML = undo + (backups.length
      ? backups.map((b) => `<button role="menuitem" data-backup-day="${esc(b.day)}" data-backup-label="${esc(label(b.day))}"
        title="Saved ${esc(dateTime(b.created))}">Restore ${esc(label(b.day))}</button>`).join('')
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
  menu.querySelector('a').addEventListener('click', () => setTimeout(() => setMenu(false), 0));
  $('#backupImport').addEventListener('click', () => $('#backupFile').click());
  $('#backupList').addEventListener('click', async (e) => {
    if (e.target.closest('[data-backup-undo]')) {
      setMenu(false);
      await restoreBackup('what you had before the last restore',
        () => post('/api/backups/restore', { before: true }));
      return;
    }
    const b = e.target.closest('[data-backup-day]');
    if (!b) return;
    setMenu(false);
    await restoreBackup(`the automatic backup from ${b.dataset.backupLabel}`,
      () => post('/api/backups/restore', { day: b.dataset.backupDay }));
  });
  $('#backupFile').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    setMenu(false);
    if (!file) return;
    let backup;
    try {
      backup = JSON.parse(await file.text());
    } catch (err) {
      alertDialog(`The file could not be read (${err.message}).`, { title: 'Not restored' });
      return;
    }
    // (a file that holds no backup, `null` included, is refused by the server like any other)
    await restoreBackup(`the backup from ${backup?.created ? dateTime(backup.created) : 'an unknown date'}`,
      () => post('/api/restore', { backup }));
  });
}
