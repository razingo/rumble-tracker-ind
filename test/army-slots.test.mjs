// A leader's army slots (web/scripts/lib/army-slots.js): what each slot may hold, as the side panel draws it and as
// the tracker keeps it; and the rulebook's Boost slot (server/rules.mjs, cleanSlots).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tidySlots, slotChoices, fixedSlot, slotLocked, bottomSlotOptions } from '../web/scripts/lib/army-slots.js';
import { cleanSlots, correctFiles } from '../server/rules.mjs';

const layout = { count: 7, leaderSlot: 0, boostSlot: 6, tiers: [{}, {}, {}, {}, {}] };
// a leader whose top row the game data fixes, and one it doesn't
const fixed = { slug: 'jaina', fixedArmySlots: ['Ranged', 'Spell', 'Melee'], armySlotUpgrades: ['Melee', 'Ranged', 'Siege', 'Flying'] };
const free = { slug: 'old-leader', armySlotUpgrades: ['Melee', 'Ranged', 'Siege'] };
const types = (slots) => slots.map((s) => s.type);

test('the leader\'s own slot is the leader, and a fixed top row is what the game data says', () => {
  assert.deepEqual(types(tidySlots([], fixed, layout)), ['Leader', 'Ranged', 'Spell', 'Melee', '', '', '']);
  // whatever was kept: slots 1 and 2 are locked, slot 3 is its fixed type or Wildcard
  const kept = [{ type: 'Spell' }, { type: 'Melee' }, { type: 'Flying' }, { type: 'Wildcard' }];
  assert.deepEqual(types(tidySlots(kept, fixed, layout)).slice(0, 4), ['Leader', 'Ranged', 'Spell', 'Wildcard']);
  assert.equal(tidySlots([{}, {}, {}, { type: 'Flying' }], fixed, layout)[3].type, 'Melee', 'another type in slot 3 is its fixed one');
  assert.deepEqual([fixedSlot(fixed, 3), fixedSlot(fixed, 4), fixedSlot(free, 1)], ['Melee', null, null]);
  assert.deepEqual([slotLocked(fixed, 1), slotLocked(fixed, 3), slotLocked(free, 1)], [true, false, false]);
  // without fixed slots the top row keeps what was kept
  assert.deepEqual(types(tidySlots([{}, { type: 'Siege' }, { type: 'Spell' }, { type: 'Wildcard' }], free, layout)).slice(0, 4),
    ['Leader', 'Siege', 'Spell', 'Wildcard']);
});

test('the bottom row takes the board\'s types, each once, never Wildcard', () => {
  const kept = [{}, {}, {}, {}, { type: 'Siege' }, { type: 'Siege' }, { type: 'Wildcard' }];
  assert.deepEqual(types(tidySlots(kept, fixed, layout)).slice(4), ['Siege', '', ''], 'a repeat and a Wildcard read as none');
  assert.deepEqual(types(tidySlots([{}, {}, {}, {}, { type: 'Spell' }], fixed, layout))[4], '', 'a type the board does not offer');
  // an earlier name of a type is read as the type
  assert.equal(tidySlots([{}, {}, {}, {}, { type: 'Siege Damage' }], fixed, layout)[4].type, 'Siege');
  // a leader the game data does not know yet: the board's types are not known, so any type stays (but no repeats)
  assert.deepEqual(types(tidySlots([{}, {}, {}, {}, { type: 'Spell' }, { type: 'Spell' }], null, layout)).slice(4), ['Spell', '', '']);
  assert.deepEqual(bottomSlotOptions(null), []);
});

test('tiers are the layout\'s, Boost is on the Boost slot only, and anything else is no slot', () => {
  const kept = [{ tier: 2, boost: true }, { tier: 9 }, { tier: -1 }, { tier: 1.5 }, { tier: '3' }, {}, { tier: 4, boost: true }];
  const slots = tidySlots(kept, fixed, layout);
  assert.deepEqual(slots.map((s) => s.tier), [2, 4, 0, 0, 0, 0, 4], 'a tier past the last is the last, as a backup could hold it');
  assert.deepEqual(slots.map((s) => s.boost), [false, false, false, false, false, false, true]);
  assert.equal(tidySlots('none', fixed, layout).length, 7);
  assert.deepEqual(tidySlots([null, 7, 'x'], fixed, layout).map((s) => s.tier), [0, 0, 0, 0, 0, 0, 0]);
  assert.equal(tidySlots([{}, { type: 'x'.repeat(60) }], free, layout)[1].type.length, 40);
});

test('the side panel offers what the rule allows, and nothing it would put right', () => {
  const slots = tidySlots([{}, {}, {}, {}, { type: 'Siege' }, { type: 'Melee' }], fixed, layout);
  assert.deepEqual(slotChoices(slots, 0, fixed, layout), { kind: 'leader' });
  assert.deepEqual(slotChoices(slots, 1, fixed, layout), { kind: 'locked' });
  assert.deepEqual(slotChoices(slots, 3, fixed, layout), { kind: 'choose', options: ['Melee', 'Wildcard'], blank: false });
  assert.deepEqual(slotChoices(slots, 4, fixed, layout), { kind: 'choose', options: ['Ranged', 'Siege', 'Flying'], blank: true },
    'its own type, and not one another bottom slot has');
  assert.deepEqual(slotChoices(slots, 6, fixed, layout).options, ['Ranged', 'Flying']);
  // without fixed slots: slot 3 is Wildcard or a board type, slots 1 and 2 a board type
  const open = tidySlots([], free, layout);
  assert.deepEqual(slotChoices(open, 3, free, layout), { kind: 'choose', options: ['Wildcard', 'Melee', 'Ranged', 'Siege'], blank: true });
  assert.deepEqual(slotChoices(open, 1, free, layout).options, ['Melee', 'Ranged', 'Siege']);
  // every choice offered is one the rule keeps
  for (let i = 1; i < 7; i++) {
    const c = slotChoices(slots, i, fixed, layout);
    if (c.kind !== 'choose') continue;
    for (const type of c.options) {
      const next = slots.map((s) => ({ ...s }));
      next[i].type = type;
      assert.equal(tidySlots(next, fixed, layout)[i].type, type, `slot ${i}: ${type}`);
    }
  }
});

test('the rulebook keeps Boost on the Boost slot only, once it is told where that is', () => {
  const slots = [{ type: 'Leader', tier: 0, boost: true }, { type: 'Melee', tier: 1 }, {}, {}, {}, {}, { type: 'Siege', tier: 2,
    boost: true }];
  assert.deepEqual(cleanSlots(slots, layout).map((s) => !!s.boost), [false, false, false, false, false, false, true]);
  assert.equal(cleanSlots(slots)[0].boost, true, 'without the layout it can\'t tell');
  // as a restore or a load puts the files right
  const files = { army: { acc: { unit: slots } } };
  const corrected = correctFiles(files, { armySlots: layout });
  assert.deepEqual(corrected, [['army', 'acc', 1]]);
  assert.equal(files.army.acc.unit[0].boost, undefined);
});
