// What a mini's side panel says of an owned unit (web/scripts/lib/mini-panel.js): its level's parts, and the note
// over its talents.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { levelParts, talentNote } from '../web/scripts/lib/mini-panel.js';

const rules = { armySlots: { count: 7, leaderSlot: 0, boostSlot: 6,
  tiers: [{ name: 'Bronze', bonus: 0 }, { name: 'Silver', bonus: 1 }, { name: 'Gold', bonus: 3 }, { name: 'Diamond', bonus: 4 }] } };
const leader = { slug: 'rend', category: 'Leader', fixedArmySlots: ['Blackrock', 'Horde', 'Melee'] };
const footmen = { slug: 'footmen', category: 'Unit' };
const unit = (more) => ({ level: 12, xpLevel: 9, rarity: 2, talents: 1, ...more });

test('a leader\'s level holds its own Leader slot\'s bonus; other minis\' is the save\'s', () => {
  const gold = unit({ army: [{ type: 'Leader', tier: 2 }] });
  assert.deepEqual(levelParts(gold, leader, rules), { total: 15, xpLevel: 9, rarity: 2, talents: 1, leaderBonus: 3, leaderTier: 'Gold' });
  assert.deepEqual([levelParts(unit({ army: null }), leader, rules).total, levelParts(unit({ army: null }), leader, rules).leaderTier],
    [12, 'Bronze'], 'no slots set yet: a Bronze Leader slot');
  assert.deepEqual([levelParts(gold, footmen, rules).total, levelParts(gold, footmen, rules).leaderTier], [12, null]);
  assert.equal(levelParts(gold, null, rules).total, 12, 'a mini the game data doesn\'t list');
  assert.equal(levelParts({ ...gold, level: 0, synthetic: true }, leader, rules).leaderBonus, 0, 'one every player owns');
});

test('the note over the talents', () => {
  const t = (owned, more = {}) => ({ owned, all: false, toTick: null, ...more });
  assert.equal(talentNote(null, null, 0), 'notOwned');
  assert.equal(talentNote(unit(), t(3, { all: true }), 3), 'all');
  assert.equal(talentNote(unit(), t(0), 1), 'noneYet');
  assert.equal(talentNote(unit(), t(0), 0), 'locked');
  assert.equal(talentNote(unit(), t(2, { toTick: 'fewer' }), 3), 'tick');
  assert.equal(talentNote(unit(), t(1, { toTick: 'more' }), 3), 'untick', 'too many ticked');
  assert.equal(talentNote(unit(), t(0, { toTick: 'more' }), 1), 'untick', 'ticked when the game says none were bought');
  assert.equal(talentNote(unit(), t(2), 3), null);
});
