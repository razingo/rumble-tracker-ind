// The Collection's cards and lists are written to the page only when what they show changed: a state that brings
// nothing new (a read that found the same save, the half-minute tick with no time on a card) leaves the elements as
// they are, so a hover, a scroll or a loading image is not disturbed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakePage, RULES } from './helpers.mjs';

const window = await fakePage(`<!doctype html><body><div id="currencies"></div><div id="gridCount"></div>
  <div id="grid"></div><ul id="events"></ul><span id="eventsCount"></span></body>`);
const core = await import('../web/scripts/core.js');
const { setTables, setState } = core;
const { renderGrid, renderEvents, renderCurrencies } = await import('../web/scripts/collection.js');
const mini = (slug) => ({ slug, name: slug, category: 'Unit', cost: 3, family: 'Horde', role: 'Melee', art: `${slug}.png`,
  traits: [], talents: [], stats: {} });
setTables(RULES, { minis: [mini('grunt'), mini('ogre'), mini('wolf')] });
const unit = (id, slug, more = {}) => ({ id, slug, rarity: 0, level: 3, xpLevel: 1, xp: 0, xpNeeded: 20, stars: 1, talents: 0,
  talentPicks: [], ...more });
const doc = window.document;

/** How many times the children of `el` were replaced while `fn` ran. */
function writes(el, fn) {
  let n = 0;
  const watch = new window.MutationObserver((list) => { n += list.length; });
  watch.observe(el, { childList: true });
  fn();
  for (const rec of watch.takeRecords()) n += rec.type ? 1 : 0;
  watch.disconnect();
  return n;
}
const stateWith = (units, events = []) => ({ account: 'acc', currencies: [], events, units });

test('the cards are written once for a state that shows the same, and again when a card changes', () => {
  setState(stateWith([unit('u1', 'grunt'), unit('u2', 'ogre')]));
  assert.ok(writes(doc.querySelector('#grid'), renderGrid) > 0, 'the first draw writes the cards');
  setState(stateWith([unit('u1', 'grunt'), unit('u2', 'ogre')])); // another state object, the same cards
  assert.equal(writes(doc.querySelector('#grid'), renderGrid), 0);
  setState(stateWith([unit('u1', 'grunt', { level: 4 }), unit('u2', 'ogre')]));
  assert.ok(writes(doc.querySelector('#grid'), renderGrid) > 0);
  assert.match(doc.querySelector('#grid').textContent, /4/);
});

test('a grid that something else emptied is written again', () => {
  setState(stateWith([unit('u1', 'grunt')]));
  renderGrid();
  doc.querySelector('#grid').innerHTML = '';
  renderGrid();
  assert.ok(doc.querySelector('#grid .card'));
});

test('the currency chips and the changes list are written only when they changed', () => {
  const R = RULES.currencyIds;
  const events = [{ id: 'u1', t: '2026-05-06T10:00:00Z', kind: 'xp', type: 'level', from: 1, to: 2 }];
  setState({ ...stateWith([unit('u1', 'grunt')], events), currencies: [{ id: R.arcEnergy, name: 'Arc Energy', balance: 5 }] });
  assert.ok(writes(doc.querySelector('#currencies'), renderCurrencies) > 0);
  assert.equal(writes(doc.querySelector('#currencies'), renderCurrencies), 0);
  assert.ok(doc.querySelector('#currencies .currency'));
  // (a time is written in the list: the second draw is within the same minute, so the text is the same)
  renderEvents();
  assert.equal(writes(doc.querySelector('#events'), renderEvents), 0);
  setState({ ...core.state, currencies: [{ id: R.arcEnergy, name: 'Arc Energy', balance: 6 }] });
  assert.ok(writes(doc.querySelector('#currencies'), renderCurrencies) > 0);
});
