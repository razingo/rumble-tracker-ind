// Every module of the page (web/scripts) can be loaded by itself, and loading one starts nothing: nothing is asked
// of the tracker and nothing is drawn. Only start.js starts the page. Into jsdom's page, as in redraw.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { JSDOM } from 'jsdom';

const SCRIPTS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'scripts');
const { window } = new JSDOM('<!doctype html><body><div id="status"></div></body>', { url: 'http://localhost:8765/#collection' });
for (const name of ['window', 'document', 'location', 'history', 'navigator', 'localStorage', 'CSS', 'Event', 'KeyboardEvent']) {
  Object.defineProperty(globalThis, name, { value: window[name], configurable: true, writable: true });
}
globalThis.addEventListener = window.addEventListener.bind(window);
const asked = [];
globalThis.fetch = async (url) => {
  asked.push(String(url));
  return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
};
const tick = () => new Promise((done) => { setTimeout(done, 20); });

const modules = readdirSync(SCRIPTS).filter((name) => name.endsWith('.js') && name !== 'start.js').sort();

test('each of the page\'s modules loads by itself and starts nothing', async () => {
  assert.ok(modules.includes('app.js') && modules.includes('army.js') && modules.length > 20, 'found the page\'s modules');
  const before = document.body.innerHTML;
  for (const name of modules) {
    await assert.doesNotReject(import(pathToFileURL(path.join(SCRIPTS, name)).href), `${name} loads`);
  }
  await tick();
  assert.deepEqual(asked, [], 'nothing was asked of the tracker');
  assert.equal(document.body.innerHTML, before, 'nothing was drawn');
});

test('the page is started by start.js alone, which asks the tracker for its tables first', async () => {
  await import(pathToFileURL(path.join(SCRIPTS, 'start.js')).href);
  await tick();
  // (this page has none of the real page's elements, so the start does not get far: it has begun, and says so)
  assert.ok(asked.length > 0, 'the start asked for something');
  assert.match(document.getElementById('status').textContent, /The page could not start/);
});
