// How the page writes a reward (a PvP reward, or one in an event's reward tree): its name, then how many. The same
// rules everywhere a reward is shown, so it reads the same on every tab. The names come from the game data, where both
// builders name rewards alike (tools/gamedata/transforms.mjs).
import { fmt } from './format.js';

/** How many, as written after a reward or under its picture: "×500", or nothing for one. */
export const amountMark = (n) => (n > 1 ? `×${fmt(n)}` : '');

/**
 * A reward in a line of text: its name, then how many ("Coins ×500"). `amount` is how many it gives (for coins, with
 * the account's coin bonus); a mini gives one unless it says more.
 */
export const rewardLine = (r, amount = r.amount ?? (r.mini ? 1 : null)) => [r.label, amountMark(amount)].filter(Boolean).join(' ');

/**
 * What a reward tree writes under a reward's picture: how many ("×500"), "Pick 1 of N" for a choice, nothing for one
 * tome or mini, and for anything else (an avatar, a skin) its name.
 */
export function underPicture(r, amount = r.amount) {
  if (r.mini || r.kind === 'mini' || r.kind === 'tome') return amountMark(amount ?? 1);
  if (amount) return amountMark(amount);
  if (r.choices) return `Pick 1 of ${r.choices}`;
  return r.label;
}
