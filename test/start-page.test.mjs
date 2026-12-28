// The page's entry (web/scripts/start.js) in a browser that is new enough: no warning on top, and when the page cannot
// start it says so in the status line and tells the tracker's problem list. (A browser too old for the page is
// test/old-browser.test.mjs.) Into jsdom's page, with the tracker's answers stood in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { fakePage, until, mockFetch, own } from './helpers.mjs';
import { WAIT } from '../web/scripts/core.js';

const window = await fakePage('<!doctype html><body><div id="status"></div><div id="oldBanner" hidden></div></body>',
  'http://localhost:8765/#collection');
const asked = mockFetch(() => new Response(JSON.stringify({ error: 'The tracker is not answering.' }), { status: 500 }));
// what a current Chromium answers
globalThis.CSS = { supports: () => true, escape: (text) => text };
WAIT.startRetry = 1; // (the page tries for some seconds before it says it could not start)
const errors = [];
window.addEventListener('error', (e) => errors.push(e.message));

test('a new enough browser gets no warning, and a page that cannot start says so and is reported', async () => {
  await import(pathToFileURL(own('web/scripts/start.js')).href);
  assert.equal(window.document.getElementById('oldBanner').hidden, true);
  await until(() => /The page could not start\. Close the window and start RumbleTracker\.exe again\./
    .test(window.document.getElementById('status').textContent));
  await until(() => errors.some((m) => /not answering/.test(m)));
  // (report.js, loaded with the page, sends it to the tracker's error log)
  await until(() => asked.some((r) => r.url === '/api/client-error' && /not answering/.test(r.options.body)));
});
