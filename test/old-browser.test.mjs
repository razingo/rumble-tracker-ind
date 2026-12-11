// A browser or WebView2 too old for the page (older than version 111) is told of on top of every tab (web/scripts
// /start.js). Into jsdom's page, with what the browser can do stood in for.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import { fakePage, until, mockFetch } from './helpers.mjs';

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');
await fakePage('<!doctype html><body><div id="status"></div><div id="oldBanner" hidden></div></body>',
  'http://localhost:8765/#collection');
mockFetch(() => ({}));
// what Chromium 110 answers: it has no color-mix() yet
globalThis.CSS = { supports: (name, value) => !String(value ?? name).startsWith('color-mix'), escape: (text) => text };

test('a browser that lacks what the page needs gets a banner, which can\'t be closed', async () => {
  await import(pathToFileURL(path.join(WEB, 'scripts', 'start.js')).href);
  const banner = document.getElementById('oldBanner');
  assert.equal(banner.hidden, false);
  assert.equal(banner.textContent, 'This browser is too old for the tracker, so parts of the page may look or work wrong. '
    + 'Update Microsoft Edge WebView2, or your browser, to version 111 or newer.');
  // (the page still tries: it asks the tracker, and says it could not start only because this page has nothing on it)
  await until(() => /The page could not start/.test(document.getElementById('status').textContent));
  assert.match(readFileSync(path.join(WEB, 'index.html'), 'utf8'), /id="oldBanner" class="data-banner" role="alert" hidden/);
});
