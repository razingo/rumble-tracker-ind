// Uninstall in Settings (web/scripts/settings.js), in a page with the tracker and Windows' save dialog stood in for:
// nothing is uninstalled unless the player asked for it, and "keep a backup" never goes ahead without the backup.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { fakePage, until } from './helpers.mjs';

const window = await fakePage(`<!doctype html><body><button id="settingsButton"></button><dialog id="settingsDialog"></dialog>
  <dialog id="messageDialog"></dialog></body>`);
window.HTMLDialogElement.prototype.showModal = function show() { this.open = true; };
window.HTMLDialogElement.prototype.close = function close(value) {
  if (value !== undefined) this.returnValue = value;
  this.open = false;
  this.dispatchEvent(new window.Event('close'));
};
const { setState } = await import('../web/scripts/core.js');
const { bindSettings } = await import('../web/scripts/settings.js');
bindSettings();
setState({ standalone: true, accounts: [] });
const doc = window.document;
const message = doc.querySelector('#messageDialog');

let posted = [];
globalThis.fetch = async (url, options) => {
  if (options?.method === 'POST') posted.push(String(url));
  const body = String(url).endsWith('/api/notifications')
    ? { settings: { enabled: true, types: {}, quiet: { on: false, from: '22:00', to: '07:00' } }, types: [], log: [], pending: 0 }
    : String(url).endsWith('/api/backup') ? { format: 'rumble-tracker-backup' } : { ok: true };
  return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json',
    'content-disposition': 'attachment; filename="rumble-tracker-backup-2026-12-01.json"' } });
};
const realFetch = globalThis.fetch;
after(() => { globalThis.fetch = realFetch; });

/** Windows' save dialog: what picking a file does ('saved', 'cancel' or 'fails'), and what was written. */
let picking = 'saved';
const written = [];
window.showSaveFilePicker = async () => {
  if (picking === 'cancel') throw Object.assign(new Error('The user aborted a request.'), { name: 'AbortError' });
  if (picking === 'fails') throw Object.assign(new Error('The request is not allowed.'), { name: 'NotAllowedError' });
  return { createWritable: async () => ({ write: async (t) => written.push(t), close: async () => {} }) };
};

/** Opens Settings, presses Uninstall and answers the question with the button labelled `answer`. */
async function uninstall(answer) {
  posted = [];
  doc.querySelector('#settingsButton').click();
  const button = await until(() => doc.querySelector('[data-uninstall]'));
  button.click();
  await until(() => message.open && /Uninstall the tracker\?/.test(message.textContent));
  const pick = [...message.querySelectorAll('button')].find((b) => b.textContent === answer);
  message.close(pick.value);
}
/** Lets what follows the answer happen, closing a message it shows; resolves to that message's text, or ''. */
async function settle() {
  for (let i = 0; i < 20; i++) await new Promise((done) => { setImmediate(done); });
  const said = message.open ? message.textContent : '';
  if (message.open) message.close('0');
  return said;
}

test('Cancel uninstalls nothing', async () => {
  await uninstall('Cancel');
  await settle();
  assert.deepEqual(posted, []);
});

test('keep a backup: a save dialog canceled or refused uninstalls nothing, and a refusal says so', async () => {
  picking = 'cancel';
  await uninstall('Uninstall, keep a backup');
  assert.equal(await settle(), '', 'canceling the save dialog needs no message');
  assert.deepEqual(posted, []);
  picking = 'fails';
  await uninstall('Uninstall, keep a backup');
  assert.match(await settle(), /The backup was not saved, so nothing was uninstalled/);
  assert.deepEqual(posted, []);
});

test('keep a backup: once the backup is saved, the tracker is uninstalled', async () => {
  picking = 'saved';
  written.length = 0;
  await uninstall('Uninstall, keep a backup');
  await until(() => posted.includes('/api/uninstall'));
  assert.equal(written.length, 1, 'the backup was written first');
});

test('Uninstall everything goes ahead without a backup', async () => {
  // (the page was replaced by the last test's goodbye: a fresh one)
  doc.body.innerHTML = `<button id="settingsButton"></button><dialog id="settingsDialog"></dialog>
    <dialog id="messageDialog"></dialog>`;
  bindSettings();
  posted = [];
  written.length = 0;
  doc.querySelector('#settingsButton').click();
  (await until(() => doc.querySelector('[data-uninstall]'))).click();
  const dialog = doc.querySelector('#messageDialog');
  await until(() => dialog.open);
  dialog.close([...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Uninstall everything').value);
  await until(() => posted.includes('/api/uninstall'));
  assert.equal(written.length, 0, 'no backup was asked for');
  assert.match(doc.body.textContent, /The tracker is being removed/, 'the page says goodbye');
});

// the page this file made is closed with it, so no timers or listeners outlive it
after(() => window.close());
