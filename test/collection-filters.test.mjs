// The Collection's filters, the planner's header and the Show note (web/scripts/collection.js), drawn in a page: a
// trait the game no longer has, Clear filters, the name search, what the planner counts and says.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakePage, RULES } from './helpers.mjs';

const window = await fakePage(`<!doctype html><body><section id="filters" tabindex="-1"></section><section id="planner"></section>
  <div id="gridCount"></div><select id="show"><option value="owned">Owned</option><option value="all">All</option></select>
  <span id="showNote" hidden></span><select id="sort"><option value="level">Level</option><option value="name">Name</option>
  <option value="rarity">Rarity</option><option value="ready">Ready</option></select><div id="grid"></div></body>`);
// what an earlier version kept (under the old key): a trait the game no longer has, and a name that is not text
window.localStorage.setItem('filters', JSON.stringify({ types: [], families: [], traits: ['Gone'], traitMode: 'any', name: 7 }));
const { setTables, setState } = await import('../web/scripts/core.js');
const { renderFilters, renderGrid, renderPlanner, bindCollection } = await import('../web/scripts/collection.js');
const mini = (slug, family, traits) => ({ slug, name: slug, category: 'Unit', cost: 3, family, role: 'Melee', art: `${slug}.png`,
  traits: traits.map((name) => ({ name })), talents: [], stats: {} });
setTables(RULES, { families: ['Horde', 'Alliance'],
  minis: [mini('grunt', 'Horde', ['Fast']), mini('ogre', 'Alliance', ['Big']), mini('wolf', 'Horde', [])] });
const unit = (id, slug, more = {}) => ({ id, slug, rarity: 0, level: 3, xpLevel: 1, xp: 0, xpNeeded: 20, stars: 1, talents: 0,
  talentPicks: [], ...more });
const doc = window.document;
const draw = () => { renderFilters(); renderPlanner(); renderGrid(); };
const own = (...units) => { setState({ account: 'acc', currencies: [], events: [], units }); draw(); };
const cards = () => [...doc.querySelectorAll('#grid .card')].map((c) => c.querySelector('.name').textContent);
const click = (el) => el.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
const type = (el, text) => { el.value = text; el.dispatchEvent(new window.Event('input', { bubbles: true })); };
const picker = () => doc.querySelector('[data-trait-picker="collection"]');
bindCollection();
own(unit('u1', 'grunt'), unit('u2', 'ogre'));

test('a saved trait that no button offers any more hides nothing, and the button does not count it', () => {
  assert.deepEqual(JSON.parse(window.localStorage.getItem('collectionFilters')).traits, ['Gone'], 'it was kept from before');
  assert.deepEqual(cards().sort(), ['grunt', 'ogre']);
  assert.match(picker().textContent, /^Pick traits/);
  assert.equal(doc.querySelector('[data-filter-clear]').disabled, true, 'nothing is filtered, so nothing to clear');
  assert.equal(doc.querySelector('#gridCount').textContent, '2 minis');
});

test('a trait that is offered filters as before', () => {
  click(picker());
  const box = doc.querySelector('[data-trait-box="Fast"]');
  box.checked = true;
  box.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.deepEqual(cards(), ['grunt']);
  assert.match(picker().textContent, /^1 selected/);
});

test('Clear filters moves the focus to the filters and empties the trait search, and the name', () => {
  type(doc.querySelector('.trait-search'), 'fa');
  doc.querySelector('.name-search').focus();
  type(doc.querySelector('.name-search'), 'gru');
  doc.querySelector('[data-filter-clear]').focus();
  click(doc.querySelector('[data-filter-clear]'));
  assert.equal(doc.activeElement, doc.querySelector('#filters'));
  assert.equal(doc.querySelector('[data-filter-clear]').disabled, true);
  assert.equal(doc.querySelector('.name-search').value, '');
  click(picker());
  assert.equal(doc.querySelector('.trait-search').value, '', 'the search of the traits starts empty');
  click(picker());
  assert.deepEqual(cards().sort(), ['grunt', 'ogre']);
});

test('the name search is the first of the filters, narrows the grid as it is typed in, and is kept', () => {
  const rows = [...doc.querySelectorAll('#filters .filter-row')];
  assert.ok(rows[0].contains(doc.querySelector('.name-search')), 'in the first row');
  const box = doc.querySelector('.name-search');
  box.focus();
  type(box, ' OG ');
  assert.deepEqual(cards(), ['ogre']);
  assert.equal(doc.querySelector('#gridCount').textContent, 'Showing 1 of 2');
  assert.equal(doc.querySelector('.name-search'), box, 'the box is the same one, so typing is not interrupted');
  assert.equal(doc.activeElement, box);
  assert.equal(JSON.parse(window.localStorage.getItem('collectionFilters')).name, ' OG ');
  assert.equal(doc.querySelector('[data-filter-clear]').disabled, false);
  // the planner lists owned minis by their type and faction only, as for the traits
  assert.equal(doc.querySelector('#planner .planner-head .small').textContent, 'All 2 minis');
  type(box, '');
  assert.equal(cards().length, 2);
});

test('the planner counts the minis it can list, not the always owned ones, and says what is true when it is empty', () => {
  own(unit('u1', 'grunt'), unit('u2', 'ogre'), unit('s1', 'wolf', { synthetic: true }));
  assert.equal(doc.querySelector('#planner .planner-head .small').textContent, 'All 2 minis');
  click(doc.querySelector('[data-filter-family="Horde"]'));
  assert.equal(doc.querySelector('#planner .planner-head .small').textContent, 'Filtered: 1 of 2 minis');
  click(doc.querySelector('[data-filter-clear]'));
  own();
  assert.match(doc.querySelector('#planner').textContent, /No owned minis yet\./);
  click(doc.querySelector('[data-filter-family="Alliance"]'));
  assert.match(doc.querySelector('#planner').textContent, /No owned minis match the filters\./);
  click(doc.querySelector('[data-filter-clear]'));
});

test('"Owned + not owned" says that the owned minis come first', () => {
  const show = doc.querySelector('#show');
  assert.equal(doc.querySelector('#showNote').hidden, true);
  show.value = 'all';
  show.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.equal(doc.querySelector('#showNote').hidden, false);
  assert.equal(doc.querySelector('#showNote').textContent, 'Owned minis first, then the ones you do not own.');
  show.value = 'owned';
  show.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.equal(doc.querySelector('#showNote').hidden, true);
});

test('Clear filters says why it is off when nothing is filtered, and is a plain button when something is', () => {
  own(unit('u1', 'grunt'), unit('u2', 'ogre'));
  const clear = doc.querySelector('[data-filter-clear]');
  assert.equal(clear.disabled, true);
  assert.equal(clear.title, 'No filters are on');
  type(doc.querySelector('.name-search'), 'og');
  assert.equal(doc.querySelector('[data-filter-clear]').disabled, false);
  assert.equal(doc.querySelector('[data-filter-clear]').title, 'Show every mini again');
  type(doc.querySelector('.name-search'), '');
  assert.equal(doc.querySelector('[data-filter-clear]').title, 'No filters are on');
});

test('a flag on a card can be reached by keyboard and shows its tip while it has the focus', () => {
  own(unit('u1', 'grunt', { talents: 1 })); // (one talent bought and none ticked: the card says to check them)
  const flags = [...doc.querySelectorAll('#grid .card .flag')];
  assert.ok(flags.length >= 1, 'a flag is on the card');
  for (const flag of flags) {
    assert.equal(flag.getAttribute('tabindex'), '0');
    assert.ok(flag.dataset.tip && flag.dataset.tip === flag.title, 'the tip a hover shows is the one the focus shows');
  }
  assert.equal(flags.find((f) => /Check talents/.test(f.textContent)).dataset.tip,
    'The ticked talents don\'t match the game\'s count');
});
