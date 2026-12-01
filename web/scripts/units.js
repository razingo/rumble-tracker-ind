// Mini and army rules for the selected account: rarity upgrades, XP, talents and leader army slots, from rules.json and
// minis.json. Without the DOM, so the tests can run them.
import { RULES, BY_SLUG, state } from './core.js';
import { tidySlots, fixedSlot as fixedOf, slotLocked as lockedOf, bottomSlotOptions as bottomOf, slotMatches,
  levelInSlot as levelIn } from './lib/army-slots.js';
import { upgradeStep, newMiniName, talentsOf, armyTalent, xpToMax as xpLeft, remainingToTop } from './lib/game-rules.js';
import { factionsOf } from './lib/mini-filter.js';
import { legendaryProjection } from './lib/planning.js';
import { levelParts } from './lib/mini-panel.js';

export const rarityName = (r) => RULES.rarities[r]?.name ?? `Rarity ${r}`;
export const rarityColor = (r) => `var(--rarity-${r})`;
/**
 * The account's unit of a mini, or null. Minis every player owns have no levels in the save; they count only with
 * `alwaysOwned`.
 */
export const ownedUnit = (slug, { alwaysOwned = true } = {}) =>
  state.units.find((u) => u.slug === slug && (alwaysOwned || !u.synthetic)) || null;
/**
 * A G.R.I.D. slot's rarity from its store name, such as "EpicRarity_Leader": its index in rules.json (or -1) and a
 * label such as "Epic leader".
 */
export function gridRarityOf(name) {
  const m = /^(\w+?)Rarity_(Troop|Leader)$/.exec(name || '');
  if (!m) return { index: -1, label: '' };
  return { index: RULES.rarities.findIndex((r) => r.name === m[1]), label: `${m[1]}${m[2] === 'Leader' ? ' leader' : ''}` };
}
export const miniOf = (u) => (u && u.slug ? BY_SLUG.get(u.slug) : null);
// A mini the game data doesn't have yet, usually one added by a patch.
export const unitName = (u) => miniOf(u)?.name ?? newMiniName(u.id);
// Currencies are found by their ID, which is the same for every player; names are only shown.
const currencyOf = (role) => state.currencies.find((c) => c.id === RULES.currencyIds[role]);
export const balance = (role) => currencyOf(role)?.balance ?? 0;
export const currencyName = (role) => currencyOf(role)?.name || state.currencyNames?.[RULES.currencyIds[role]] || role;
export const coreName = (role) => currencyName(role).replace(/s$/, '');

/** The selected account's next upgrade of a mini (lib/game-rules.js, which the notifications ask too), or null. */
export const nextUpgrade = (u) => upgradeStep(u, RULES, balance);
// A unit's talents (lib/game-rules.js): the slots its rarity allows, which count as ticked (a mini with every talent
// unlocked has all of them ticked), and whether the player is to tick some.
export const unitTalents = (u) => talentsOf(u, miniOf(u), RULES);
export const talentSlots = (u) => unitTalents(u).slots;
export const allTalentsOwned = (u) => unitTalents(u).all;
export const effectivePicks = (u) => unitTalents(u).picks;
/** The XP a unit still needs to reach the top XP level (lib/game-rules.js). */
export const xpToMax = (u) => xpLeft(u, RULES);
export const isLeader = (u) => !u.synthetic && miniOf(u)?.category === 'Leader';
// A leader's army slots (the rule is lib/army-slots.js, which the tracker keeps them by too)
export const fixedSlot = (u, i) => fixedOf(miniOf(u), i);
export const slotLocked = (u, i) => lockedOf(miniOf(u), i);
export const bottomSlotOptions = (u) => bottomOf(miniOf(u));
/** A unit's army slots as they hold by the rule. */
export const armyOf = (u) => tidySlots(u.army, miniOf(u), RULES.armySlots);
export const hasBoost = (u) => isLeader(u) && armyOf(u)[RULES.armySlots.boostSlot].boost;
/** A unit's level and its parts (lib/mini-panel.js): a leader's own Leader slot's bonus is part of its level. */
export const levelOf = (u) => levelParts(u, miniOf(u), RULES);
export const leaderSlotBonus = (u) => levelOf(u).leaderBonus;
/**
 * A mini's level as the tracker shows it wherever it shows one owned mini: the save's level, and for a leader its
 * Leader slot's bonus. (In an army a mini plays at the level of its slot: levelInSlot.)
 */
export const totalLevel = (u) => levelOf(u).total;

/**
 * The leaders' army slots towards Diamond: { leaders, slots, diamonds, goldReady (Gold, a step from Diamond),
 * notDiamond, cost (Valor for one step to Diamond) }. (An army's own totals: armyTotals in lib/army.js.)
 */
export function diamondSlots(units) {
  const A = RULES.armySlots;
  const diamond = A.tiers.length - 1;
  const t = { leaders: 0, slots: 0, diamonds: 0, goldReady: 0, notDiamond: 0, cost: A.diamondValorCost };
  for (const u of units) {
    if (!isLeader(u)) continue;
    t.leaders++;
    for (const s of armyOf(u)) {
      t.slots++;
      if (s.tier === diamond) t.diamonds++;
      else {
        t.notDiamond++;
        if (s.tier === diamond - 1) t.goldReady++;
      }
    }
  }
  return t;
}

/** What a unit still needs to reach the top rarity (lib/game-rules.js). */
export const remainingToLegendary = (u) => remainingToTop(u, RULES);

/** When every owned mini could be legendary, as Progress and the Collection both show it (lib/planning.js). */
export const legendaryOutlook = () => legendaryProjection({ units: state.units, progress: state.progress,
  currencyIds: RULES.currencyIds, remaining: remainingToLegendary, balance });

// Which minis fit a slot type, and the level a unit plays at in a slot (lib/army-slots.js)
export { slotMatches };
/** A mini's families: both of a dual-faction mini's (from the game data), else its one family. */
export const familiesOf = factionsOf;

/** The level unit u plays at in slot i of leader L's army. */
export const levelInSlot = (u, L, i) => levelIn(u, i, { slot: armyOf(L)[i], leaderId: L.id, mini: miniOf(u), rules: RULES });

/** The talent a mini uses in an army (lib/game-rules.js). */
export const talentIndex = (army, m, u) => armyTalent(army, m, u ? effectivePicks(u) : null);
