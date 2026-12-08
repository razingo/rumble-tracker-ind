// Quit the tracker in the page's ⚙ menu (web/scripts/quit.js): once confirmed, the tracker is asked to stop, and the
// page says it stopped only when it did. Into jsdom's page, with the tracker's answers stood in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakePage, until, mockFetch } from './helpers.mjs';

const window = await fakePage('<!doctype html><body><main id="app">The tracker</main><dialog id="messageDialog"></dialog></body>');
const { quitTracker } = await import('../web/scripts/quit.js');
const PAGE = '<main id="app">The tracker</main><dialog id="messageDialog"></dialog>';
const dialog = () => window.document.querySelector('#messageDialog');

/** Presses Quit, confirms it, and lets the tracker answer with `answer` (as mockFetch takes it). */
async function quit(answer, t) {
  mockFetch(answer, t);
  window.close = () => {}; // (the window closes itself after the stopped page)
  window.document.body.innerHTML = PAGE;
  const done = quitTracker();
  await until(() => dialog().open);
  dialog().close('1'); // Quit
  return done;
}

test('a tracker that stopped (its answer, or the connection lost on the way) shows the stopped page', async (t) => {
  await quit(() => ({ ok: true }), t);
  assert.match(window.document.body.textContent, /The tracker has stopped/);
});

test('a connection lost before the answer counts as stopped', async (t) => {
  await quit(() => { throw new TypeError('Failed to fetch'); }, t);
  assert.match(window.document.body.textContent, /The tracker has stopped/);
});

test('a tracker that refuses or fails to stop keeps the page, and says to use the tray menu', async (t) => {
  for (const [status, error] of [[500, 'The tracker couldn\'t do that.'], [403, 'The tracker only answers its own window.']]) {
    const quitting = quit(() => new Response(JSON.stringify({ error }), { status }), t);
    const d = dialog();
    await until(() => d.open && /did not stop/.test(d.textContent));
    assert.equal(d.querySelector('h2').textContent, 'The tracker did not stop');
    assert.equal(d.querySelector('.message-body').textContent, `${error} Use Quit the tracker in the tray menu instead.`);
    d.close('0');
    await quitting;
    assert.match(window.document.body.textContent, /The tracker/);
    assert.doesNotMatch(window.document.body.textContent, /has stopped/, String(status));
  }
});
