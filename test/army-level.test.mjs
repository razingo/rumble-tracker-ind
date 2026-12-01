// A mini in a leader's army (web/scripts/lib/army-slots.js: miniTags, slotMatches, levelInSlot) and a unit's talents
// (web/scripts/lib/game-rules.js: talentsOf, talentTickable, armyTalent): what the Army tab and the Collection show.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { miniTags, slotMatches, levelInSlot } from '../web/scripts/lib/army-slots.js';
import { talentsOf, talentTickable, armyTalent, TALENTS_IF_UNKNOWN } from '../web/scripts/lib/game-rules.js';

const rules = { maxXpLevel: 20, maxLevel: 31, talentSlotsByRarity: [0, 1, 2, 3, 3],
  armySlots: { count: 7, leaderSlot: 0, boostSlot: 6, tiers: [{ bonus: 0 }, { bonus: 1 }, { bonus: 2 }, { bonus: 3 }, { bonus: 4 }] } };
const footmen = { slug: 'footmen', category: 'Unit', family: 'Alliance', role: 'Tank,Melee', damageType: 'Squad',
  traits: [{ name: 'Armored' }], talents: [{}, {}, {}] };
const catapult = { slug: 'catapult', category: 'Unit', family: 'Horde', role: 'Ranged', damageType: 'AOE',
  traits: [{ name: 'Siege Damage' }], talents: [{}, {}, {}] };
const blizzard = { slug: 'blizzard', category: 'Spell', family: 'Alliance', role: 'Spell', damageType: 'OneTarget',
  traits: [], talents: [] };
const rend = { slug: 'rend', category: 'Leader', family: 'Blackrock', families: ['Blackrock', 'Horde'], role: 'Melee',
  traits: [{ name: 'Flying' }], talents: [{}, {}, {}] };

test('what a slot type can match of a mini, and whether it fits', () => {
  assert.deepEqual([...miniTags(footmen)].sort(), ['Alliance', 'Armored', 'Melee', 'Squad', 'Tank']);
  assert.ok(miniTags(catapult).has('Siege'), 'the trait a Siege slot was once named after counts as Siege');
  assert.ok(miniTags(catapult).has('AoE') && miniTags(blizzard).has('One-Target') && miniTags(blizzard).has('Spell'));
  assert.ok(miniTags(rend).has('Horde') && miniTags(rend).has('Blackrock'), 'a dual-faction leader by either faction');
  assert.equal(slotMatches('Melee', footmen), true);
  assert.equal(slotMatches('Ranged', footmen), false);
  assert.equal(slotMatches('Wildcard', blizzard), true, 'a Wildcard slot fits any mini');
  assert.equal(slotMatches('', footmen), false, 'an empty slot fits none');
  assert.equal(slotMatches('Melee', null), false, 'nor does a mini the game data does not list');
});

test('the level a unit plays at in a slot: its own level, the slot\'s bonus when it fits, Boost to the top XP level', () => {
  const unit = { id: 'u1', xpLevel: 12, rarity: 2, talents: 2 }; // (its own level: 16)
  const slot = (type, tier = 0, boost = false) => ({ type, tier, boost });
  const at = (i, s, more = {}) => levelInSlot({ ...unit, ...more }, i, { slot: s, leaderId: 'L', mini: footmen, rules });
  assert.deepEqual(at(1, slot('Melee', 3)), { level: 19, match: true, bonus: 3, boosted: false, xpMax: false });
  assert.deepEqual(at(1, slot('Ranged', 3)), { level: 16, match: false, bonus: 0, boosted: false, xpMax: false },
    'no bonus when it does not fit');
  assert.deepEqual(at(6, slot('Melee', 1, true)), { level: 25, match: true, bonus: 1, boosted: true, xpMax: true },
    'the Boost slot plays it at XP level 20');
  assert.equal(at(6, slot('Melee', 1, true), { xpLevel: 20 }).boosted, false, 'already at the top: nothing boosted');
  assert.equal(at(1, slot('Melee', 4), { xpLevel: 20, rarity: 4, talents: 3 }).level, 31, 'never past the game\'s top level');
  // the leader's own slot fits the leader alone
  assert.equal(levelInSlot({ ...unit, id: 'L' }, 0, { slot: slot('Leader', 2), leaderId: 'L', mini: rend, rules }).bonus, 2);
  assert.equal(levelInSlot(unit, 0, { slot: slot('Leader', 2), leaderId: 'L', mini: footmen, rules }).match, false);
  // no unit, or one every player owns (no levels in the save): no level
  assert.deepEqual(levelInSlot(null, 1, { slot: slot('Melee'), leaderId: 'L', mini: footmen, rules }).level, null);
  assert.deepEqual(at(1, slot('Melee'), { synthetic: true }).level, null);
});

test('talents: which count as ticked, and whether the player is to tick some, too few or too many', () => {
  const u = (talents, talentPicks, more = {}) => ({ rarity: 3, talents, talentPicks, ...more });
  assert.deepEqual(talentsOf(u(2, [0]), footmen, rules), { slots: 3, owned: 2, total: 3, all: false, picks: [0], toTick: 'fewer' });
  assert.equal(talentsOf(u(2, [0, 2]), footmen, rules).toTick, null);
  assert.equal(talentsOf(u(1, [0, 2]), footmen, rules).toTick, 'more', 'more ticked than bought, as after restoring an older backup');
  // every talent owned: all count as ticked, whatever was ticked
  assert.deepEqual(talentsOf(u(3, []), footmen, rules), { slots: 3, owned: 3, total: 3, all: true, picks: [0, 1, 2], toTick: null });
  // a mini without talents, one the game data does not list, and one every player owns
  assert.equal(talentsOf(u(0, []), blizzard, rules).all, false);
  assert.equal(talentsOf(u(3, []), null, rules).total, TALENTS_IF_UNKNOWN);
  assert.equal(talentsOf(u(0, [], { synthetic: true }), footmen, rules).slots, 0);
  assert.equal(talentsOf(u(0, undefined), footmen, rules).toTick, null, 'nothing owned, nothing to tick');
});

test('which talent boxes may be ticked, and which talent an army uses', () => {
  const t = (owned, picks, all = false) => ({ owned, picks, all });
  assert.deepEqual([0, 1, 2].map((i) => talentTickable(t(2, [0]), i)), [true, true, true], 'one more may be ticked');
  assert.deepEqual([0, 1, 2].map((i) => talentTickable(t(2, [0, 1]), i)), [true, true, false], 'as many as owned: only untick');
  assert.deepEqual([0, 1, 2].map((i) => talentTickable(t(1, [0, 1]), i)), [true, true, false], 'too many: untick one');
  assert.equal(talentTickable(t(0, []), 0), false, 'none bought');
  assert.equal(talentTickable(t(3, [0, 1, 2], true), 0), false, 'all owned: all ticked, nothing to change');
  // an army's choice (planned on purpose), else the first ticked, else the first
  assert.equal(armyTalent({ talents: { footmen: 2 } }, footmen, [0]), 2);
  assert.equal(armyTalent({ talents: { footmen: 7 } }, footmen, [1]), 1, 'a choice the mini does not have is not taken');
  assert.equal(armyTalent({}, footmen, []), 0);
  assert.equal(armyTalent({}, footmen, null), 0);
  assert.equal(armyTalent({}, blizzard, [0]), null, 'a mini without talents');
});
