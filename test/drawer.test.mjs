// A mini's side panel (web/scripts/drawer.js), drawn in a page: the note over the talents, and a leader's army slots
// when a change can't be saved.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { fakePage, RULES, until } from './helpers.mjs';

const window = await fakePage(`<!doctype html><body><aside id="drawer" hidden><div class="drawer-body"></div></aside>
  <dialog id="messageDialog"></dialog></body>`);
// (jsdom has no dialogs: they only need to open and close)
window.HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
const { setTables, setState } = await import('../web/scripts/core.js');
const { openDrawer, bindDrawer } = await import('../web/scripts/drawer.js');

const talent = (name) => ({ name, icon: `talents/${name}.png`, description: `${name} does a thing` });
const mini = (slug, more = {}) => ({ slug, name: slug, category: 'Unit', cost: 3, role: 'Melee', families: [],
  description: '', traits: [], stats: {}, talents: [talent('a'), talent('b'), talent('c')], ...more });
const rules = { ...RULES, maxLevel: 31, talentCostCoins: 100,
  armySlots: { ...RULES.armySlots, types: ['Melee', 'Ranged'],
    tiers: ['None', 'Bronze', 'Silver', 'Gold'].map((name, i) => ({ name, bonus: i, color: '#888' })) } };
setTables(rules, { minis: [mini('footmen'), mini('thrall', { category: 'Leader', armySlotUpgrades: ['Melee', 'Ranged'] })] });
const unit = (id, slug, more = {}) => ({ id, slug, rarity: 1, level: 5, xpLevel: 2, xp: 0, xpNeeded: 20, stars: 1,
  talents: 1, talentPicks: [], ...more });
const doc = window.document;
bindDrawer();

test('more talents ticked than the game says were bought: the note says to untick, and a tick can be taken off', () => {
  setState({ account: 'acc', units: [unit('u1', 'footmen', { talentPicks: [0, 2] })], currencies: [] });
  openDrawer({ kind: 'unit', id: 'u1' });
  assert.match(doc.querySelector('.drawer-body .note.warn').textContent, /bought 1 talent .* more are\s+ticked\. Untick/);
  const boxes = [...doc.querySelectorAll('[data-drawer-talent]')];
  assert.deepEqual(boxes.map((b) => [b.checked, b.disabled]), [[true, false], [false, true], [true, false]]);
});

test('every talent owned: gold ticks in place of boxes that can\'t be changed', () => {
  setState({ account: 'acc', units: [unit('u2', 'footmen', { talents: 3 })], currencies: [] });
  openDrawer({ kind: 'unit', id: 'u2' });
  assert.equal(doc.querySelectorAll('[data-drawer-talent]').length, 0);
  assert.equal(doc.querySelectorAll('.talent-owned').length, 3);
});

test('a slot type that could not be saved goes back to the saved one', async (t) => {
  const real = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ error: 'Refused.' }), { status: 400 });
  t.after(() => { globalThis.fetch = real; });
  setState({ account: 'acc', units: [unit('u3', 'thrall')], currencies: [], rev: 1 });
  openDrawer({ kind: 'unit', id: 'u3' });
  const select = () => doc.querySelector('[data-army-type="4"]');
  const saved = select().value;
  select().value = saved === 'Melee' ? 'Ranged' : 'Melee';
  select().dispatchEvent(new window.Event('change', { bubbles: true }));
  await until(() => doc.querySelector('#messageDialog').open);
  assert.match(doc.querySelector('#messageDialog').textContent, /Refused\./);
  assert.equal(select().value, saved);
});

test('a talent tick that could not be saved goes back, and the player is told', async (t) => {
  const real = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({ error: 'The game is running.' }), { status: 400 });
  t.after(() => { globalThis.fetch = real; });
  const dlg = doc.querySelector('#messageDialog');
  dlg.open = false;
  dlg.dispatchEvent(new window.Event('close')); // (the one the test before left open)
  setState({ account: 'acc', units: [unit('u4', 'footmen', { talents: 1, talentPicks: [0] })], currencies: [], rev: 1 });
  openDrawer({ kind: 'unit', id: 'u4' });
  const boxes = () => [...doc.querySelectorAll('[data-drawer-talent]')];
  boxes()[0].checked = false;
  boxes()[0].dispatchEvent(new window.Event('change', { bubbles: true }));
  await until(() => doc.querySelector('#messageDialog').open);
  assert.match(doc.querySelector('#messageDialog').textContent, /The game is running\./);
  assert.equal(boxes()[0].checked, true, 'the saved tick is shown again');
});

test('a mini still waiting under Needs your input is named in the not-owned note', () => {
  setState({ account: 'acc', units: [unit('u5', null, { slug: null })], currencies: [] });
  openDrawer({ kind: 'mini', slug: 'footmen' });
  assert.match(doc.querySelector('.drawer-body').textContent, /still waiting under Needs your input/);
});

// the page this file made is closed with it, so no timers or listeners outlive it
after(() => window.close());
