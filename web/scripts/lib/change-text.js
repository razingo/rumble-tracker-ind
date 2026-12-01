// A change seen in the save, in words, for the Collection's Recent changes. A change keeps the name its currency had
// when it happened: tickets earned in one event still say that event once the next one uses the slot (the tracker
// notes the name with each change; server/scan/scanner.mjs).
import { fmt } from './format.js';

/**
 * Change `e` (server/game/model.mjs, diffSnapshots) in words. `who` is the unit's name (null when the account no
 * longer has it), `rarityName(n)` names a rarity.
 */
export function changeText(e, { who: unit, rarityName }) {
  const who = unit || 'A mini'; // (one the account no longer has)
  switch (e.type) {
    case 'unit_new': return `${who} joined your collection`;
    case 'unit_xp': return `${who} +${fmt(e.gained)} XP${e.to.level !== e.from.level ? ` → XP level ${e.to.level}` : ''}`;
    case 'unit_rarity': return `${who} upgraded to ${rarityName(e.to)}`;
    case 'unit_talent': return `${who} unlocked a talent (${e.to} total)`;
    case 'unit_stars': return `${who} stars ${e.from} → ${e.to}`;
    case 'currency': return `${e.name || `Currency ${e.id.slice(0, 8)}`} ${e.delta > 0 ? '+' : ''}${fmt(e.delta)} (now ${fmt(e.to)})`;
    default: return e.type;
  }
}
