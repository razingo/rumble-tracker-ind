// A leader's army slots: what each of its seven slots may hold, in one place. The side panel reads a leader's slots
// and draws its choices from this (web/scripts/units.js, drawer.js), and the tracker tidies the slots it is sent by
// the same rule before it keeps them (server/http/handlers.mjs). Nothing here reads the page: the leader's mini (from
// minis.json) and the slot layout (rules.json's armySlots) are handed in.
//
// Slot 0 is the leader's own. Slots 1-3 are the top row: when the leader's fixed slots are known (the mini's
// fixedArmySlots), slots 1 and 2 are locked to them and slot 3 takes its fixed type or Wildcard. Slots 4-6, the bottom
// row, take the types the leader's board offers (armySlotUpgrades), each once, never Wildcard. Only the layout's Boost
// slot can be a Boost slot.

const SLOT_TYPE = 40; // characters in a slot's type
// Earlier names of a slot type
const SLOT_ALIASES = { 'Siege Damage': 'Siege', 'Siege Specialist': 'Siege' };

/** A slot's fixed type for a leader (slots 1-3), or null when the game data names none. */
export function fixedSlot(mini, i) {
  const f = mini?.fixedArmySlots;
  return f && i >= 1 && i <= 3 ? f[i - 1] || null : null;
}
/** Whether a slot is locked to its fixed type (slots 1 and 2, when they have one). */
export const slotLocked = (mini, i) => i >= 1 && i <= 2 && !!fixedSlot(mini, i);
/** The types the bottom row (slots 4-6) may take: the leader's board's. Never Wildcard. */
export const bottomSlotOptions = (mini) => mini?.armySlotUpgrades || [];

/**
 * A leader's slots as they hold by the rule: [{ type, tier, boost }] for each slot of the layout. `saved` are the
 * slots as they were kept (any of them may be missing or wrong). A type the rule does not allow reads as none (''),
 * a tier is one of the layout's, and Boost counts on the Boost slot only.
 */
export function tidySlots(saved, mini, layout) {
  const list = Array.isArray(saved) ? saved : [];
  const maxTier = Math.max(0, (layout.tiers?.length || 1) - 1);
  const used = new Set();
  return Array.from({ length: layout.count }, (_, i) => {
    const was = list[i] && typeof list[i] === 'object' ? list[i] : {};
    const given = typeof was.type === 'string' ? was.type.slice(0, SLOT_TYPE) : '';
    let type = i === layout.leaderSlot ? 'Leader' : SLOT_ALIASES[given] || given || fixedSlot(mini, i) || '';
    if (slotLocked(mini, i)) type = fixedSlot(mini, i);
    else if (i === 3 && fixedSlot(mini, 3) && type !== 'Wildcard') type = fixedSlot(mini, 3);
    else if (i >= 4) {
      const opts = bottomSlotOptions(mini);
      if (type === 'Wildcard' || (opts.length && !opts.includes(type)) || used.has(type)) type = '';
      if (type) used.add(type);
    }
    const tier = Number.isInteger(was.tier) ? Math.max(0, Math.min(maxTier, was.tier)) : 0;
    return { type, tier, boost: i === layout.boostSlot && was.boost === true };
  });
}

/**
 * What the side panel offers for a slot of tidied `slots`: { kind: 'leader' } for the leader's own, { kind: 'locked' }
 * for a slot locked to its fixed type, else { kind: 'choose', options, blank }: the types it may take, and whether
 * "no type" is one of them (not for slot 3 with a fixed type, which is that type or Wildcard).
 */
export function slotChoices(slots, i, mini, layout) {
  if (i === layout.leaderSlot) return { kind: 'leader' };
  if (slotLocked(mini, i)) return { kind: 'locked' };
  const fixed3 = i === 3 ? fixedSlot(mini, 3) : null;
  if (fixed3) return { kind: 'choose', options: [fixed3, 'Wildcard'], blank: false };
  const bottom = bottomSlotOptions(mini);
  if (i === 3) return { kind: 'choose', options: ['Wildcard', ...bottom], blank: true };
  // the bottom row's types are each taken once: what another bottom slot has is not offered, but a slot keeps its own
  const taken = new Set(slots.filter((s, k) => k >= 4 && k !== i && s.type).map((s) => s.type));
  return { kind: 'choose', options: bottom.filter((o) => !taken.has(o) || o === slots[i]?.type), blank: true };
}
