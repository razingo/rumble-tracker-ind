// In-app message and confirmation dialogs, in place of the browser's alert() and confirm().
import { $ } from './core.js';
import { esc } from './lib/format.js';

let queue = Promise.resolve(); // one dialog at a time

/**
 * Goes first in a dialog's form that has fields to type in. Enter in a field presses the form's first button, which
 * would be the one that closes the dialog; with this one first, which can't be pressed, Enter only saves the field as
 * leaving it does.
 */
export const ENTER_STAYS = '<button disabled hidden></button>';

/**
 * Shows a dialog and resolves to the value of the button pressed (the first button's when closed with Esc: the empty
 * return value reads as button 0, so Cancel goes first). `message` is plain text, where a blank line starts a new
 * paragraph. `buttons` are [{ label, value, primary, danger }]. The dialog is named by its title, and the main button
 * has the focus; where a button is dangerous (it deletes or quits), the first button that is neither it nor the main
 * one, Cancel, has it. `icon` is a picture beside the title, as markup the page makes (never text from data).
 */
export function showDialog({ title, message, buttons, icon = '' }) {
  const run = () => new Promise((resolve) => {
    const dlg = $('#messageDialog');
    const paragraphs = String(message || '').split(/\n\s*\n/).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
    dlg.innerHTML = `<form method="dialog" class="dialog-form">
      ${title ? `<div class="dialog-head">${icon}<h2 id="messageDialogTitle">${esc(title)}</h2></div>` : ''}
      ${message ? `<div class="message-body dialog-card">${paragraphs}</div>` : ''}
      <div class="message-actions">${buttons.map((b, i) => `<button value="${i}"
        class="${b.primary ? 'button' : 'chip'}${b.danger ? ' danger' : ''}">${esc(b.label)}</button>`).join('')}</div>
    </form>`;
    dlg.addEventListener('close', () => {
      const i = Number(dlg.returnValue);
      resolve(Number.isInteger(i) && buttons[i] ? buttons[i].value : null);
    }, { once: true });
    dlg.returnValue = '';
    // (named by its heading; the label in the page's markup is for one with no title)
    if (title) dlg.setAttribute('aria-labelledby', 'messageDialogTitle'); else dlg.removeAttribute('aria-labelledby');
    dlg.showModal();
    const all = [...dlg.querySelectorAll('button')];
    const safe = buttons.some((b) => b.danger) && all.find((el) => !el.classList.contains('danger') && !el.classList.contains('button'));
    (safe || dlg.querySelector('.button') || all[0])?.focus();
  });
  const next = queue.then(run);
  queue = next.catch(() => {});
  return next;
}

/**
 * Shows `html` in place of the page, for a tracker that stops, moves or is removed, and returns what it shows. The page
 * that was left stays, hidden: its timers go on until the window closes, and write to it. The dialog for questions
 * stays usable, as closing the window may ask one. Called again, it replaces only what it showed.
 */
export function leavePage(html) {
  const page = document.createElement('main');
  page.className = 'quit-page';
  page.innerHTML = html;
  const earlier = $('body > .quit-page');
  if (earlier) {
    earlier.replaceWith(page);
    return page;
  }
  const left = document.createElement('div');
  left.hidden = true;
  const dlg = $('#messageDialog');
  left.append(...[...document.body.childNodes].filter((node) => node !== dlg));
  document.body.prepend(page, left);
  return page;
}

/** Resolves to true when confirmed. */
export async function confirmDialog(message, { title, ok = 'OK', cancel = 'Cancel', danger = false } = {}) {
  return (await showDialog({ title, message, buttons: [{ label: cancel, value: false },
    { label: ok, value: true, primary: true, danger }] })) === true;
}

/** A message with an OK button. */
export async function alertDialog(message, { title } = {}) {
  await showDialog({ title, message, buttons: [{ label: 'OK', value: true, primary: true }] });
}
