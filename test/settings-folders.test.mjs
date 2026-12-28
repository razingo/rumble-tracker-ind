// The folder fields in Settings (web/scripts/settings.js): they act only when you commit (Enter, their own button or a
// pick), never on leaving them; one question at a time; the page after Move has a way out; and Start with Windows that
// Windows turned off says so. In a page with the tracker's answers stood in for.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fakePage, until, mockFetch } from './helpers.mjs';

const window = await fakePage(`<!doctype html><body><button id="settingsButton"></button><dialog id="settingsDialog"></dialog>
  <dialog id="messageDialog"></dialog><dialog id="folderDialog"></dialog></body>`);
const { setState } = await import('../web/scripts/core.js');
const { bindSettings, MOVE_TIMING } = await import('../web/scripts/settings.js');
bindSettings();
setState({ standalone: true, accounts: [] });
const doc = window.document;
const dlg = doc.querySelector('#settingsDialog');
const message = doc.querySelector('#messageDialog');
const picker = doc.querySelector('#folderDialog');
// (a Move replaces the page; these, with their listeners, are put back for the next test)
const kept = [...doc.body.childNodes];

let general; // what the tracker answers for the settings
let posted; // what the page asked to change: [url, body]
let down = false; // the tracker does not answer (it stopped to restart)
const asked = mockFetch(async (url, options) => {
  const route = new URL(url, 'http://x').pathname;
  if (down) throw new TypeError('fetch failed');
  if (options?.method === 'POST') {
    const body = JSON.parse(options.body || '{}');
    posted.push([route, body]);
    if (route === '/api/storage') return { ok: true, folder: `${body.folder}\\RumbleTracker` };
    if (route === '/api/settings') return { ...general, ...body };
    return { ok: true };
  }
  if (route === '/api/notifications') return { settings: { enabled: true, types: {}, quiet: { on: false, from: '22:00', to: '07:00' } },
    types: [], log: [], pending: 0, playing: false, away: null };
  if (route === '/api/settings') return general;
  if (route === '/api/accounts/gone') return { accounts: [] };
  if (route === '/api/folders') {
    const dir = new URL(url, 'http://x').searchParams.get('dir');
    return { path: dir, parent: dir ? path.win32.dirname(dir) : null, folders: [], places: [],
      words: { use: 'Use this folder', cancel: 'Cancel' }, notes: {} };
  }
  return {};
});

/** Opens Settings with the tracker answering `settings` (on top of the usual), and waits for the folder fields. */
async function open(settings = {}) {
  general = { startWithWindows: false, startWithWindowsOffInWindows: false, closeWindow: 'ask', checkUpdates: true,
    gameFolder: 'D:\\Games\\Warcraft Rumble', gameFolderUsed: 'D:\\Games\\Warcraft Rumble', storageFolder: 'C:\\Rumble\\RumbleTracker',
    ...settings };
  posted = [];
  down = false;
  doc.body.replaceChildren(...kept);
  if (dlg.open) dlg.close();
  const before = asked.length;
  doc.querySelector('#settingsButton').click();
  // (Settings is drawn from what it showed last, then again with what the tracker answers: it is typed in once that is
  // done)
  await until(() => asked.length >= before + 3 && dlg.querySelector('#storageFolder'));
  await settle();
  return { storage: dlg.querySelector('#storageFolder'), game: dlg.querySelector('#gameFolder') };
}
const type = (field, value) => {
  field.value = value;
  field.dispatchEvent(new window.Event('input', { bubbles: true }));
};
/** What the browser sends when a field that was typed in is left (Esc, the backdrop, a click elsewhere). */
const leave = (field) => field.dispatchEvent(new window.Event('change', { bubbles: true }));
const enter = (field) => field.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
/** Whether an element is on the page and nothing around it is hidden. */
const shown = (el) => !!el?.isConnected && !el.closest('[hidden]');
async function settle() { for (let i = 0; i < 20; i++) await new Promise((r) => { setImmediate(r); }); }
/** Answers the question on the page with the button labelled `label`. */
async function answer(label) {
  await until(() => message.open && [...message.querySelectorAll('button')].some((b) => b.textContent === label));
  const text = message.textContent;
  message.close([...message.querySelectorAll('button')].find((b) => b.textContent === label).value);
  return text;
}

test('typing a folder and leaving the field, by Esc or a click elsewhere, asks and moves nothing', async () => {
  const { storage, game } = await open();
  type(storage, 'D:\\Games');
  type(game, 'E:\\Rumble');
  leave(storage);
  leave(game);
  await settle();
  assert.equal(message.open, false, 'no question');
  assert.deepEqual(posted, [], 'nothing was asked of the tracker');
  // the buttons that apply what was typed show, with why
  assert.equal(dlg.querySelector('[data-commit-folder="storage"]').hidden, false);
  assert.match(dlg.querySelector('[data-pending-folder="storage"]').textContent, /Not applied yet\. Press Enter or click Move\./);
  assert.match(dlg.querySelector('[data-pending-folder="game"]').textContent, /Not applied yet\. Press Enter or click Use\./);
  // and are gone while the text is what is saved
  type(storage, 'C:\\Rumble\\RumbleTracker');
  assert.equal(dlg.querySelector('[data-commit-folder="storage"]').hidden, true);
});

test('Enter, or the button beside the field, moves the tracker\'s folder after one question, to the folder typed', async () => {
  const { storage } = await open();
  type(storage, 'D:\\Games');
  enter(storage);
  const text = await answer('Move');
  assert.match(text, /named RumbleTracker in D:\\Games/);
  await until(() => posted.length);
  assert.deepEqual(posted, [['/api/storage', { folder: 'D:\\Games' }]]);
  // (the page is the "being moved" page now: Settings is put back)
  const { storage: again } = await open();
  type(again, 'E:\\Else');
  dlg.querySelector('[data-commit-folder="storage"]').click();
  assert.match(await answer('Cancel'), /named RumbleTracker in E:\\Else/);
  await settle();
  assert.deepEqual(posted, [], 'canceled: nothing moved');
  assert.equal(dlg.querySelector('#storageFolder').value, 'C:\\Rumble\\RumbleTracker', 'the field goes back to what is saved');
});

test('the game\'s folder is saved by Enter or its button, and not by leaving the field', async () => {
  const { game } = await open();
  type(game, 'E:\\Rumble');
  leave(game);
  await settle();
  assert.deepEqual(posted, []);
  enter(game);
  await until(() => posted.length);
  assert.deepEqual(posted, [['/api/settings', { gameFolder: 'E:\\Rumble' }]]);
});

test('a folder picked with Browse is the one that is asked about, not the one typed, and only one question is asked', async () => {
  const { storage } = await open();
  type(storage, 'D:\\Typed');
  dlg.querySelector('[data-browse-folder="storage"]').click();
  await until(() => picker.open);
  // a second click on Browse while the picker is open, and Enter in the field: left out
  dlg.querySelector('[data-browse-folder="storage"]').click();
  enter(dlg.querySelector('#storageFolder'));
  picker.returnValue = 'use';
  picker.close('use');
  // (the picker was left at the folder above the tracker's, which already holds the files: said at once, no question)
  const text = await answer('OK');
  assert.match(text, /The tracker's files are already there\./, 'the folder the picker was left at (the one above the tracker\'s)');
  assert.doesNotMatch(text, /D:\\Typed/, 'not the folder that was typed');
  await settle();
  assert.equal(message.open, false, 'one message, and no second question');
  assert.deepEqual(posted, [], 'nothing was moved');
});

test('Start with Windows that Windows turned off says so, with a button to its settings, and the box is off', async () => {
  await open({ startWithWindows: false, startWithWindowsOffInWindows: true });
  assert.equal(dlg.querySelector('[data-setting="startWithWindows"]').checked, false);
  assert.match(dlg.querySelector('[data-startup-off]').textContent.replace(/\s+/g, ' ').trim(),
    new RegExp(/^Turned off in Windows' Startup settings, so the tracker does not start with Windows\. /.source +
      /Tick the box to turn it on again, or open Windows' settings\.$/.source));
  dlg.querySelector('[data-open-startup]').click();
  await until(() => posted.length);
  assert.deepEqual(posted, [['/api/open-startup-settings', {}]]);
  await open();
  assert.equal(dlg.querySelector('[data-startup-off]'), null, 'nothing said when it is not turned off there');
});

test('after Move, a tracker that keeps answering did not restart: the page says so and has a way out', async () => {
  Object.assign(MOVE_TIMING, { every: 5, stay: 40, silent: 100000 });
  const { storage } = await open();
  type(storage, 'D:\\Games');
  enter(storage);
  await answer('Move');
  await until(() => /being moved/.test(doc.body.textContent));
  await until(() => /did not restart/.test(doc.body.textContent));
  assert.match(doc.body.textContent, /Your files are still where they were\. You can try Move again from Settings\./);
  let closed = 0;
  window.close = () => { closed++; };
  doc.querySelector('.quit-page button').click();
  assert.equal(closed, 1, 'Close closes the window');
  assert.equal(doc.querySelectorAll('.quit-page').length, 1, 'one page, not one for each thing said');
  assert.equal(shown(doc.querySelector('#settingsButton')), false, 'the page that was left is there, hidden: its timers write to it');
  assert.equal(shown(message), true, 'a question, such as the one on closing the window, can still be shown');
});

test('after Move, a tracker that is gone and does not come back is said, with where the files are', async () => {
  Object.assign(MOVE_TIMING, { every: 5, stay: 100000, silent: 40 });
  const { storage } = await open();
  type(storage, 'D:\\Games');
  enter(storage);
  await answer('Move');
  down = true; // (it stopped to restart)
  await until(() => /has not come back/.test(doc.body.textContent));
  assert.match(doc.body.textContent, /Your files are in C:\\Rumble\\RumbleTracker or in D:\\Games\\RumbleTracker\./);
  assert.match(doc.body.textContent, /Start RumbleTracker\.exe again; it tells you where it found them\./);
  assert.ok(doc.querySelector('.quit-page button'), 'with a Close button');
  down = false;
});

test('a game that was not found says to install it and start it once', async () => {
  await open({ gameFolder: '', gameFolderUsed: '' });
  assert.match(dlg.textContent.replace(/\s+/g, ' '),
    /The game was not found on this PC\. Install it and start it once, then the tracker finds it by itself\. Fill this in/);
});
