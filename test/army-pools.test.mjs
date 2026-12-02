// The Army tab's two pools (web/scripts/army-pools.js): what each lists, how searching and the type and faction filters
// narrow it, and when Clear filters can be pressed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakePage, mockFetch, RULES, until } from './helpers.mjs';

const window = await fakePage('<!doctype html><body><div id="tab-army"></div><dialog id="messageDialog"></dialog></body>');
window.HTMLDialogElement.prototype.showModal = function show() { this.open = true; };
mockFetch(() => ({ ok: true, unchanged: true, rev: 1 }));
const { setTables, setState, ui } = await import('../web/scripts/core.js');
const { renderArmy, bindArmy } = await import('../web/scripts/army.js');
const mini = (slug, category, family, more = {}) => ({ slug, name: slug, category, cost: 3, family, role: 'Melee', art: `${slug}.png`,
  traits: [], talents: [], stats: {}, ...more });
setTables(RULES, { minis: [mini('thrall', 'Leader', 'Horde'), mini('grunt', 'Unit', 'Horde'), mini('ogre', 'Unit', 'Horde'),
  mini('knight', 'Unit', 'Alliance'), mini('bolt', 'Spell', 'Alliance')], families: ['Alliance', 'Horde'] });
const unit = (id, slug) => ({ id, slug, rarity: 1, level: 5, xpLevel: 2, xp: 0, xpNeeded: 20, stars: 1, talents: 0, talentPicks: [] });
const draft = { id: 'a1', name: 'Raid', leader: 'thrall', minis: ['grunt', null, null, null, null, null], talents: {}, tags: [],
  description: '' };
setState({ account: 'acc', rev: 1, currencies: [], savedArmies: [], draft, armyTags: [],
  units: [unit('u1', 'thrall'), unit('u2', 'grunt'), unit('u3', 'ogre'), unit('u4', 'knight'), unit('u5', 'bolt')] });
ui.tab = 'army';
bindArmy();
const page = window.document.querySelector('#tab-army');
const cards = (kind) => [...page.querySelectorAll(`#pool-${kind} .pool-card`)].map((c) => c.dataset.poolSlug).sort();
const press = (selector) => page.querySelector(selector).dispatchEvent(new window.MouseEvent('click', { bubbles: true }));

test('the pools list what the account owns, leaders apart from units and spells, and mark what is on the board', async () => {
  await renderArmy();
  await until(() => cards('units').length);
  assert.deepEqual(cards('leaders'), ['thrall']);
  assert.deepEqual(cards('units'), ['bolt', 'grunt', 'knight', 'ogre']);
  assert.ok(page.querySelector('#pool-units [data-pool-slug="grunt"]').classList.contains('used'), 'on the board');
  assert.ok(!page.querySelector('#pool-units [data-pool-slug="ogre"]').classList.contains('used'));
  assert.equal(page.querySelector('#pool-units .clear-filters').disabled, true, 'nothing to clear yet');
});

test('a type or faction filter narrows a pool, and Clear filters brings everything back', async () => {
  press('#pool-units [data-pool-type="Spell"]');
  await until(() => cards('units').length === 1);
  assert.deepEqual(cards('units'), ['bolt']);
  assert.equal(page.querySelector('#pool-units .clear-filters').disabled, false);
  press('#pool-units .clear-filters');
  await until(() => cards('units').length === 4);
  press('#pool-units [data-pool-family="Horde"]');
  await until(() => cards('units').length === 2);
  assert.deepEqual(cards('units'), ['grunt', 'ogre']);
  assert.deepEqual(cards('leaders'), ['thrall'], 'the other pool is left as it was');
  press('#pool-units .clear-filters');
  await until(() => cards('units').length === 4);
});

test('a search narrows a pool by name as it is typed', async () => {
  const box = page.querySelector('#pool-units .pool-search');
  box.value = 'og';
  box.dispatchEvent(new window.Event('input', { bubbles: true }));
  await until(() => cards('units').length === 1);
  assert.deepEqual(cards('units'), ['ogre']);
});
