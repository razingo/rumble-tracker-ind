// The Settings dialog (web/scripts/settings.js), in a page with the tracker's answers stood in for.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakePage, until, mockFetch } from './helpers.mjs';

const window = await fakePage('<!doctype html><body><button id="settingsButton"></button><dialog id="settingsDialog"></dialog></body>');
const { setState } = await import('../web/scripts/core.js');
const { bindSettings } = await import('../web/scripts/settings.js');
bindSettings();
setState({ accounts: [{ id: 'here', label: 'Main' }] });
const dlg = window.document.querySelector('#settingsDialog');

let notifyAnswer = {}; // what the tracker answers for the notifications, and {} for the rest
mockFetch((url) => (url.endsWith('/api/notifications') ? {
  settings: { enabled: true, types: {}, quiet: { on: false, from: '22:00', to: '07:00' }, ...notifyAnswer.settings }, types: [],
  log: [], pending: 0, playing: false, away: notifyAnswer.away ?? null } : {}));
/** Opens Settings with the tracker answering `notify` for the notifications. */
function openWith(notify) {
  notifyAnswer = notify;
  window.document.querySelector('#settingsButton').click();
}
const accountList = () => dlg.querySelector('select[data-notify-field="account"]');


// (this one first: the dialog shows "Loading…" until the first answer, so its list is the loaded one)
test('with the account picked for notifications on this PC, the list has just the accounts here', async () => {
  openWith({ settings: { account: 'here' } });
  const list = await until(accountList);
  assert.ok(list, 'the dialog is drawn');
  assert.deepEqual([...list.options].map((o) => o.value), ['', 'here']);
  assert.equal(list.value, 'here');
  assert.doesNotMatch(dlg.textContent, /Nothing is sent/);
});

test('notifications for an account that isn\'t on this PC: it is the one picked, named so, and nothing is sent for it', async () => {
  openWith({ settings: { account: 'far' }, away: { id: 'far', label: 'Laptop' } });
  // (the dialog opens with what it showed last, then draws the new answer)
  const list = await until(() => dlg.querySelector('option[value="far"]')?.closest('select'));
  assert.ok(list, 'the account is in the list');
  assert.deepEqual([...list.options].map((o) => [o.value, o.textContent]),
    [['', 'all accounts'], ['here', 'Main'], ['far', 'Laptop (not on this PC)']]);
  assert.equal(list.value, 'far');
  assert.match(dlg.textContent, /Nothing is sent for Laptop until it is on this PC\s+again/);
});
