// The Collection tab's summary cards and its "Not in game data yet" list (web/scripts/collection.js), drawn in a page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakePage, RULES } from './helpers.mjs';

const window = await fakePage(`<!doctype html><body><div id="currencies"></div><div id="summary"></div>
  <section id="needs"></section></body>`);
const { setTables, setState } = await import('../web/scripts/core.js');
const { renderSummary, renderNeeds, renderCurrencies } = await import('../web/scripts/collection.js');
const mini = (slug) => ({ slug, name: slug, category: 'Unit', cost: 3, family: 'Horde', role: 'Melee', art: `${slug}.png`,
  traits: [], talents: [], stats: {} });
setTables(RULES, { minis: [mini('grunt'), mini('ogre'), mini('wolf')] });
const unit = (id, slug, more = {}) => ({ id, slug, rarity: 0, level: 3, xpLevel: 1, xp: 0, xpNeeded: 20, stars: 1, talents: 0,
  talentPicks: [], ...more });
const doc = window.document;
const cards = () => Object.fromEntries([...doc.querySelectorAll('#summary .stat-card')]
  .map((c) => [c.querySelector('.stat-label').textContent, c.querySelector('.stat-value').textContent]));

test('the summary counts the minis owned against the game\'s, and says how many are not in the game data yet', () => {
  setState({ account: 'acc', currencies: [], events: [], units: [unit('u1', 'grunt'), unit('u2', null)] });
  renderSummary();
  assert.equal(cards()['Minis owned'], '1 / 3', 'only minis of the game data count against it');
  assert.match(doc.querySelector('#summary .stat-card').textContent, /1 not in the tracker's game data yet/);
  setState({ account: 'acc', currencies: [], events: [], units: [unit('u1', 'grunt'), unit('u3', 'ogre')] });
  renderSummary();
  assert.match(doc.querySelector('#summary .stat-card').textContent, /all in the tracker's game data/);
});

test('minis the game data does not have yet are listed to be named, the most recently changed first, and a dozen at most', () => {
  const unknown = Array.from({ length: 14 }, (_, i) => unit(`n${i}`, null));
  const events = [{ id: 'n3', t: '2026-05-06T10:00:00Z', kind: 'xp' }];
  setState({ account: 'acc', currencies: [], events, units: [unit('u1', 'grunt'), ...unknown] });
  renderNeeds();
  const needs = doc.querySelector('#needs');
  assert.equal(needs.hidden, false);
  assert.match(needs.querySelector('h2').textContent, /Not in game data yet \(14\)/);
  assert.equal(needs.querySelectorAll('select[data-unit-name]').length, 12);
  assert.equal(needs.querySelector('select[data-unit-name]').dataset.unitName, 'n3', 'the one that changed last is first');
  assert.match(needs.textContent, /and 2 more/);
  assert.ok(needs.querySelector('select[data-unit-name] option[value="ogre"]'), 'a mini the account has not named is offered');
  assert.equal(needs.querySelector('select[data-unit-name] option[value="grunt"]'), null, 'one it already has is not');
});

test('nothing needs naming: the list is hidden, and the currencies the other tabs show are left out', () => {
  setState({ account: 'acc', events: [], units: [unit('u1', 'grunt')],
    currencies: [{ id: RULES.currencyIds.arcEnergy, name: 'Arc Energy', balance: 5, lifetime: 9 }, { id: 'tickets', name: 'Tickets',
      balance: 2, lifetime: 2, slot: 1 }] });
  renderNeeds();
  assert.equal(doc.querySelector('#needs').hidden, true);
  renderCurrencies();
  assert.equal(doc.querySelectorAll('#currencies .currency').length, 1);
  assert.match(doc.querySelector('#currencies .currency').title, /Arc Energy · earned all time: 9/);
});

test('Upgrades ready now says how many the account can pay for together', () => {
  // three minis at the second rarity with the stars, 400 Arc Energy and one core: each is ready alone, one is payable
  const R = RULES.currencyIds;
  const ready = [1, 2, 3].map((i) => unit(`r${i}`, 'grunt', { rarity: 1, stars: 10 }));
  setState({ account: 'acc', events: [], units: ready,
    currencies: [{ id: R.arcEnergy, name: 'Arc Energy', balance: 400 }, { id: R.epicCore, name: 'Epic Core', balance: 1 }] });
  renderSummary();
  const card = [...doc.querySelectorAll('#summary .stat-card')].find((c) => /Upgrades ready now/.test(c.textContent));
  assert.equal(card.querySelector('.stat-value').textContent, '3');
  assert.match(card.textContent, /you can pay for 1 of them/);
  setState({ account: 'acc', events: [], units: ready,
    currencies: [{ id: R.arcEnergy, name: 'Arc Energy', balance: 900 }, { id: R.epicCore, name: 'Epic Core', balance: 3 }] });
  renderSummary();
  assert.match([...doc.querySelectorAll('#summary .stat-card')].find((c) => /Upgrades ready now/.test(c.textContent)).textContent,
    /you can pay for all of them/);
});

test('a currency the game data has no name for is shown as a new currency, with what is in it', () => {
  setState({ account: 'acc', events: [], units: [], currencies: [{ id: 'ffff0000aaaa1111', name: null, balance: 500, lifetime: 900 },
    { id: 'ffff0000aaaa2222', name: null, balance: 0, lifetime: 0 }] });
  renderCurrencies();
  const chips = [...doc.querySelectorAll('#currencies .currency')];
  assert.equal(chips.length, 1, 'an empty one is not worth a chip');
  assert.equal(chips[0].querySelector('span').textContent, 'New currency');
  assert.equal(chips[0].querySelector('b').textContent, '500');
});

test('the cards of the Collection show the small portraits, the side panel the large one', async () => {
  const { openDrawer } = await import('../web/scripts/drawer.js');
  // (a copy of the module that starts with the minis not owned shown too)
  window.localStorage.setItem('collectionShow', JSON.stringify('all'));
  const { renderGrid, renderPlanner } = await import('../web/scripts/collection.js?all');
  window.localStorage.removeItem('collectionShow');
  doc.body.insertAdjacentHTML('beforeend', '<div id="grid"></div><div id="gridCount"></div><p id="showNote"></p><div id="planner"></div>'
    + '<aside id="drawer" hidden><div class="drawer-body"></div></aside>');
  const both = (slug) => ({ ...mini(slug), art: `art/${slug}.webp`, artSmall: `art-small/${slug}.webp` });
  setTables({ ...RULES, maxLevel: 31 }, { minis: [both('grunt'), both('ogre')] });
  setState({ account: 'acc', currencies: [], events: [], units: [unit('u1', 'grunt')] });
  renderGrid();
  assert.equal(doc.querySelector('[data-unit-open="u1"] img.art').getAttribute('src'), '/static/art-small/grunt.webp');
  assert.equal(doc.querySelector('.card.missing img.art').getAttribute('src'), '/static/art-small/ogre.webp', 'one not owned');
  renderPlanner();
  assert.equal(doc.querySelector('#planner .plan-row img').getAttribute('src'), '/static/art-small/grunt.webp', 'the next steps');
  setState({ account: 'acc', currencies: [], events: [], units: [unit('u9', 'ogre', { synthetic: true })] });
  renderGrid();
  assert.equal(doc.querySelector('[data-unit-open="u9"] img.art').getAttribute('src'), '/static/art-small/ogre.webp', 'one always owned');
  setState({ account: 'acc', currencies: [], events: [], units: [unit('u1', 'grunt')] });
  openDrawer({ kind: 'unit', id: 'u1' });
  assert.equal(doc.querySelector('.drawer-head img').getAttribute('src'), '/static/art/grunt.webp');
});
