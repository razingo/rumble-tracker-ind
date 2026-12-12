// The account name box in the page's header (web/scripts/app.js), booted from the real web/index.html: it is off with
// no account to name, refuses a name another account has, and says nothing is wrong when the name was saved but the
// page could not read the state again.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { realPage, RULES, until, mockFetch, ACC, quietTimers } from './helpers.mjs';

const window = await realPage();
window.HTMLElement.prototype.scrollIntoView = () => {};
window.CSS.escape ??= (s) => String(s);
const OTHER = 'b'.repeat(32);
const state = { rev: 1, account: ACC, accounts: [{ id: ACC, label: 'Main', name: '', units: 1 },
  { id: OTHER, label: 'Alt', name: 'Alt', units: 1 }], units: [], currencies: [], plans: {}, armies: [], armyTags: [], changes: [],
events: [], activeEvents: [], problems: 0, update: {}, appVersion: '1.0.0', gameRunning: false, lastScan: null, lastError: null,
dataStatus: { dataVersion: 'd1' }, standalone: false };
const tables = { '/static/rules.json': RULES, '/static/minis.json': { minis: [] }, '/static/events.json': { currencies: {}, events: [],
  rotations: [] }, '/static/store.json': { offers: {}, gridRarity: {}, xpBoosts: {} } };
let stateDown = false; // the state can't be read
const saved = [];
mockFetch((url, options) => {
  if (url === '/api/name') {
    saved.push(JSON.parse(options.body));
    return { ok: true };
  }
  if (url.startsWith('/api/state')) {
    if (stateDown) return new Response('{}', { status: 500 });
    return structuredClone(state); // (the page keeps what it is given: a copy, so a change here is a new answer)
  }
  return tables[url.split('?')[0]] ?? {};
}, false);
// (the page's own timers are unref'd by quietTimers: this one keeps the tests running while they wait on the page's)
const alive = setInterval(() => {}, 1000);
after(() => clearInterval(alive));
after(quietTimers());
const { boot } = await import('../web/scripts/app.js');
const { refresh } = await import('../web/scripts/data.js');
const doc = window.document;
const box = () => doc.querySelector('#accountLabel');
const rename = (value) => {
  box().value = value;
  box().dispatchEvent(new window.Event('change', { bubbles: true }));
};
const alertText = () => doc.querySelector('#messageDialog')?.textContent || '';

test('the name box is on with an account, and off with none', async () => {
  await boot();
  await until(() => doc.querySelector('#account').options.length === 2);
  assert.equal(box().disabled, false);
  const accounts = state.accounts;
  Object.assign(state, { rev: 2, account: null, accounts: [] });
  await refresh();
  await until(() => box().disabled);
  assert.equal(box().title, 'There is no account to name yet');
  Object.assign(state, { rev: 3, account: ACC, accounts });
  await refresh();
  await until(() => !box().disabled);
});

test('a name another account has is refused by the page, and the box shows the name it kept', async () => {
  saved.length = 0;
  rename(' alt ');
  await until(() => /That name is used by another account\./.test(alertText()));
  assert.deepEqual(saved, [], 'nothing is sent');
  assert.equal(box().value, '');
  doc.querySelector('#messageDialog').close();
});

test('a saved name is not called unsaved when the state can not be read afterwards', async () => {
  saved.length = 0;
  doc.querySelector('#messageDialog').innerHTML = '';
  stateDown = true;
  rename('Fresh');
  await until(() => saved.length === 1);
  await new Promise((r) => setTimeout(r, 100));
  assert.doesNotMatch(alertText(), /Not saved/);
  stateDown = false;
});
