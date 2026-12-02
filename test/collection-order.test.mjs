// The Collection's order and count (web/scripts/lib/collection-order.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sortUnits, sortMinis, collectionTotal, SORTS } from '../web/scripts/lib/collection-order.js';
import { fmt } from '../web/scripts/lib/format.js';

const unit = (name, level, rarity, ready = false, slug = name.toLowerCase()) => ({ name, level, rarity, ready, slug });
const of = { level: (u) => u.level, name: (u) => u.name, ready: (u) => u.ready };
const units = [unit('Footmen', 10, 1), unit('Abomination', 12, 0, true), unit('Banshee', 10, 2), unit('Cenarius', 8, 2, true)];
const order = (sort) => sortUnits(units, sort, of).map((u) => u.name);

test('each sort the list offers, ties going by level, then by name', () => {
  assert.deepEqual(SORTS, ['level', 'name', 'rarity', 'ready']);
  assert.deepEqual(order('level'), ['Abomination', 'Banshee', 'Footmen', 'Cenarius']);
  assert.deepEqual(order('name'), ['Abomination', 'Banshee', 'Cenarius', 'Footmen']);
  assert.deepEqual(order('rarity'), ['Banshee', 'Cenarius', 'Footmen', 'Abomination']);
  assert.deepEqual(order('ready'), ['Abomination', 'Cenarius', 'Banshee', 'Footmen']);
  assert.deepEqual(units.map((u) => u.name)[0], 'Footmen', 'the list it is given stays as it was');
});

test('a sort kept by an older version is by level, not no order at all', () => {
  assert.deepEqual(order('newest'), order('level'));
  assert.deepEqual(order(undefined), order('level'));
});

test('the count: owned units, and with every mini shown the ones not owned, a unit the game data lacks counted once', () => {
  const minis = [{ slug: 'footmen' }, { slug: 'banshee' }, { slug: 'drake' }];
  const owned = [unit('Footmen', 1, 0), unit('Old', 1, 0, false, 'gone-from-the-game-data'), unit('New', 1, 0, false, null)];
  assert.equal(collectionTotal(owned, minis, false), 3);
  assert.equal(collectionTotal(owned, minis, true), 5, '3 owned, and Banshee and Drake not owned');
});

test('minis not owned follow the Sort too, by name where they have nothing else to go by', () => {
  const minis = [{ slug: 'b', name: 'Bee' }, { slug: 'a', name: 'Ant' }];
  for (const sort of SORTS) assert.deepEqual(sortMinis(minis, sort).map((m) => m.slug), ['a', 'b'], sort);
});

test('only real numbers are written as numbers', () => {
  assert.equal(fmt(5000), (5000).toLocaleString());
  assert.equal(fmt(NaN), '-');
  assert.equal(fmt(Infinity), '-');
  assert.equal(fmt('x'), 'x');
});
