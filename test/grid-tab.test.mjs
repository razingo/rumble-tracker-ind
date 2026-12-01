// The G.R.I.D. tab (web/scripts/grid.js), drawn in a page: Grids seen shows a mini the tracker's game data doesn't
// have yet as a "?", not as an XP boost.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakePage, RULES } from './helpers.mjs';

const window = await fakePage('<!doctype html><body><div id="tab-grid"></div></body>');
const store = { gridRarity: { 0: { name: 'Common', coins: 90 } }, xpBoosts: { 7: { name: 'Modest XP Boost' } } };
globalThis.fetch = async () => new Response(JSON.stringify(store), { status: 200 });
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
