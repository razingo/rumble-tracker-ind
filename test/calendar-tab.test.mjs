// The Calendar tab (web/scripts/calendar.js), drawn in a page: an event's reward goal stays in sight. Its tree opens
// on the goal's rewards, its header names the goal with one Remove, and other rewards picked offer to replace it.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { fakePage, RULES, until, mockFetch, click } from './helpers.mjs';
import { DAY } from '../web/scripts/lib/constants.js';

const window = await fakePage('<!doctype html><body><div id="tab-calendar"></div></body>');
window.HTMLElement.prototype.scrollIntoView = () => {};
// (a day and time of its own, not the day the tests run on: the same days are on screen every time)
const now = new Date(2026, 10, 18, 12).getTime();
mock.timers.enable({ apis: ['Date'], now });
const reward = (row, col, cost, label, requires = []) => ({ row, col, cost, label, kind: 'currency', amount: 1, requires });
const ev = { id: 'faire', saveId: 'e1', name: 'Test Faire', currency: 'A', family: 'darkmoon',
  schedule: { kind: 'once', start: new Date(now - DAY).toISOString(), end: new Date(now + 3 * DAY).toISOString() },
  rewards: [reward(0, 0, 10, 'Coins'), reward(0, 1, 20, 'Gems'), reward(1, 0, 30, 'Tome', ['0-0'])] };
const tables = { '/static/events.json': { currencies: { A: 'a'.repeat(32) }, events: [ev], rotations: [] },
  '/static/store.json': { offers: {}, gridRarity: {}, xpBoosts: {} } };
const saved = [];
let current = {}; // what the tracker answers when the page asks for its state again (after a save)
const asked = mockFetch((url, options) => {
  if (options?.method === 'POST') {
    saved.push(JSON.parse(options.body));
    return { ok: true };
  }
  if (url.startsWith('/api/state')) return current;
  return tables[url.split('?')[0]] ?? {};
});
const stateAsks = () => asked.filter((a) => a.url.startsWith('/api/state')).length;
const { setTables, setState: setPageState, ui } = await import('../web/scripts/core.js');
const { renderCalendar, bindCalendar } = await import('../web/scripts/calendar.js');
setTables(RULES, { minis: [] });
const setState = (s) => { current = s; setPageState(s); };
const doc = window.document;
const page = doc.querySelector('#tab-calendar');
// (without the countdowns' redraw every 30 s, which would keep the test running)
const interval = globalThis.setInterval;
globalThis.setInterval = () => 0;
bindCalendar();
globalThis.setInterval = interval;
ui.tab = 'calendar';

const button = (text) => [...page.querySelectorAll('button')].find((b) => b.textContent.includes(text));

test('a tree with a goal opens on the goal\'s rewards, says it once, and offers to replace it for other rewards', async () => {
  setState({ account: 'acc', units: [], currencies: [], activeEvents: ['e1'],
    plans: { faire: { cost: 40, label: 'Tome', picks: ['1-0'] } } });
  await renderCalendar();
  click(page.querySelector('[data-calendar-tree="faire"]'));
  await until(() => page.querySelector('#calendarTree'));
  const tree = page.querySelector('#calendarTree');
  assert.match(tree.querySelector('.tree-goal-line').textContent, /Goal:\s+Tome, 40 tickets\s+Remove/);
  assert.match(tree.querySelector('.tree-path-head').textContent, /Cheapest path to Tome: 40 tickets/);
  assert.equal([...tree.querySelectorAll('button')].filter((b) => /remove/i.test(b.textContent)).length, 1,
    'one Remove, in the goal line');
  assert.match(tree.querySelector('.tree-path-actions').textContent, /🔔 Goal set/);
  // other rewards: the button says it replaces the goal
  click(tree.querySelector('[data-tree-pick="0-1"]'));
  await until(() => button('Replace goal'));
  assert.match(button('Replace goal').textContent, /Replace goal \(was Tome\)/);
  const before = stateAsks();
  click(button('Replace goal'));
  await until(() => saved.length);
  assert.deepEqual(saved[0], { account: 'acc', eventId: 'faire', plan: { cost: 20, label: 'Gems', picks: ['0-1'] } });
  // (the page asks for the state again after a save: let that answer land before the next test)
  await until(() => stateAsks() > before);
  await new Promise((r) => setImmediate(r));
});

test('another account does not inherit the open tree or its picks, so a goal can only be saved to the account in view', async () => {
  // (another account first, which closes a tree the test before left open)
  setState({ account: 'before', units: [], currencies: [], activeEvents: ['e1'], plans: {} });
  await renderCalendar();
  setState({ account: 'acc', units: [], currencies: [], activeEvents: ['e1'], plans: {} });
  await renderCalendar();
  click(page.querySelector('[data-calendar-tree="faire"]'));
  await until(() => page.querySelector('#calendarTree'));
  click(page.querySelector('#calendarTree [data-tree-pick="0-1"]'));
  await until(() => page.querySelector('[data-tree-goal="set"]'));
  setState({ account: 'other', units: [], currencies: [], activeEvents: ['e1'], plans: {} });
  await renderCalendar();
  assert.equal(page.querySelector('#calendarTree'), null, 'the tree closes');
  assert.equal(page.querySelector('[data-tree-goal]'), null, 'no goal button is left to save into the other account');
  click(page.querySelector('[data-calendar-tree="faire"]'));
  await until(() => page.querySelector('#calendarTree'));
  assert.equal(page.querySelectorAll('#calendarTree .target').length, 0, 'it opens with nothing picked');
});
