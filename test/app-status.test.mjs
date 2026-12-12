// The status line (web/scripts/app.js) when the tracker does not answer before the page has anything to show: it says
// so, in place of keeping the text it was made with.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fakePage, RULES, until, mockFetch, quietTimers } from './helpers.mjs';

const window = await fakePage(readFileSync(new URL('../web/index.html', import.meta.url), 'utf8'), 'http://localhost:8765/#collection');
window.HTMLElement.prototype.scrollIntoView = () => {};
window.CSS.escape ??= (s) => String(s);
const tables = { '/static/rules.json': RULES, '/static/minis.json': { minis: [] }, '/static/events.json': { currencies: {}, events: [],
  rotations: [] }, '/static/store.json': { offers: {}, gridRarity: {}, xpBoosts: {} } };
mockFetch((url) => {
  if (url.startsWith('/api/state')) throw new TypeError('fetch failed');
  return tables[url.split('?')[0]] ?? {};
}, false);
after(quietTimers());
const { boot } = await import('../web/scripts/app.js');

test('a first load the tracker does not answer is told in the status line', async () => {
  await boot();
  const status = window.document.querySelector('#status');
  await until(() => /error/.test(status.className) && /The tracker has stopped\. Start RumbleTracker\.exe again/.test(status.textContent));
  assert.match(window.document.querySelector('#statusAlert').textContent, /The tracker has stopped\. Start RumbleTracker\.exe again/,
    'a screen reader is told too');
});

test('the status line has its full text as a tooltip, for a message the line cuts short', async () => {
  const text = window.document.querySelector('.status-text');
  assert.ok(text.textContent.length > 10);
  assert.equal(text.title, text.textContent);
});
