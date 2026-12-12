// The Settings dialog (web/scripts/settings.js) keeps its state straight: it reads the settings anew each time it
// opens (and has a Close button while it does), keeps what is typed in other fields when one setting is saved, says
// what its sections hold, and says at once that a folder typed is the one the files are in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakePage, until, mockFetch } from './helpers.mjs';

const window = await fakePage(`<!doctype html><body><button id="settingsButton"></button><dialog id="settingsDialog"></dialog>
  <dialog id="messageDialog"></dialog></body>`);
const { setState } = await import('../web/scripts/core.js');
const { bindSettings } = await import('../web/scripts/settings.js');
bindSettings();
setState({ standalone: true, accounts: [] });
const doc = window.document;
const dlg = doc.querySelector('#settingsDialog');
const message = doc.querySelector('#messageDialog');

let enabled = true; // what the tracker answers for "Send notifications"
let hold = null; // a promise the notification answer waits for
let posted = [];
mockFetch(async (url, options) => {
  const route = new URL(url, 'http://x').pathname;
  if (options?.method === 'POST') {
    const body = JSON.parse(options.body || '{}');
    posted.push([route, body]);
    return route === '/api/settings' ? { ...general(), ...body } : { ok: true, settings: body.settings };
  }
  if (route === '/api/notifications') {
    await hold;
    return { settings: { enabled, types: {}, quiet: { on: false, from: '22:00', to: '07:00' } }, types: [], log: [], pending: 0,
      playing: false, away: null };
  }
  if (route === '/api/settings') return general();
  if (route === '/api/accounts/gone') return { accounts: [] };
  return {};
});
const general = () => ({ startWithWindows: false, closeWindow: 'ask', checkUpdates: true, gameFolder: 'D:\\Game',
  gameFolderUsed: 'D:\\Game', storageFolder: 'C:\\Rumble\\RumbleTracker' });
const type = (field, value) => {
  field.value = value;
  field.dispatchEvent(new window.Event('input', { bubbles: true }));
};
const enter = (field) => field.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
const sendNotifications = () => dlg.querySelector('[data-notify-field="enabled"]');
async function opened() {
  doc.querySelector('#settingsButton').click();
  return until(sendNotifications);
}
const close = () => dlg.close();

test('the dialog has a Close button while it loads, and it closes the dialog', async () => {
  let release;
  hold = new Promise((r) => { release = r; });
  doc.querySelector('#settingsButton').click();
  try {
    const button = await until(() => dlg.querySelector('button[aria-label="Close"]'));
    assert.match(dlg.textContent, /Loading/);
    // (jsdom does not close a dialog by a form of its own: the button is the one that does in a browser)
    assert.equal(button.closest('form').getAttribute('method'), 'dialog');
    assert.equal(button.type, 'submit');
  } finally {
    release();
    hold = null;
  }
});

test('Settings read their values again each time they open, and show nothing old while they do', async () => {
  const box = await opened();
  assert.equal(box.checked, true);
  close();
  enabled = false;
  let release;
  hold = new Promise((r) => { release = r; });
  doc.querySelector('#settingsButton').click();
  assert.equal(dlg.querySelector('[data-notify-field="enabled"]'), null, 'the old values are not shown meanwhile');
  assert.match(dlg.textContent, /Loading/);
  release();
  hold = null;
  assert.equal((await until(sendNotifications)).checked, false);
  close();
});

test('saving one setting keeps what was typed in another field', async () => {
  enabled = true;
  await opened();
  const storage = dlg.querySelector('#storageFolder');
  type(storage, 'D:\\Games');
  posted = [];
  const box = dlg.querySelector('[data-setting="checkUpdates"]');
  box.checked = false;
  box.dispatchEvent(new window.Event('change', { bubbles: true }));
  await until(() => posted.length);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(dlg.querySelector('#storageFolder').value, 'D:\\Games');
  assert.equal(dlg.querySelector('[data-commit-folder="storage"]').hidden, false, 'its Move button still shows');
  close();
});

test('the notification history is called Sent notifications', async () => {
  await opened();
  assert.deepEqual([...dlg.querySelectorAll('h3')].map((h) => h.textContent),
    ['General', 'Notifications', 'Sent notifications', 'About', 'Uninstall']);
  close();
});

test('the uninstall warning lists the notification and G.R.I.D. history', async () => {
  await opened();
  dlg.querySelector('[data-uninstall]').click();
  await until(() => message.open);
  assert.match(message.textContent, /armies, goals, notification history, G\.R\.I\.D\. history, other history and settings, the automatic/);
  assert.match(message.textContent, /armies, goals, notification history, G\.R\.I\.D\. history, other history and settings are saved/);
  message.close('0');
  close();
});

test('the folder the files are in, typed with or without RumbleTracker, is said to be there before any question', async () => {
  await opened();
  posted = [];
  for (const typed of ['C:\\Rumble', 'c:\\rumble\\', 'C:\\Rumble\\RumbleTracker']) {
    type(dlg.querySelector('#storageFolder'), typed);
    enter(dlg.querySelector('#storageFolder'));
    await until(() => message.open);
    assert.match(message.textContent, /The tracker's files are already there\./);
    assert.doesNotMatch(message.textContent, /Move the tracker's files\?/);
    message.close('0');
    await new Promise((r) => setTimeout(r, 30)); // (the answer reaches the page, which is then free for the next)
  }
  assert.deepEqual(posted, []);
  close();
});
