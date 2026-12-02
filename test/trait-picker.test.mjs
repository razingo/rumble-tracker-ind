// The trait picker (web/scripts/trait-picker.js): what it draws, and how its events reach its own tab only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakePage } from './helpers.mjs';

const window = await fakePage('<!doctype html><body><div id="root"></div></body>');
const { traitPicker, bindTraitPicker } = await import('../web/scripts/trait-picker.js');
const { filterChip, toggleIn } = await import('../web/scripts/page-parts.js');
const root = window.document.querySelector('#root');
const traits = ['Armor', 'Fire', 'Flying', 'Rage'].map((name) => ({ name, icon: `traits/${name}.png` }));
const draw = (options) => { root.innerHTML = traitPicker({ scope: 'collection', traits, label: 'Pick traits', ...options }); };

test('a closed picker is a button; an open one lists the chosen traits first, then the rest', () => {
  draw({ filter: { traits: ['Rage'], traitMode: 'all' }, open: false });
  assert.equal(root.querySelector('.trait-popup'), null);
  assert.equal(root.querySelector('[data-trait-picker]').getAttribute('aria-pressed'), 'true');
  draw({ filter: { traits: ['Rage'], traitMode: 'all' }, open: true });
  const names = [...root.querySelectorAll('.trait-option')].map((o) => o.dataset.traitName);
  assert.deepEqual(names, ['rage', 'armor', 'fire', 'flying']);
  assert.ok(root.querySelector('.trait-separator'));
  assert.equal(root.querySelector('[data-trait-mode="all"]').getAttribute('aria-pressed'), 'true');
  assert.ok(root.querySelector('[data-trait-clear]'), 'a chosen trait can be cleared');
  assert.equal(root.querySelector('[data-trait-box="Rage"]').checked, true);
});

test('a search hides the traits that do not match, and a count shows beside each trait', () => {
  draw({ filter: { traits: [], traitMode: 'any' }, open: true, query: 'fl', count: (name) => name.length });
  const hidden = [...root.querySelectorAll('.trait-option')].filter((o) => o.hidden).map((o) => o.dataset.traitName);
  assert.deepEqual(hidden, ['armor', 'fire', 'rage']);
  assert.equal(root.querySelector('[data-trait-name="fire"] small').textContent, '4');
  assert.equal(root.querySelector('[data-trait-mode="any"]').getAttribute('aria-pressed'), 'true');
});

test('a picker answers only the events of its own scope', () => {
  draw({ filter: { traits: [], traitMode: 'all' }, open: true });
  const heard = [];
  const on = (tag) => ({ isOpen: () => true, close: () => {}, toggle: () => heard.push(`${tag} toggle`),
    mode: (m) => heard.push(`${tag} ${m}`), clear: () => heard.push(`${tag} clear`),
    tick: (n) => heard.push(`${tag} tick ${n}`), search: (q) => heard.push(`${tag} search ${q}`) });
  bindTraitPicker(root, 'collection', on('mine'));
  bindTraitPicker(root, 'leaders', on('other'));
  root.querySelector('[data-trait-picker]').click();
  root.querySelector('[data-trait-mode="any"]').click();
  const box = root.querySelector('[data-trait-box="Fire"]');
  box.checked = true;
  box.dispatchEvent(new window.Event('change', { bubbles: true }));
  const search = root.querySelector('.trait-search');
  search.value = 'fi';
  search.dispatchEvent(new window.Event('input', { bubbles: true }));
  assert.deepEqual(heard, ['mine toggle', 'mine any', 'mine tick Fire', 'mine search fi']);
  assert.equal(root.querySelector('[data-trait-name="armor"]').hidden, true, 'typing narrows the list in place');
});

test('the filter chip says whether it is on, dims when nothing is behind it, and escapes its words', () => {
  root.innerHTML = filterChip({ label: 'Units', on: true, attrs: { 'data-x': 'a"b' }, count: 3, title: 'A "tip"' })
    + filterChip({ label: 'Spells', on: false, attrs: { 'data-x': 's' }, count: 0, dim: true, small: true });
  const [units, spells] = root.querySelectorAll('button');
  assert.equal(units.getAttribute('aria-pressed'), 'true');
  assert.equal(units.dataset.x, 'a"b');
  assert.equal(units.title, 'A "tip"');
  assert.equal(units.querySelector('small').textContent, '3');
  assert.ok(spells.classList.contains('empty') && spells.classList.contains('small-chip'));
  const list = ['a'];
  toggleIn(list, 'b');
  toggleIn(list, 'a');
  assert.deepEqual(list, ['b']);
});
