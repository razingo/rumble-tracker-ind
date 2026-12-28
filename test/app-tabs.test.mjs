// The page as a whole (web/scripts/app.js), booted from the real web/index.html: only the open tab is drawn, and a
// tab opened later is drawn then, from the state the page already has.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { realPage, RULES, until, mockFetch, click, ACC, quietTimers } from './helpers.mjs';

const window = await realPage();
window.HTMLElement.prototype.scrollIntoView = () => {};
window.CSS.escape ??= (s) => String(s);
const state = { rev: 1, account: ACC, accounts: [{ id: ACC, label: 'Main', name: '', units: 1 }], units: [], currencies: [],
  plans: {}, armies: [], armyTags: [], changes: [], events: [], activeEvents: [], problems: 0, update: {}, appVersion: '1.0.0',
  gameRunning: false,
  lastScan: null, lastError: null, dataStatus: { dataVersion: 'd1' }, standalone: false };
const tables = { '/static/rules.json': RULES, '/static/minis.json': { minis: [] }, '/static/events.json': { currencies: {}, events: [],
  rotations: [] }, '/static/store.json': { offers: {}, gridRarity: {}, xpBoosts: {} } };
const asked = mockFetch((url) => (url.startsWith('/api/state') ? state : tables[url.split('?')[0]] ?? {}), false);
// (the page's timers are left to run out: none of them keeps the test running)
// (the page's own timers are unref'd by quietTimers: this one keeps the tests running while they wait on the page's)
const alive = setInterval(() => {}, 1000);
after(() => clearInterval(alive));
after(quietTimers());
const repeating = []; // what the page does again and again
globalThis.setInterval = (fn) => { repeating.push(fn); return 0; };
const { boot } = await import('../web/scripts/app.js');
const { quitTracker } = await import('../web/scripts/quit.js');

test('the open tab is drawn, the others wait until they are opened', async () => {
  await boot();
  const doc = window.document;
  await until(() => doc.querySelector('#summary').innerHTML !== '');
  assert.equal(doc.querySelector('#tab-army').innerHTML, '', 'the Army tab is not drawn while the Collection is open');
  assert.equal(doc.querySelector('#tab-calendar').innerHTML, '');
  click(doc.querySelector('[data-tab="army"]'));
  assert.notEqual(doc.querySelector('#tab-army').innerHTML, '', 'drawn when opened');
  assert.equal(doc.querySelector('#tab-army').hidden, false);
  assert.equal(doc.querySelector('#tab-collection').hidden, true);
  assert.equal(doc.querySelector('#tabbutton-army').getAttribute('aria-selected'), 'true');
  assert.match(doc.querySelector('#reportButton').title, /red dot/, 'the Report a problem tooltip stays after the state arrives');
  assert.equal(doc.querySelector('#tab-army').getAttribute('aria-labelledby'), 'tabbutton-army');
});

test('a click on a notification that names a tab opens it in the window that is open, once', async () => {
  const doc = window.document; // (booted by the test before)
  state.showTab = { tab: 'calendar', n: 7, at: Date.now() };
  const selected = () => doc.querySelector('[data-tab][aria-selected="true"]').dataset.tab;
  doc.dispatchEvent(new window.Event('visibilitychange'));
  await until(() => selected() === 'calendar');
  click(doc.querySelector('[data-tab="army"]'));
  doc.dispatchEvent(new window.Event('visibilitychange'));
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(selected(), 'army', 'the same click is not followed again');
  state.showTab = { tab: 'calendar', n: 8, at: Date.now() - 10 * 60000 };
  doc.dispatchEvent(new window.Event('visibilitychange'));
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(selected(), 'army', 'a click made long ago (before this window opened) is not followed');
});

test('the open tab that shows times is drawn again every half minute and when the window is shown, not while hidden', async () => {
  const doc = window.document;
  const { tick } = await import('../web/scripts/app.js');
  click(doc.querySelector('[data-tab="collection"]'));
  const summary = doc.querySelector('#summary');
  summary.innerHTML = 'stale';
  Object.defineProperty(doc, 'hidden', { value: true, configurable: true });
  tick();
  assert.equal(summary.innerHTML, 'stale', 'a hidden window is left alone');
  Object.defineProperty(doc, 'hidden', { value: false, configurable: true });
  tick();
  assert.notEqual(summary.innerHTML, 'stale', 'the Collection is drawn again, so its "ago" times are true');
  summary.innerHTML = 'stale';
  doc.dispatchEvent(new window.Event('visibilitychange'));
  assert.notEqual(summary.innerHTML, 'stale', 'and again when the window is shown');
});

test('each tab remembers how far it was scrolled, and a tab not seen before starts at the top', async () => {
  const doc = window.document;
  click(doc.querySelector('[data-tab="collection"]'));
  window.scrollTo(0, 340);
  click(doc.querySelector('[data-tab="army"]'));
  assert.equal(window.scrollY, 0, 'the Army tab, not seen before, starts at the top');
  window.scrollTo(0, 120);
  click(doc.querySelector('[data-tab="collection"]'));
  assert.equal(window.scrollY, 340);
  click(doc.querySelector('[data-tab="army"]'));
  assert.equal(window.scrollY, 120);
});

test('after Quit the page says the tracker stopped, and what still runs on it finds what it writes to', async () => {
  const doc = window.document;
  window.close = () => {};
  const failed = [];
  window.addEventListener('error', (e) => { e.preventDefault(); failed.push(e.message); });
  const quitting = quitTracker();
  const dlg = doc.querySelector('#messageDialog');
  await until(() => dlg.open && /Quit the tracker/.test(dlg.textContent));
  dlg.close(String([...dlg.querySelectorAll('button')].findIndex((b) => b.textContent === 'Quit')));
  await quitting;
  assert.deepEqual([...doc.body.children].filter((el) => !el.hidden && el.tagName !== 'DIALOG')
    .map((el) => el.querySelector('h1')?.textContent), ['The tracker has stopped']);
  // the status line, each second, and the tick, each half minute
  assert.deepEqual(repeating.map((fn) => fn.name).filter(Boolean).sort(), ['renderStatus', 'tick']);
  for (const tab of ['collection', 'army', 'calendar']) {
    doc.querySelector(`[data-tab="${tab}"]`)?.click();
    for (const fn of repeating) assert.doesNotThrow(fn, `${fn.name} on ${tab}`);
  }
  // the refresh, with something new to draw
  const before = asked.length;
  Object.assign(state, { rev: 2, gameRunning: true, accounts: [{ id: ACC, label: 'Main', name: 'New name', units: 2 }] });
  doc.dispatchEvent(new window.Event('visibilitychange'));
  await until(() => asked.slice(before).filter((a) => a.url.startsWith('/api/state')).length >= 2);
  await new Promise((r) => { setTimeout(r, 50); });
  assert.match(doc.querySelector('#account').textContent, /2 minis/, 'the new state was drawn');
  assert.deepEqual(failed, []);
  assert.deepEqual(asked.slice(before).map((a) => a.url.split('?')[0]).filter((url) => !['/api/state', '/api/update/check'].includes(url)),
    [], 'no error was sent to the tracker\'s log');
});
