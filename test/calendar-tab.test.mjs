// The Calendar tab (web/scripts/calendar.js), drawn in a page: an event's reward goal stays in sight. Its tree opens
// on the goal's rewards, its header names the goal with one Remove, and other rewards picked offer to replace it.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { fakePage, RULES, until, mockFetch, click } from './helpers.mjs';
import { DAY, MINUTE } from '../web/scripts/lib/constants.js';
import { tickPage } from '../web/scripts/tick.js';
import { setTimeLocale } from '../web/scripts/lib/format.js';

const window = await fakePage('<!doctype html><body><div id="tab-calendar"></div></body>');
const scrolled = []; // what the page asked the window to scroll to
window.HTMLElement.prototype.scrollIntoView = function scrollIntoView(options) { scrolled.push(options); };
// (a day and time of its own, not the day the tests run on: the same days are on screen every time)
const now = new Date(2026, 10, 18, 12).getTime();
mock.timers.enable({ apis: ['Date'], now });
const reward = (row, col, cost, label, requires = []) => ({ row, col, cost, label, kind: 'currency', amount: 1, requires });
const ev = { id: 'faire', saveId: 'e1', name: 'Test Faire', currency: 'A', family: 'darkmoon',
  schedule: { kind: 'once', start: new Date(now - DAY).toISOString(), end: new Date(now + 3 * DAY).toISOString() },
  rewards: [reward(0, 0, 10, 'Coins'), reward(0, 1, 20, 'Gems'), reward(1, 0, 30, 'Tome', ['0-0']),
    { ...reward(2, 0, 0, 'Free hat'), mini: 'footmen' }] };
// ten more that start in the next weeks (so "Coming up" has more than it shows), and a long monthly event whose runs
// overlap
const later = Array.from({ length: 10 }, (_, i) => ({ id: `later${i}`, saveId: `l${i}`, name: `Later ${i}`, family: 'x',
  schedule: { kind: 'once', start: new Date(now + (5 + i) * DAY).toISOString(), end: new Date(now + (6 + i) * DAY).toISOString() } }));
const long = { id: 'long', saveId: 'lg', name: 'Long one', family: 'y',
  schedule: { kind: 'dayOfMonth', every: 'month', month: 1, fromYear: 2026, day: 1, days: 40, hourUtc: 18 } };
const tables = { '/static/events.json': { currencies: { A: 'a'.repeat(32) }, currencyNames: { epic: 'Epic Upgrade Core' },
    events: [ev, ...later, long], rotations: [] },
  '/static/store.json': { offers: {
    o1: { name: 'Special_X', title: 'A pack', cost: { coins: false, currency: 'Epic Upgrade Core', amount: 5 } },
    o2: { name: 'Daily_Y', title: 'Another', cost: { coins: true, currency: 'Coins', amount: 100 } } }, gridRarity: {}, xpBoosts: {} } };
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
setTimeLocale('en-US');
setTables({ ...RULES, currencyIcons: { epic: 'currency/epicCore.png' } }, { minis: [] });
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

const text = (selector) => page.querySelector(selector)?.textContent.replace(/\s+/g, ' ').trim();

test('a running event counts down in a span the tick keeps true, and is moved out of Running now when it ends', async () => {
  // (the game lists it as running while it does: it only moves out once the game stops listing it too)
  setState({ account: 'acc', units: [], currencies: [], activeEvents: [], plans: {} });
  await renderCalendar();
  const status = page.querySelector('.cal-card .time-highlight [data-until]');
  assert.equal(status.dataset.until, String(now + 3 * DAY), 'it counts to the end of the run');
  assert.equal(status.textContent, '3d 0h');
  const picture = page.querySelector('.cal-card img');
  try {
    mock.timers.setTime(now + 3 * DAY - 20_000);
    assert.equal(tickPage(page, Date.now()), false);
    assert.equal(status.textContent, 'under 1 min', 'never "0m" while it runs');
    assert.equal(page.querySelector('.cal-card img'), picture, 'the picture is not made again');
    mock.timers.setTime(now + 3 * DAY + 1000);
    assert.equal(tickPage(page, Date.now()), true, 'it is over: the tab is drawn again');
    await renderCalendar();
    const running = [...page.querySelectorAll('.panel')].find((p) => /Running now/.test(p.textContent));
    assert.deepEqual([...running.querySelectorAll('.cal-name')].map((x) => x.textContent), ['Long one'],
      'the ended event is gone from Running now');
  } finally {
    mock.timers.setTime(now);
  }
});

test('the Calendar says when the game was last read, not when its events last changed', async () => {
  setState({ account: 'acc', units: [], currencies: [], activeEvents: ['e1'], plans: {},
    activeEventsAt: new Date(now - 3 * 3600000).toISOString(),
    lastScan: new Date(now - 5 * MINUTE).toISOString() });
  await renderCalendar();
  assert.equal(text('.panel .section-head .muted'), 'Game events last read: 5 minutes ago');
  assert.ok(page.querySelector('[data-ago]'), 'kept true by the tick');
});

test('Coming up says how many more there are than it shows', async () => {
  setState({ account: 'acc', units: [], currencies: [], activeEvents: ['e1'], plans: {} });
  await renderCalendar();
  const coming = [...page.querySelectorAll('.panel')].find((p) => /Coming up/.test(p.textContent));
  assert.equal(coming.querySelectorAll('.cal-card').length, 8);
  assert.match(coming.querySelector('.more-upcoming').textContent, /^\+4 more in the next 60 days$/);
});

test('the gold column is the day that holds 18:00 UTC on a Wednesday, also east of UTC+6', async () => {
  const old = process.env.TZ;
  process.env.TZ = 'Asia/Dhaka';
  try {
    setState({ account: 'acc', units: [], currencies: [], activeEvents: ['e1'], plans: {} });
    await renderCalendar();
    const gold = [...page.querySelectorAll('.cal-days .wednesday')].map((x) => x.textContent);
    // November 2026: Wednesdays are 4, 11, 18, 25; at UTC+6 they switch at midnight, so the next day is the gold one
    assert.ok(gold.includes('19') && gold.includes('26'), 'Thursday is gold: ' + gold);
    assert.ok(!gold.includes('18') && !gold.includes('25'));
  } finally {
    if (old === undefined) delete process.env.TZ;
    else process.env.TZ = old;
  }
  await renderCalendar();
});

test('overlapping runs of a long event are in lanes of their own, so none hides another', async () => {
  setState({ account: 'acc', units: [], currencies: [], activeEvents: ['e1'], plans: {} });
  await renderCalendar();
  const label = [...page.querySelectorAll('.cal-row-label')].find((l) => l.textContent.includes('Long one'));
  const track = label.nextElementSibling;
  assert.equal(track.style.getPropertyValue('--lanes'), '2');
  const tops = [...track.querySelectorAll('.cal-bar')].map((b) => b.style.top);
  assert.ok(new Set(tops).size === 2, 'two lanes: ' + tops);
  for (const bar of track.querySelectorAll('.cal-bar')) {
    assert.ok(parseFloat(bar.style.left) + parseFloat(bar.style.width) <= 100.0001, 'inside the track');
  }
});

test('the slider moves the timeline and Today brings it back, with bars drawn for the days shown', async () => {
  setState({ account: 'acc', units: [], currencies: [], activeEvents: ['e1'], plans: {} });
  await renderCalendar();
  const range = () => text('#calendarRange');
  const today = range();
  const slider = page.querySelector('[data-calendar-slider]');
  slider.value = '30';
  slider.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.notEqual(range(), today);
  assert.equal(page.querySelector('[data-calendar-today]').disabled, false);
  click(page.querySelector('[data-calendar-today]'));
  await until(() => range() === today);
  assert.equal(page.querySelector('[data-calendar-today]').disabled, true);
  assert.equal(page.querySelector('[data-calendar-today]').title, 'Already on today');
  const next = page.querySelector('[data-calendar-slider]');
  next.value = '30';
  next.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.equal(page.querySelector('[data-calendar-today]').title, 'Back to today in the middle');
});

test('a price in another currency than coins has that currency\'s icon', async () => {
  setState({ account: 'acc', units: [], currencies: [], activeEvents: [], plans: {},
    shop: { offers: [{ offer: 'o1', expires: new Date(now + 3600000).toISOString() },
      { offer: 'o2', expires: new Date(now + 7200000).toISOString() }], limited: [], grid: { rows: [] } } });
  await renderCalendar();
  const cards = [...page.querySelectorAll('.shop-card')];
  const core = cards.find((c) => /A pack/.test(c.textContent));
  assert.match(core.querySelector('.cal-dates').innerHTML, /<img [^>]*class="currency-icon" src="\/static\/currency\/epicCore\.png"/);
  assert.match(core.querySelector('.cal-dates').textContent, /5\s+Epic Upgrade Core/);
  assert.match(cards.find((c) => /Another/.test(c.textContent)).querySelector('.cal-dates').innerHTML, /gold/);
});

test('a goal is shown at the price the game data gives now, and a goal for rewards that are gone says so', async () => {
  // (the goal was saved at 25: the tree now costs 40 to reach the Tome)
  setState({ account: 'acc', units: [], currencies: [], activeEvents: ['e1'],
    plans: { faire: { cost: 25, label: 'Tome', picks: ['1-0'] } } });
  await renderCalendar();
  click(page.querySelector('[data-calendar-tree="faire"]'));
  await until(() => page.querySelector('#calendarTree'));
  assert.match(text('.tree-goal-line'), /Goal: Tome, 40 tickets \(the price changed from 25\)/);
  assert.match(text('.tree-path-actions'), /Goal set · 40 tickets/, 'the count is in the words, not only in a tip');
  // a goal for a reward that is not in the game any more
  setState({ account: 'acc', units: [], currencies: [], activeEvents: ['e1'],
    plans: { faire: { cost: 25, label: 'Old hat', picks: ['7-7'] } } });
  await renderCalendar();
  assert.match(text('.tree-goal-line'), /Goal: Old hat, no longer in the game/);
  click(page.querySelector('#calendarTree [data-tree-pick="0-1"]'));
  await until(() => page.querySelector('[data-tree-goal="set"]'));
  assert.doesNotMatch(text('[data-tree-goal="set"]'), /Replace goal/);
  assert.match(text('[data-tree-goal="set"]'), /Notify me when I have 20 tickets/);
});

test('rewards that cost nothing are not offered a goal: there is nothing to wait for', async () => {
  setState({ account: 'acc', units: [], currencies: [], activeEvents: ['e1'], plans: {} });
  await renderCalendar();
  click(page.querySelector('#calendarTree [data-tree-pick="2-0"]'));
  await until(() => /Free hat/.test(text('.tree-path-head') || ''));
  assert.equal(page.querySelector('[data-tree-goal="set"]'), null);
  assert.match(text('.tree-path-actions'), /Free to claim now, so there is no goal to set/);
});

test('an offer the store table does not have is called unknown, and has no price and no reset time', async () => {
  setState({ account: 'acc', units: [], currencies: [], activeEvents: [], plans: {},
    shop: { offers: [{ offer: 'newer', expires: new Date(now + 3600000).toISOString() }], limited: [], grid: { rows: [] } } });
  await renderCalendar();
  const card = page.querySelector('.shop-card');
  assert.equal(card.querySelector('.cal-name').textContent, 'Unknown offer');
  assert.equal(card.querySelector('.time-highlight'), null, 'no "Resets in" for a timer nobody knows the meaning of');
  assert.doesNotMatch(card.textContent, /Free|Real money|●/);
});

test('the timeline, the open tree and its picks come back after the page is loaded again', async () => {
  setState({ account: 'acc', units: [], currencies: [], activeEvents: ['e1'], plans: {} });
  await renderCalendar();
  const slider = page.querySelector('[data-calendar-slider]');
  slider.value = '14';
  slider.dispatchEvent(new window.Event('input', { bubbles: true }));
  const range = text('#calendarRange');
  if (!page.querySelector('#calendarTree')) click(page.querySelector('[data-calendar-tree="faire"]'));
  await until(() => page.querySelector('#calendarTree'));
  click(page.querySelector('#calendarTree [data-tree-pick="0-1"]'));
  await until(() => page.querySelectorAll('#calendarTree .target').length);
  const picked = page.querySelectorAll('#calendarTree .target').length;
  // (the page loaded again: a copy of the module has what the first one kept, and nothing else)
  const again = await import('../web/scripts/calendar.js?reloaded');
  await again.renderCalendar();
  assert.equal(text('#calendarRange'), range);
  assert.ok(page.querySelector('#calendarTree'), 'the tree is open');
  assert.equal(page.querySelectorAll('#calendarTree .target').length, picked);
  // a value that is no view at all (damaged, or from another version) is not used
  window.localStorage.setItem('calendarView', JSON.stringify({ offset: 'x', tree: 7, picks: 'no' }));
  const damaged = await import('../web/scripts/calendar.js?damaged');
  await damaged.renderCalendar();
  assert.equal(page.querySelector('#calendarTree'), null);
  assert.notEqual(text('#calendarRange'), range);
});

test('the Rewards button has one name, in its words and its tip', async () => {
  setState({ account: 'acc', units: [], currencies: [], activeEvents: ['e1'], plans: {} });
  await renderCalendar();
  const open = page.querySelector('#calendarTree');
  const b = page.querySelector('.cal-card [data-calendar-tree="faire"]');
  assert.equal(b.textContent.trim(), 'Rewards');
  assert.equal(b.title, open ? "Hide the event's rewards" : "Show the event's rewards");
});

test('the Running badge can be reached by keyboard and shows what it means, and so can a bar', async () => {
  setState({ account: 'acc', units: [], currencies: [], activeEvents: ['e1'], plans: {} });
  await renderCalendar();
  const badge = [...page.querySelectorAll('.cal-badge')].find((x) => /Running in your game/.test(x.textContent));
  assert.equal(badge.getAttribute('tabindex'), '0');
  assert.equal(badge.dataset.tip, 'Your game lists this event as running');
  const bars = [...page.querySelectorAll('.cal-bar')];
  assert.ok(bars.length >= 3);
  for (const bar of bars) {
    assert.equal(bar.getAttribute('tabindex'), '0', 'a bar is a stop for the keyboard');
    assert.ok(bar.dataset.tip.length > 5, 'with the text a hover tip has');
    assert.equal(bar.getAttribute('aria-label'), bar.dataset.tip, 'which a screen reader has too, when the bar is too short to say it');
  }
});

test('the tree opens with a smooth scroll, or a plain jump when Windows asks for reduced motion', async () => {
  setState({ account: 'acc', units: [], currencies: [], activeEvents: ['e1'], plans: {} });
  await renderCalendar();
  const toggle = async () => {
    click(page.querySelector('.cal-card [data-calendar-tree="faire"]'));
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));
  };
  // (matchMedia is the browser's: a stand-in with the answer Windows gives)
  const reduce = (on) => { window.matchMedia = (q) => ({ matches: on && q.includes('prefers-reduced-motion'), media: q }); };
  if (page.querySelector('#calendarTree')) await toggle(); // (closed first, so the next press opens it)
  reduce(false);
  scrolled.length = 0;
  await toggle();
  assert.deepEqual(scrolled.at(-1), { behavior: 'smooth', block: 'start' });
  await toggle(); // closed
  reduce(true);
  scrolled.length = 0;
  await toggle();
  assert.deepEqual(scrolled.at(-1), { behavior: 'auto', block: 'start' });
  await toggle();
  delete window.matchMedia;
});

test('a mini as a reward and in a timed offer has its small portrait', async () => {
  const both = { slug: 'footmen', name: 'Footmen', category: 'Unit', art: 'art/footmen.webp', artSmall: 'art-small/footmen.webp' };
  setTables({ ...RULES, currencyIcons: {} }, { minis: [both] });
  setState({ account: 'acc', units: [], currencies: [], activeEvents: ['e1'],
    shop: { offers: [{ offer: 'o2', slugs: ['footmen'], expires: new Date(now + DAY).toISOString() }] } });
  await renderCalendar();
  if (!page.querySelector('#calendarTree')) click(page.querySelector('[data-calendar-tree="faire"]'));
  await until(() => page.querySelector('#calendarTree'));
  const src = (selector) => page.querySelector(selector)?.getAttribute('src');
  assert.equal(src('.shop-art img'), '/static/art-small/footmen.webp');
  assert.equal(src('#calendarTree img.mini-art'), '/static/art-small/footmen.webp');
});
