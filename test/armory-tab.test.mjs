// The Armory tab (web/scripts/armory.js), drawn in a page with the tracker stood in for: what a card saves when its
// name is changed or cleared, and that an army gone meanwhile is not said to be saved.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { fakePage, RULES, until } from './helpers.mjs';

const window = await fakePage('<!doctype html><body><div id="tab-armory"></div></body>');
window.CSS.escape ??= (s) => String(s);
const saved = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, options) => {
  if (options?.method === 'POST') saved.push([String(url), JSON.parse(options.body)]);
  return new Response(JSON.stringify(options?.method === 'POST' ? { ok: true } : { unchanged: true, rev: 1 }),
    { headers: { 'content-type': 'application/json' } });
};
after(() => { globalThis.fetch = realFetch; });
const { setTables, setState, ui } = await import('../web/scripts/core.js');
const { renderArmory, bindArmory } = await import('../web/scripts/armory.js');
setTables(RULES, { minis: [{ slug: 'thrall', name: 'Thrall', category: 'Leader', cost: 4, family: 'Horde', art: 'a.png',
  traits: [], talents: [] }] });
const army = (id, name) => ({ id, name, leader: 'thrall', minis: [null, null, null, null, null, null], talents: {},
  tags: [], description: '' });
setState({ account: 'acc', rev: 1, units: [], currencies: [], savedArmies: [army('a1', 'Raid'), army('a2', 'PvP')] });
ui.tab = 'armory';
bindArmory();
const doc = window.document;
const nameOf = (id) => doc.querySelector(`[data-armory-id="${id}"] [data-armory-field="name"]`);
const change = (field, value) => {
  field.value = value;
  field.dispatchEvent(new window.Event('change', { bubbles: true }));
};

test('a new name on a card is saved, and the card says so', async () => {
  renderArmory();
  change(nameOf('a1'), ' Molten Core ');
  await until(() => saved.length === 1);
  assert.deepEqual([saved[0][0], saved[0][1].army.id, saved[0][1].army.name], ['/api/armies/save', 'a1', 'Molten Core']);
  await until(() => /Saved\./.test(doc.querySelector('[data-armory-id="a1"] .armory-message')?.textContent || ''));
});

test('a cleared name is not saved, and the field shows the name the army keeps', () => {
  saved.length = 0;
  renderArmory();
  change(nameOf('a2'), '   ');
  assert.equal(saved.length, 0);
  assert.equal(nameOf('a2').value, 'PvP');
});

test('a card of an army deleted meanwhile saves nothing, and says nothing was saved', async () => {
  saved.length = 0;
  renderArmory();
  const field = nameOf('a2');
  // (deleted on the Army tab)
  setState({ account: 'acc', rev: 2, units: [], currencies: [], savedArmies: [army('a1', 'Molten Core')] });
  change(field, 'Renamed');
  for (let i = 0; i < 10; i++) await new Promise((done) => { setImmediate(done); });
  assert.equal(saved.length, 0);
  assert.doesNotMatch(doc.querySelector('#tab-armory').textContent, /Saved\./);
});

// the page this file made is closed with it, so no timers or listeners outlive it
after(() => window.close());
