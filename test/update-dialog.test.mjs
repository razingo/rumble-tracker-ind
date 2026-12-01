// The update pop-up (web/scripts/update.js), drawn in a page: what it shows in each state of an update, that it stays
// open while the tracker downloads and restarts, and that Later hides it.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { fakePage } from './helpers.mjs';

const window = await fakePage('<!doctype html><body><dialog id="updateDialog"></dialog></body>');
window.HTMLDialogElement.prototype.showModal = function show() { this.open = true; };
window.HTMLDialogElement.prototype.close = function close() { this.open = false; };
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
  assert.match(show(update({ auto: false })), /Download it from GitHub Releases, or build it.*Open GitHub Releases/);
});

test('downloading shows the progress and no buttons; Later doesn\'t hide it', () => {
  assert.match(show(update({ state: 'downloading', done: 5e6, total: 2e7 })), /Downloading the new version… 25%/);
  assert.equal(dlg.querySelector('[data-update-later]'), null);
  assert.ok(show(update({ state: 'downloading', later: true })), 'still shown while it downloads');
});

test('restarting stays shown, also while the tracker is briefly gone', () => {
  assert.match(show(update({ state: 'restarting' })), /Installing\. The tracker restarts in a moment/);
  assert.ok(show(update({ state: 'restarting' }), { connError: 'gone' }), 'the server restarting is no reason to close it');
  assert.ok(show(null, { connError: 'gone' }), 'nor is an answer without the update while it is gone');
  assert.equal(show(null), null, 'once it answers again, there is nothing to show');
});

test('a failed update says why and offers GitHub Releases; Later hides it', () => {
  assert.match(show(update({ state: 'failed', error: 'The download was damaged.' })),
    /The update didn't work: The download was damaged\. .* Later *Open GitHub Releases/);
  assert.equal(show(update({ state: 'failed', later: true })), null);
  assert.equal(show(null), null, 'no new version: nothing shown');
});

// the page this file made is closed with it, so no timers or listeners outlive it
after(() => window.close());
