// The steps of building the tracker's tables that a mistake would quietly spoil (tools/gamedata/transforms.mjs),
// with small made-up game objects: talent order, a leader ability's name and text, the highest level.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { plainText, orderTalents, leaderAbility, topLevel } from '../tools/gamedata/transforms.mjs';

test('the game\'s rich text becomes plain text', () => {
  assert.equal(plainText('Deals <b>40</b> damage.<br>Then  <sprite name="Stun">Stuns.'), 'Deals 40 damage.\nThen Stuns.');
  assert.equal(plainText('  a \t b  <BR/>  c  '), 'a b\nc');
  assert.equal(plainText(null), null);
  assert.equal(plainText(undefined), null);
});

test('talents are kept in the tracker\'s order, which saved picks name them by', () => {
  const game = ['first in game', 'second in game', 'third in game'];
  const make = (t, gi) => ({ name: t, from: gi });
  assert.deepEqual(orderTalents(game, null, make).map((t) => t.name), game, 'with no order given, the game\'s');
  // the order says where each game talent goes
  assert.deepEqual(orderTalents(game, [2, 0, 1], make).map((t) => t.name), ['second in game', 'third in game', 'first in game']);
  // a place that is no whole number keeps that talent where it is
  assert.deepEqual(orderTalents(game, [1, 0, 'x'], make).map((t) => t.from), [1, 0, 2]);
  assert.deepEqual(orderTalents([], [0, 1], make), []);
  // an order that would put two in one place, or leave one empty, is refused: picks would name other talents
  assert.throws(() => orderTalents(game, [0, 0, 1], make), /Two talents would take place 0/);
  assert.throws(() => orderTalents(game, [0, 1, 5], make), /leaves a place empty/);
  // (an order from a patch that added a talent: the new one has no place given, and keeps its own)
  assert.deepEqual(orderTalents([...game, 'fourth'], [2, 0, 1], make).map((t) => t.name),
    ['second in game', 'third in game', 'first in game', 'fourth']);
});

test('a leader ability\'s name is its bold part, else its first line, else none', () => {
  assert.deepEqual(leaderAbility('<b>Blizzard</b><br>Freezes enemies in an area.'), { name: 'Blizzard',
    description: 'Freezes enemies in an area.' });
  assert.deepEqual(leaderAbility('<b><color=#fff>Rally</color></b> <br>Nearby allies gain <sprite name="Haste">Haste.'),
    { name: 'Rally', description: 'Nearby allies gain Haste.' }, 'tags inside the bold part are left out of the name');
  assert.deepEqual(leaderAbility('Charge<br>Rushes forward.'), { name: 'Charge', description: 'Rushes forward.' });
  assert.deepEqual(leaderAbility('Just a description.'), { name: 'Leader ability', description: 'Just a description.' });
  assert.deepEqual(leaderAbility(null), { name: 'Leader ability', description: '' });
});

test('the highest level: XP level, the top rarity\'s levels, the most talents and the best army slot', () => {
  const rules = { maxXpLevel: 20, talentSlotsByRarity: [0, 1, 2, 3, 3], armySlots: { tiers: [{ bonus: 0 }, { bonus: 4 }] } };
  assert.equal(topLevel(rules, 4), 31);
  assert.equal(topLevel(rules, undefined), 27, 'a top rarity that gives no levels');
});
