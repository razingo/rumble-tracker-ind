// A mini's side panel (web/scripts/drawer.js), drawn in a page: the note over the talents, and a leader's army slots
// when a change can't be saved.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { fakePage, RULES, until, mockFetch } from './helpers.mjs';

const window = await fakePage(`<!doctype html><body><aside id="drawer" hidden><div class="drawer-body"></div></aside>
  <dialog id="messageDialog"></dialog></body>`);
const { setTables, setState } = await import('../web/scripts/core.js');
const { openDrawer, renderDrawer, bindDrawer } = await import('../web/scripts/drawer.js');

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
  mockFetch(() => new Response(JSON.stringify({ error: 'Refused.' }), { status: 400 }), t);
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
  mockFetch(() => new Response(JSON.stringify({ error: 'The game is running.' }), { status: 400 }), t);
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

test('a mini still waiting under Not in game data yet is named in the not-owned note', () => {
  setState({ account: 'acc', units: [unit('u5', null, { slug: null })], currencies: [] });
  openDrawer({ kind: 'mini', slug: 'footmen' });
  assert.match(doc.querySelector('.drawer-body').textContent, /still waiting under Not in game data yet/);
});

test('the panel takes the keyboard when it opens, keeps Tab inside, and gives the focus back when it closes', () => {
  doc.querySelector('#messageDialog').open = false; // (the one the test before left open)
  // (a panel the tests before left open)
  doc.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  const tile = doc.createElement('button');
  tile.textContent = 'tile';
  doc.body.prepend(tile);
  tile.focus();
  setState({ account: 'acc', units: [unit('u6', 'footmen')], currencies: [] });
  openDrawer({ kind: 'unit', id: 'u6' });
  const body = doc.querySelector('.drawer-body');
  assert.equal(doc.activeElement, body.querySelector('[data-close]'), 'the close button has the focus');
  const key = (init) => doc.dispatchEvent(new window.KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
  const inside = [...body.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),'
    + 'textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')];
  inside.at(-1).focus();
  key({ key: 'Tab' });
  assert.equal(doc.activeElement, inside[0], 'Tab from the last control goes to the first');
  key({ key: 'Tab', shiftKey: true });
  assert.equal(doc.activeElement, inside.at(-1), 'Shift+Tab from the first goes to the last');
  key({ key: 'Escape' });
  assert.equal(doc.querySelector('#drawer').hidden, true);
  assert.equal(doc.activeElement, tile, 'the focus is back where it was');
});

test('a leader\'s slots name their tier buttons and the lock, so a screen reader can say them', () => {
  setState({ account: 'acc', units: [unit('u7', 'thrall')], currencies: [] });
  openDrawer({ kind: 'unit', id: 'u7' });
  const buttons = [...doc.querySelectorAll('.drawer-body .tier-button')];
  assert.ok(buttons.length, 'the tier buttons are there');
  for (const b of buttons) assert.match(b.getAttribute('aria-label'), /^(Leader slot|Melee slot|Ranged slot|Slot \d+) tier \w+$/);
  assert.match(buttons[0].getAttribute('aria-label'), /^Leader slot tier/, 'the leader is not called slot 0');
  for (const lock of doc.querySelectorAll('.drawer-body .lock')) assert.equal(lock.getAttribute('role'), 'img');
});

test('Save, for a mini that is not named yet, stays off until a mini is picked', () => {
  const form = doc.createElement('div');
  form.innerHTML = '<select data-unit-name="u9"><option value="">Pick a mini…</option><option value="footmen">Footmen</option></select>'
    + '<button data-unit-save="u9" disabled>Save</button>';
  doc.body.append(form);
  const select = form.querySelector('select'), save = form.querySelector('button');
  select.value = 'footmen';
  select.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.equal(save.disabled, false);
  assert.equal(save.title, 'Save which mini this is');
  select.value = '';
  select.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.equal(save.disabled, true);
  assert.equal(save.title, 'Pick which mini this is first');
  form.remove();
});

test('closing the panel finds the card it was opened from again when the cards were drawn anew meanwhile', () => {
  doc.querySelector('#messageDialog').open = false;
  // (one left open)
  doc.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  setState({ account: 'acc', units: [unit('u8', 'footmen')], currencies: [] });
  doc.body.insertAdjacentHTML('afterbegin', '<div id="cards"><button data-unit-open="u8">card</button></div>');
  doc.querySelector('[data-unit-open="u8"]').focus();
  openDrawer({ kind: 'unit', id: 'u8' });
  // (new data came in)
  doc.querySelector('#cards').innerHTML = '<button data-unit-open="u8">card, drawn again</button>';
  doc.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  assert.equal(doc.activeElement.textContent, 'card, drawn again');
});

test('two quick changes to a leader\'s slots are both saved: the second is built on the first', async (t) => {
  const asked = mockFetch((url) => (url.includes('/api/state') ? { unchanged: true } : { ok: true }), t);
  setState({ account: 'acc', units: [unit('u9', 'thrall')], currencies: [], rev: 1 });
  openDrawer({ kind: 'unit', id: 'u9' });
  const tier = (slot, n) => doc.querySelector(`[data-army-tier-slot="${slot}"][data-army-tier="${n}"]`);
  tier(3, 2).dispatchEvent(new window.Event('click', { bubbles: true }));
  tier(4, 3).dispatchEvent(new window.Event('click', { bubbles: true }));
  await until(() => asked.filter((a) => a.url.endsWith('/api/army')).length === 2);
  const sent = asked.filter((a) => a.url.endsWith('/api/army')).map((a) => JSON.parse(a.options.body).slots);
  assert.equal(sent[0][3].tier, 2);
  assert.equal(sent[1][3].tier, 2, 'the first change is still in the second save');
  assert.equal(sent[1][4].tier, 3);
});

const esc = (target = doc) => target.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
const closeAll = () => {
  doc.querySelector('#messageDialog').open = false;
  if (!doc.querySelector('#drawer').hidden) esc();
};

test('closing goes back to the card that was clicked, not the first card of the same mini lower on the page', () => {
  closeAll();
  setState({ account: 'acc', units: [unit('u10', 'footmen')], currencies: [] });
  doc.body.insertAdjacentHTML('afterbegin', `<div id="planner"><button data-unit-open="u10">planner row</button></div>
    <div id="grid"><button data-unit-open="u10">grid card</button></div>`);
  const card = doc.querySelector('#grid button');
  card.focus();
  card.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  assert.equal(doc.querySelector('#drawer').hidden, false);
  doc.querySelector('#grid').innerHTML = '<button data-unit-open="u10">grid card, drawn again</button>';
  esc();
  assert.equal(doc.activeElement.textContent, 'grid card, drawn again');
  doc.querySelector('#planner').remove();
  doc.querySelector('#grid').remove();
});

test('a panel for a mini you did not own shows it as owned once you have it, by unlocking it or by another account', () => {
  closeAll();
  setState({ account: 'a', units: [], currencies: [] });
  openDrawer({ kind: 'mini', slug: 'footmen' });
  assert.match(doc.querySelector('.drawer-body').textContent, /You don't own this mini/);
  setState({ account: 'a', units: [unit('u11', 'footmen')], currencies: [] });
  renderDrawer();
  const body = doc.querySelector('.drawer-body');
  assert.doesNotMatch(body.textContent, /You don't own this mini/);
  assert.ok(body.querySelector('[data-drawer-talent]:not([disabled])'), 'its talents can be ticked');
  // the same for a panel left open on one account when the page shows another that has the mini
  closeAll();
  setState({ account: 'a', units: [], currencies: [] });
  openDrawer({ kind: 'mini', slug: 'footmen' });
  setState({ account: 'b', units: [unit('u14', 'footmen')], currencies: [] });
  renderDrawer();
  assert.doesNotMatch(doc.querySelector('.drawer-body').textContent, /You don't own this mini/);
});

test('a refresh while the level slider is held leaves the slider alone, and draws once it is let go', () => {
  closeAll();
  setState({ account: 'a', units: [unit('u12', 'footmen', { stars: 1 })], currencies: [] });
  openDrawer({ kind: 'unit', id: 'u12' });
  const slider = doc.querySelector('[data-preview-level]');
  slider.dispatchEvent(new window.Event('pointerdown', { bubbles: true }));
  setState({ account: 'a', units: [unit('u12', 'footmen', { stars: 4 })], currencies: [] });
  renderDrawer();
  assert.equal(doc.querySelector('[data-preview-level]'), slider, 'the slider is the same one');
  doc.dispatchEvent(new window.Event('pointerup', { bubbles: true }));
  assert.match(doc.querySelector('.drawer-body').textContent, /Stars\s*4 /, 'the refresh came after the drag');
});

test('Esc in an open list closes the list only, and the next Esc closes the panel', () => {
  closeAll();
  setState({ account: 'a', units: [unit('u13', 'thrall')], currencies: [] });
  openDrawer({ kind: 'unit', id: 'u13' });
  const select = doc.querySelector('[data-army-type="4"]');
  select.focus();
  select.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true })); // (the list opens)
  esc(select);
  assert.equal(doc.querySelector('#drawer').hidden, false, 'the list closed, the panel stays');
  esc(select);
  assert.equal(doc.querySelector('#drawer').hidden, true, 'a list that is shut does not hold Esc back');
});

test('the panel\'s close button has a tip and the same glyph as the pop-ups\' close buttons', () => {
  setState({ account: 'acc', units: [unit('u7', 'footmen')], currencies: [] });
  openDrawer({ kind: 'unit', id: 'u7' });
  const close = doc.querySelector('.drawer-body [data-close]');
  assert.equal(close.textContent, '✕');
  assert.equal(close.title, 'Close');
  assert.equal(close.getAttribute('aria-label'), 'Close');
  doc.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
});
