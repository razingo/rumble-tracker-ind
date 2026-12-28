// The G.R.I.D. tab (web/scripts/grid.js), drawn in a page: Grids seen shows a mini the tracker's game data doesn't
// have yet as a "?", not as an XP boost.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakePage, RULES, mockFetch } from './helpers.mjs';
import { setTimeLocale } from '../web/scripts/lib/format.js';

const window = await fakePage('<!doctype html><body><div id="tab-grid"></div></body>');
const store = { gridRarity: { 0: { name: 'Common', coins: 90 } }, xpBoosts: { 7: { name: 'Modest XP Boost' } } };
mockFetch(() => store);
const { setTables, setState, ui } = await import('../web/scripts/core.js');
const { renderGridTab } = await import('../web/scripts/grid.js');
setTables(RULES, { minis: [{ slug: 'footmen', name: 'Footmen', art: 'art/footmen.png', category: 'Unit' }] });

test('Grids seen: a known mini, a new one as "?" with its name, and an XP boost', async () => {
  ui.tab = 'grid';
  const items = [{ mini: 'aaaa', slug: 'footmen', rarity: 0 }, { mini: '0123456789abcdef', rarity: 0 }, { xpBoost: 7 }];
  setState({ units: [], currencies: [], shop: { grid: { rows: [] } },
    gridHistory: [{ id: 'g1', seen: '2026-11-30T12:00:00Z', items }] });
  await renderGridTab();
  const shown = [...window.document.querySelectorAll('.grid-hist .history-items > *')];
  assert.deepEqual(shown.map((x) => [x.className, x.textContent]), [['', ''], ['history-new', '?'], ['history-xp', 'XP']]);
  assert.match(shown[1].title, /^New mini 01234567 isn't in the tracker's game data yet$/);
});

test('a new mini on the board is not taken for another new mini the account owns', async () => {
  ui.tab = 'grid';
  setState({ units: [{ id: 'owned-new', slug: null, level: 9, rarity: 1, stars: 0, xpLevel: 1, talents: 0 }], currencies: [],
    shop: { grid: { refresh: null, rows: [[{ mini: 'ffffeeee00001111', slug: null, rarity: 0 }]] } }, gridHistory: [] });
  await renderGridTab();
  const meta = window.document.querySelector('.grid-slot .grid-meta').textContent;
  assert.doesNotMatch(meta, /Level/, 'no level: it isn\'t owned');
});

// (a day and time of its own: the same words are on screen every time)
const now = Date.UTC(2026, 10, 18, 12);
const text = (selector) => window.document.querySelector(selector)?.textContent.replace(/\s+/g, ' ').trim();
const withGame = (extra) => ({ units: [], currencies: [], gameRunning: true, shop: { grid: { rows: [], ...extra } }, gridHistory: [] });

test('with no grids logged, the cooldown panel says what is missing and what makes it appear, with no count of grids', async () => {
  setTimeLocale('en-US');
  ui.tab = 'grid';
  setState(withGame({}));
  await renderGridTab();
  assert.match(text('.cooldown-list'), /^No minis are cooling down yet\. They are listed here once the tracker has seen a grid\.$/);
  assert.doesNotMatch(text('.grid-layout'), /Based on 0 grids/);
});

test('the cooldown note says how many of the latest grids it is based on, and since when', async () => {
  ui.tab = 'grid';
  const items = [{ mini: 'aaaa', slug: 'footmen', rarity: 0 }];
  const history = Array.from({ length: 120 }, (_, i) => ({ id: `g${i}`, seen: new Date(now - (120 - i) * 3600000).toISOString(), items }));
  setState({ ...withGame({}), gridHistory: history });
  const zone = process.env.TZ;
  process.env.TZ = 'UTC'; // (so the date is the same on every PC)
  try {
    await renderGridTab();
  } finally {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  }
  assert.match(text('.grid-layout'), /Based on the last 120 grids, since Nov 13, 2026/);
  assert.match(window.document.querySelector('.cooldown-chip').title, /^First seen /, 'the chip says first seen, which is what is logged');
  assert.equal(window.document.querySelectorAll('.grid-hist li').length, 30, 'the list shows the last 30');
  assert.match(text('.grid-hist .section-head'), /the last 30/);
});

test('"Refreshing now" is said only while the game runs, and the countdown is kept true by the tick', async () => {
  ui.tab = 'grid';
  const past = new Date(now - 3600000).toISOString();
  setState(withGame({ refresh: past }));
  const realNow = Date.now;
  Date.now = () => now;
  try {
    await renderGridTab();
    assert.match(text('.grid-timer'), /^Refreshing now\./);
    setState({ ...withGame({ refresh: past }), gameRunning: false });
    await renderGridTab();
    assert.doesNotMatch(text('.grid-timer'), /Refreshing now/);
    assert.match(text('.grid-timer'), /closed/, 'it says why nothing is refreshing');
    setState(withGame({ refresh: new Date(now + 2 * 3600000).toISOString() }));
    await renderGridTab();
    const left = window.document.querySelector('.grid-timer [data-until]');
    assert.equal(left.textContent, '2h 0m');
  } finally {
    Date.now = realNow;
  }
});

test('the board and the grids seen show the small portraits', async () => {
  setTables(RULES, { minis: [{ slug: 'footmen', name: 'Footmen', art: 'art/footmen.webp', artSmall: 'art-small/footmen.webp',
    category: 'Unit' }] });
  ui.tab = 'grid';
  const item = { mini: 'aaaa', slug: 'footmen', rarity: 0 };
  setState({ units: [], currencies: [], shop: { grid: { refresh: null, rows: [[item]] } },
    gridHistory: [{ id: 'g9', seen: '2026-11-30T12:00:00Z', items: [item] }] });
  await renderGridTab();
  const pictures = [...window.document.querySelectorAll('.grid-art img, .history-items img, .cooldown-chip img')];
  assert.ok(pictures.length >= 3);
  assert.deepEqual([...new Set(pictures.map((i) => i.getAttribute('src')))], ['/static/art-small/footmen.webp']);
});
