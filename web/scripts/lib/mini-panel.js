// What a mini's side panel says of an owned unit, apart from drawing it (web/scripts/drawer.js draws it): the parts of
// its level, and the note over its talents. The level as shown is the one every tab shows (totalLevel in units.js).
import { tidySlots } from './army-slots.js';
import { isLeaderMini } from './game-rules.js';

/**
 * A unit's level and what makes it up: { total, xpLevel, rarity, talents, leaderBonus, leaderTier }. A leader plays in
 * its own Leader slot, so that slot's bonus is part of its level: `leaderTier` is that slot's tier name (null for a
 * mini that is no leader, or one every player owns). `m` is the mini (null when the game data doesn't list it),
 * `rules` rules.json.
 */
export function levelParts(u, m, rules) {
  const leader = !u.synthetic && isLeaderMini(m);
  const A = rules.armySlots;
  const tier = leader ? A.tiers[tidySlots(u.army, m, A)[A.leaderSlot].tier] : null;
  const leaderBonus = tier?.bonus || 0;
  return { total: u.level + leaderBonus, xpLevel: u.xpLevel, rarity: u.rarity, talents: u.talents, leaderBonus,
    leaderTier: tier?.name ?? null };
}

/**
 * The note over a mini's talents: 'notOwned' (no unit, or one not identified), 'all' (every talent owned: all count
 * as ticked), 'untick' (more ticked than bought, as after restoring an older backup), 'noneYet' (none bought, a slot
 * open) or 'locked' (none bought, no slot yet), 'tick' (fewer ticked than bought), or null. `mine` is the unit's
 * talents (talentsOf in game-rules.js), `slots` its talent slots.
 */
export function talentNote(u, mine, slots) {
  if (!u || !mine) return 'notOwned';
  if (mine.all) return 'all';
  if (mine.toTick === 'more') return 'untick';
  if (mine.owned === 0) return slots ? 'noneYet' : 'locked';
  return mine.toTick ? 'tick' : null;
}
