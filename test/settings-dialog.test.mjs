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
const saved = []; // what the page asked the tracker to keep, in order
const asked = mockFetch((url, options) => {
  if (!url.endsWith('/api/notifications')) return {};
  if (options?.method === 'POST') {
    const { settings } = JSON.parse(options.body);
    saved.push(settings);
    return { ok: true, settings };
  }
  return { settings: { enabled: true, types: {}, quiet: { on: false, from: '22:00', to: '07:00' }, ...notifyAnswer.settings },
    types: notifyAnswer.types ?? [], log: notifyAnswer.log ?? [], pending: 0, playing: false, away: notifyAnswer.away ?? null };
});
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

const WARN = { id: 'eventEnding', label: 'An event ends soon', hoursBefore: 3 };
const warnBox = () => dlg.querySelector('[data-notify-field="hoursBefore"]');
const message = () => dlg.querySelector('.dialog-message:not([data-setting-message])').textContent;
const change = (el, value) => {
  el.value = value;
  el.dispatchEvent(new window.Event('change', { bubbles: true }));
};
const withWarning = () => openWith({ settings: { types: { eventEnding: { on: true, whenPlaying: true, hoursBefore: 3 } } },
  types: [WARN] });

test('an empty "warn N hours" box keeps the old value, shows it again, and saves nothing', async () => {
  withWarning();
  await until(warnBox);
  saved.length = 0;
  change(warnBox(), '');
  assert.equal(warnBox().value, '3');
  assert.deepEqual(saved, []);
});

test('a decimal in the "warn N hours" box is refused with a note, and the old value stays', async () => {
  withWarning();
  await until(warnBox);
  saved.length = 0;
  change(warnBox(), '2.5');
  assert.equal(warnBox().value, '3');
  assert.deepEqual(saved, []);
  assert.match(message(), /whole number of hours/);
  change(warnBox(), '5');
  await until(() => saved.length);
  assert.equal(saved[0].types.eventEnding.hoursBefore, 5);
});

test('quiet hours with the same start and end are refused, with a note', async () => {
  openWith({ settings: { quiet: { on: true, from: '22:00', to: '07:00' } } });
  await until(() => dlg.querySelector('[data-notify-field="quiet.on"]')?.checked);
  const to = dlg.querySelector('[data-notify-field="quiet.to"]');
  saved.length = 0;
  change(to, '22:00');
  assert.equal(to.value, '07:00');
  assert.deepEqual(saved, []);
  assert.match(message(), /Start and end must be different/);
});

test('Sent notifications says why a notification was not shown: expired, or given up', async () => {
  openWith({ log: [
    { t: '2026-05-07T08:00:00.000Z', type: 'eventEnding', title: 'Some Event ends in 2 hours', body: 'x', delivered: false, expired: true },
    { t: '2026-05-07T08:00:00.000Z', type: 'eventStart', title: 'Other has started', body: 'y', delivered: false, gaveUp: true }] });
  await until(() => dlg.querySelector('.notify-log'));
  assert.match(dlg.querySelector('.notify-log').textContent, /Some Event ends in 2 hours[\s\S]*\(expired, event ended\)/);
  assert.match(dlg.querySelector('.notify-log').textContent, /Other has started[\s\S]*\(Windows refused it\)/);
  assert.equal(dlg.querySelector('.notify-log').textContent.includes('not delivered'), false);
});
