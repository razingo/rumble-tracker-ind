// The update pop-up (web/scripts/update.js), drawn in a page: what it shows in each state of an update, that it stays
// open while the tracker downloads and restarts, and that Later hides it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakePage } from './helpers.mjs';

const window = await fakePage('<!doctype html><body><dialog id="updateDialog"></dialog></body>');
const { setState } = await import('../web/scripts/core.js');
const { renderUpdate } = await import('../web/scripts/update.js');
const dlg = window.document.querySelector('#updateDialog');
const update = (more) => ({ version: '9.9.9', auto: true, state: null, error: null, later: false, done: 0, total: 0, ...more });
const show = (u, more = {}) => {
  setState({ update: u, ...more });
  renderUpdate();
  return dlg.open ? dlg.textContent.replace(/\s+/g, ' ').trim() : null;
};

test('a new version offers Download now; without checksums or from source, GitHub Releases', () => {
  assert.match(show(update()), /Version 9\.9\.9 is available .*Later *Download now/);
  assert.match(show(update({ auto: false })),
    /Download it from GitHub Releases and replace RumbleTracker\.exe with it; your data is kept\..*Open GitHub Releases/);
  // why an exe that installs updates can't install this one
  assert.match(show(update({ auto: false, manual: 'This release isn\'t signed with the tracker\'s release key.' })),
    /isn't signed with the tracker's release key\. Download it from GitHub Releases/);
});

test('downloading shows the progress and Cancel only; Later doesn\'t hide it', () => {
  assert.match(show(update({ state: 'downloading', done: 5e6, total: 2e7 })), /Downloading the new version… 25%.*Cancel/);
  assert.equal(dlg.querySelector('[data-update-later]'), null);
  assert.ok(dlg.querySelector('[data-update-cancel]'));
  assert.ok(show(update({ state: 'downloading', later: true })), 'still shown while it downloads');
});

test('restarting stays shown, also while the tracker is briefly gone', () => {
  assert.match(show(update({ state: 'restarting' })), /Installing\. The tracker restarts in a moment/);
  assert.match(show(update({ state: 'restarting' }), { gameRunning: true }), /finish its last read of your game/);
  assert.ok(show(update({ state: 'restarting' }), { connError: 'gone' }), 'the server restarting is no reason to close it');
  assert.ok(show(null, { connError: 'gone' }), 'nor is an answer without the update while it is gone');
  assert.equal(show(null), null, 'once it answers again, there is nothing to show');
});

test('a failed update says why and offers Try again and GitHub Releases; Later hides it', () => {
  assert.match(show(update({ state: 'failed', error: 'The download was damaged.' })),
    new RegExp("The update didn't work: The download was damaged\\. Your data is untouched\\. Try again, or download the new version "
      + 'from GitHub Releases and replace RumbleTracker\\.exe with it\\..*Later *Open GitHub Releases *Try again'));
  assert.ok(dlg.querySelector('[data-update-now]'), 'Try again downloads it again');
  // (the text and the button agree: it does not say it can install what the button sends to GitHub)
  assert.doesNotMatch(show(update({ state: 'failed', error: 'x' })), /can download and install it now/);
  // (no reason given: it says so, not "unknown error")
  assert.match(show(update({ state: 'failed', error: null })), /The update didn't work: no reason was given\. Your data is untouched/);
  assert.equal(show(update({ state: 'failed', later: true })), null);
  assert.equal(show(null), null, 'no new version: nothing shown');
});

test('the download\'s bar says how far it is to a screen reader', () => {
  show(update({ state: 'downloading', done: 5e6, total: 2e7 }));
  const bar = dlg.querySelector('[role="progressbar"]');
  assert.equal(bar.getAttribute('aria-valuenow'), '25');
  assert.deepEqual([bar.getAttribute('aria-valuemin'), bar.getAttribute('aria-valuemax')], ['0', '100']);
  show(update({ state: 'downloading', done: 5e6, total: 0 }));
  assert.equal(dlg.querySelector('[role="progressbar"]').hasAttribute('aria-valuenow'), false, 'no size, no percent');
});

test('the pop-up waits while the tracker looks at and asks about its folder, and comes once that is done', () => {
  show(null); // (closes it)
  assert.equal(show(update(), { launcherAsking: true }), null);
  assert.match(show(update(), { launcherAsking: false }), /Version 9\.9\.9 is available/);
  assert.equal(show(update(), { launcherAsking: true }), null, 'one already open closes meanwhile');
  assert.ok(show(update({ state: 'downloading' }), { launcherAsking: true }), 'a download under way stays shown');
  show(null, { launcherAsking: false });
});

test('the pop-up does not open over another dialog, and comes once that is closed', () => {
  show(null); // (closes it)
  const other = window.document.createElement('dialog');
  other.open = true;
  window.document.body.append(other);
  assert.equal(show(update()), null, 'not while the report or Settings is open');
  other.open = false;
  assert.match(show(update()), /Version 9\.9\.9 is available/);
  other.remove();
});
