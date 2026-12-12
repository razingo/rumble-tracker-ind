// Filtering minis (web/scripts/lib/mini-filter.js), as the Collection and the Army tab's pools both do.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { passesFilter, shownChoices, factionsOf } from '../web/scripts/lib/mini-filter.js';

const trait = (...names) => names.map((name) => ({ name }));
const footmen = { name: 'Footmen', category: 'Unit', family: 'Alliance', traits: trait('Melee', 'Squad') };
const fireball = { name: 'Fireball', category: 'Spell', family: 'Alliance', traits: trait('AoE') };
const rend = { name: 'Rend Blackhand', category: 'Leader', family: 'Blackrock', families: ['Blackrock', 'Horde'],
  traits: trait('Melee', 'Flying') };
const all = [footmen, fireball, rend, null];
const pass = (choices, more) => all.filter((m) => passesFilter(m, choices, more)).map((m) => m?.name ?? '(unknown)');

test('no choices let every mini through, an unidentified one too', () => {
  assert.deepEqual(pass({}), ['Footmen', 'Fireball', 'Rend Blackhand', '(unknown)']);
  assert.deepEqual(pass(), pass({}));
});

test('types: a mini\'s category, or unknown for one not identified yet', () => {
  assert.deepEqual(pass({ types: ['Unit', 'Leader'] }), ['Footmen', 'Rend Blackhand']);
  assert.deepEqual(pass({ types: ['unknown'] }), ['(unknown)']);
});

test('factions: any chosen one, a dual-faction leader by either of its two, and one without a button filters nothing', () => {
  assert.deepEqual(factionsOf(rend), ['Blackrock', 'Horde']);
  assert.deepEqual(factionsOf(footmen), ['Alliance']);
  assert.deepEqual(pass({ factions: ['Horde'] }), ['Rend Blackhand']);
  assert.deepEqual(pass({ factions: ['Alliance', 'Blackrock'] }), ['Footmen', 'Fireball', 'Rend Blackhand'], 'no unknown: it has none');
  // where only some factions have a button, a chosen one without a button is as if not chosen
  assert.deepEqual(pass({ factions: ['Horde'] }, { offered: ['Alliance', 'Blackrock'] }), pass({}));
  assert.deepEqual(pass({ factions: ['Horde', 'Alliance'] }, { offered: ['Alliance'] }), ['Footmen', 'Fireball']);
  assert.deepEqual(shownChoices(['Horde', 'Alliance', 'Undead'], ['Alliance', 'Undead', 'Beast']), ['Alliance', 'Undead']);
});

test('a type chosen whose button went (no mini is unknown any more) filters nothing, so it can\'t hide every mini', () => {
  const offeredTypes = ['Unit', 'Leader', 'Spell'];
  assert.deepEqual(pass({ types: ['unknown'] }, { offeredTypes }), pass({}));
  assert.deepEqual(pass({ types: ['unknown', 'Spell'] }, { offeredTypes }), ['Fireball']);
  assert.deepEqual(pass({ types: ['unknown'] }, { offeredTypes: [...offeredTypes, 'unknown'] }), ['(unknown)'],
    'while its button is there, it filters');
});

test('traits: all chosen ones, or any with traitMode "any"; a mini not identified has none', () => {
  assert.deepEqual(pass({ traits: ['Melee', 'Flying'] }), ['Rend Blackhand']);
  assert.deepEqual(pass({ traits: ['Melee', 'Flying'], traitMode: 'any' }), ['Footmen', 'Rend Blackhand']);
  assert.deepEqual(pass({ traits: ['AoE'], traitMode: 'any' }), ['Fireball']);
});

test('a name matches a part of it in any case, and the groups count together', () => {
  assert.deepEqual(pass({ name: '  REND ' }), ['Rend Blackhand']);
  assert.deepEqual(pass({ name: 'e' }), ['Footmen', 'Fireball', 'Rend Blackhand'], 'an unidentified mini has no name to match');
  assert.deepEqual(pass({ types: ['Unit', 'Spell'], factions: ['Alliance'], traits: ['Melee'] }), ['Footmen']);
});

test('one group can be left out, to count what its buttons would let through', () => {
  const choices = { types: ['Spell'], factions: ['Blackrock'], traits: ['AoE'] };
  assert.deepEqual(pass(choices), []);
  assert.deepEqual(pass(choices, { skip: 'types' }), []);
  assert.deepEqual(pass({ types: ['Spell'], factions: ['Alliance'] }, { skip: 'factions' }), ['Fireball']);
  assert.deepEqual(pass({ types: ['Leader'], traits: ['AoE'] }, { skip: 'traits' }), ['Rend Blackhand']);
});

test('traits: one that no button offers any more (a game update renamed it) filters nothing', () => {
  const offeredTraits = ['Melee', 'Squad', 'AoE', 'Flying'];
  assert.deepEqual(pass({ traits: ['Old name'] }, { offeredTraits }), ['Footmen', 'Fireball', 'Rend Blackhand', '(unknown)']);
  assert.deepEqual(pass({ traits: ['Old name', 'AoE'] }, { offeredTraits }), ['Fireball']);
  assert.deepEqual(pass({ traits: ['Old name'] }), [], 'without a list of buttons the choice counts');
  assert.deepEqual(shownChoices(['Old name', 'AoE'], offeredTraits), ['AoE']);
});
