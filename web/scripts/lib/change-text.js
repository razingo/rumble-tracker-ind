// A change seen in the save, in words, for the Collection's Recent changes. A change keeps the name its currency had
// when it happened: tickets earned in one event still say that event once the next one uses the slot (the tracker
// notes the name with each change; server/scan/scanner.mjs).
import { fmt } from './format.js';
import { UNKNOWN } from './unknown.js';

/**
 * Change `e` (server/game/model.mjs, diffSnapshots) in words. `who` is the unit's name (null when the account no
 * longer has it), `rarityName(n)` names a rarity.
 */
export function changeText(e, { who: unit, rarityName }) {
  const who = unit || 'A mini'; // (one the account no longer has)
  const level = e.to?.level !== e.from?.level ? ` → XP level ${e.to?.level}` : '';
  const currency = e.name || UNKNOWN.currency;
  switch (e.type) {
    case 'unit_new': return `${who} joined your collection`;
    case 'unit_gone': return `${who} is no longer in your collection`;
    case 'unit_xp': return e.gained < 0 ? `${who} lost ${fmt(-e.gained)} XP${level}` : `${who} +${fmt(e.gained)} XP${level}`;
    case 'unit_rarity': return e.to < e.from ? `${who} rarity went down to ${rarityName(e.to)}`
      : `${who} upgraded to ${rarityName(e.to)}`;
    case 'unit_talent': return e.to < e.from ? `${who} talents went down to ${e.to}` : `${who} bought a talent (${e.to} in all)`;
    case 'unit_stars': return `${who} stars ${e.from} → ${e.to}`;
    case 'currency':
      if (e.gone) return `${currency} gone (was ${fmt(e.from)})`;
      if (e.back) return `${currency} back in your save (now ${fmt(e.to)})`;
      return `${currency} ${e.delta > 0 ? '+' : ''}${fmt(e.delta)} (now ${fmt(e.to)})`;
    default: return UNKNOWN.change;
  }
}
