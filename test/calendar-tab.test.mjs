// The Calendar tab (web/scripts/calendar.js), drawn in a page: an event's reward goal stays in sight. Its tree opens on
// the goal's rewards, its header names the goal with one Remove, and other rewards picked offer to replace it.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { fakePage, RULES, until } from './helpers.mjs';
import { DAY } from '../web/scripts/lib/constants.js';

const window = await fakePage('<!doctype html><body><div id="tab-calendar"></div></body>');
window.HTMLElement.prototype.scrollIntoView = () => {};
const now = Date.now();
const reward = (row, col, cost, label, requires = []) => ({ row, col, cost, label, kind: 'currency', amount: 1, requires });
const ev = { id: 'faire', saveId: 'e1', name: 'Test Faire', currency: 'A', family: 'darkmoon',
  schedule: { kind: 'once', start: new Date(now - DAY).toISOString(), end: new Date(now + 3 * DAY).toISOString() },
  rewards: [reward(0, 0, 10, 'Coins'), reward(0, 1, 20, 'Gems'), reward(1, 0, 30, 'Tome', ['0-0'])] };
const tables = { '/static/events.json': { currencies: { A: 'a'.repeat(32) }, events: [ev], rotations: [] },
  '/static/store.json': { offers: {}, gridRarity: {}, xpBoosts: {} } };
const saved = [];
globalThis.fetch = async (url, options) => {
  if (options?.method === 'POST') {
    saved.push(JSON.parse(options.body));
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }
  return new Response(JSON.stringify(tables[String(url).split('?')[0]] ?? {}), { status: 200 });
};
const { setTables, setState, ui } = await import('../web/scripts/core.js');
const { renderCalendar, bindCalendar } = await import('../web/scripts/calendar.js');
setTables(RULES, { minis: [] });
const doc = window.document;
const page = doc.querySelector('#tab-calendar');
// (without the countdowns' redraw every 30 s, which would keep the test running)
const interval = globalThis.setInterval;
globalThis.setInterval = () => 0;
bindCalendar();
globalThis.setInterval = interval;
ui.tab = 'calendar';

const click = (el) => el.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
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
  click(button('Replace goal'));
  await until(() => saved.length);
  assert.deepEqual(saved[0], { account: 'acc', eventId: 'faire', plan: { cost: 20, label: 'Gems', picks: ['0-1'] } });
});

// the page this file made is closed with it, so no timers or listeners outlive it
after(() => window.close());
