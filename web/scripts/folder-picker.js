// The page's own folder picker, in place of Windows': a pop-up that lists the folders of this PC, one folder at a
// time. A click on a folder opens it, the arrow goes up, and at the top are the disks. Desktop, Documents, Downloads
// and the user's other own folders are one click away from anywhere. The server names the folders (/api/folders), and
// with them the words on the picker (`words`, from desktop/picker.cjs); the files in them are never shown.
import { $, getJson, post, showMessage } from './core.js';
import { ENTER_STAYS } from './dialogs.js';
import { esc } from './lib/format.js';
import { redraw } from './redraw.js';

const FOLDER_ICON = `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2 5.5A1.5 1.5 0 0 1 3.5 4h4l2 2h7A1.5 1.5 0 0 1 18
  7.5v8A1.5 1.5 0 0 1 16.5 17h-13A1.5 1.5 0 0 1 2 15.5Z"/></svg>`;

/** What the pop-up holds for one folder (`at`, from /api/folders): where it is, its folders, and a new one's name. */
function pickerHtml({ title, note, above }, at) {
  const say = at.words;
  // (what the tracker's own folder would meet here: only where the folder picked is to hold it)
  const cloud = above && at.notes?.cloud, tooLong = above && at.notes?.tooLong;
  const list = at.folders.length
    ? `<ul class="picker-list">${at.folders.map((f) => `<li><button type="button" class="picker-folder"
        data-picker-open="${esc(f.path)}">${FOLDER_ICON}<span>${esc(f.name)}</span></button></li>`).join('')}</ul>`
    : `<p class="picker-list muted">${esc(say.empty)}</p>`;
  return `<form method="dialog" class="dialog-form">${ENTER_STAYS}
    <div class="dialog-head"><h2>${esc(title)}</h2><button class="chip" value="cancel" aria-label="Close" title="Close">✕</button></div>
    <div class="dialog-card">
      <div class="picker-at"><button type="button" class="chip" data-picker-open="${esc(at.parent ?? '')}"
        title="Up one folder" ${at.parent === null ? 'disabled' : ''}>↑ ${esc(say.up)}</button>
        <output id="pickerPath">${esc(at.path || say.disks)}</output></div>
      ${at.places.length ? `<div class="picker-places">${at.places.map((p) => `<button type="button" class="chip small-chip"
        data-picker-open="${esc(p.path)}" title="${esc(p.path)}">${esc(p.name)}</button>`).join('')}</div>` : ''}
      ${list}
      <div class="picker-new"><input type="text" id="pickerNewName" placeholder="${esc(say.newName)}" spellcheck="false"
        aria-label="${esc(say.newName)}" ${at.path ? '' : 'disabled'}>
        <button type="button" class="chip" data-picker-make title="Make a folder with this name in the open one"
          ${at.path ? '' : 'disabled'}>${esc(say.make)}</button></div>
      <span class="dialog-message small" data-picker-message role="status"></span>
    </div>
    ${note ? `<p class="muted small picker-note">${esc(note)}</p>` : ''}
    ${cloud ? `<p class="small picker-note">${esc(cloud)}</p>` : ''}
    ${tooLong ? `<p class="small text-warn picker-note">${esc(tooLong)}</p>` : ''}
    <div class="message-actions"><button class="chip" value="cancel">${esc(say.cancel)}</button>
      <button class="button" value="use" ${at.path && !tooLong ? '' : 'disabled'}>${esc(say.use)}</button></div>
  </form>`;
}

// The pick under way, if one is.
let picking = null;

/**
 * Asks for a folder and resolves to its whole path, or to null when the pop-up was closed without one. It opens at
 * `start`, or the folder above it with `above` (where the folder picked is one to make another in), or at the disks
 * when that is no folder. `note` is a line under the list. One asked for while another is under way (Browse… clicked
 * again while the disks are still being listed) opens no second picker: it resolves to null once the first is done,
 * so what was picked is taken once.
 */
export function pickFolder(options = {}) {
  if (picking) return picking.then(() => null);
  picking = pickOne(options).finally(() => { picking = null; });
  return picking;
}

function pickOne({ title = 'Pick a folder', start = '', above = false, note = '' } = {}) {
  const dlg = $('#folderDialog');
  let at = null;
  let asked = 0; // folders asked for: only the newest one's answer is shown
  const message = (text, kind) => showMessage(dlg.querySelector('[data-picker-message]'), text, kind);
  /**
   * Opens a folder: its list is drawn, from the top; one that can't be listed leaves the open one as it is. An answer
   * that comes after another folder was asked for is left out (two clicks in a row: the second is the one opened).
   */
  async function open(dir) {
    const mine = ++asked;
    let next;
    try {
      next = await getJson(`/api/folders?dir=${encodeURIComponent(dir)}`, 'the folders');
    } catch (err) {
      if (at && mine === asked) message(err.message, 'warn');
      return false;
    }
    if (mine !== asked) return false;
    at = next;
    redraw(dlg, () => { dlg.innerHTML = pickerHtml({ title, note, above }, at); }, { name: at.path });
    (dlg.querySelector('.picker-folder') || dlg.querySelector('[data-picker-open]:not(:disabled)')
      || dlg.querySelector('.button'))?.focus();
    return true;
  }
  async function make() {
    const field = dlg.querySelector('#pickerNewName');
    try {
      const made = await post('/api/folders', { dir: at.path, name: field.value });
      await open(made.path);
    } catch (err) {
      message(err.message, 'warn');
      field.focus();
    }
  }
  const onClick = (e) => {
    const folder = e.target.closest('[data-picker-open]');
    if (e.target === dlg) dlg.close('cancel'); // a click on the backdrop closes the pop-up
    else if (folder) open(folder.dataset.pickerOpen);
    else if (e.target.closest('[data-picker-make]')) make();
  };
  const onKey = (e) => {
    if (e.key !== 'Enter' || e.target.id !== 'pickerNewName') return;
    e.preventDefault();
    make();
  };

  return new Promise((resolve) => {
    const closed = () => {
      dlg.removeEventListener('click', onClick);
      dlg.removeEventListener('keydown', onKey);
      dlg.removeEventListener('close', closed);
      resolve(dlg.returnValue === 'use' && at?.path && !(above && at.notes?.tooLong) ? at.path : null);
    };
    dlg.addEventListener('click', onClick);
    dlg.addEventListener('keydown', onKey);
    dlg.addEventListener('close', closed);
    dlg.returnValue = '';
    (async () => {
      // the folder named, the one above it when asked for, and the disks when there is no such folder
      let shown = !!start && await open(start);
      if (shown && above && at.parent) shown = await open(at.parent);
      if (!shown && !await open('')) return closed(); // (the tracker does not answer: nothing to pick from)
      dlg.showModal();
      dlg.querySelector('.picker-folder')?.focus();
    })();
  });
}
