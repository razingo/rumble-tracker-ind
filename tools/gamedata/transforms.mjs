// The steps of building the tracker's tables from the game's files that a mistake would quietly spoil: the order
// talents are kept in (every saved talent pick and army names a talent by its place), a leader ability's name and
// text, and the highest level a mini can play at. The table builders (build_minis.mjs, build_rules.mjs) call these,
// and the tests hand them small made-up game objects (they read no file).

/**
 * A damage type as the tracker names it (minis.json's damageType), by the game's name of its BalanceType. The page
 * turns these into slot types (web/scripts/lib/army-slots.js): a test holds the two lists together.
 */
export const DAMAGE_TYPES = { Squad: 'Squad', AOE: 'AOE', AoE: 'AOE', OneTarget: 'OneTarget', Single: 'OneTarget' };

// Game rich text to plain text: a line break stays one, <sprite ...> and every other tag go (the word a sprite stands
// for follows it), and spaces are tidied.
export const plainText = (s) => (s == null ? null : String(s).replace(/<br\s*\/?>/gi, '\n').replace(/<sprite[^>]*>/gi, '')
  .replace(/<[^>]+>/g, '').replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').trim());

/** The sprite name in a game reference ("<guid>,<sprite>"), or null. */
export const spriteOf = (ref) => (ref ? String(ref).split(',')[1] || null : null);

/** A name or a line of game text on one line, without its tags; null for none (the events' and PvP tables'). */
export const oneLine = (s) => s?.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim() || null;

/**
 * A mini's talents in the order the tracker keeps them. `talents` are the game's, in the game's order; `order` (from
 * army_code_minis.json's talentOrder, for this mini) gives each game talent's place in the tracker's order, or is
 * missing (the game's order is the tracker's). A place that is no whole number keeps the talent where it is. `make`
 * turns a game talent into the tracker's. Throws when two talents would take one place, or a place would be left
 * empty: kept as it is, that would make saved picks name other talents.
 */
export function orderTalents(talents, order, make) {
  const out = [];
  talents.forEach((t, gi) => {
    const at = order && Number.isInteger(order[gi]) ? order[gi] : gi;
    if (out[at] !== undefined) throw new Error(`Two talents would take place ${at} in the tracker's order.`);
    out[at] = make(t, gi);
  });
  if (out.length !== talents.length || out.some((t) => t === undefined)) {
    throw new Error(`The talents' order leaves a place empty (${talents.length} talents).`);
  }
  return out;
}

/**
 * A leader ability's name and text, from the game's rich text (`raw`): the bold part is the name and the rest the
 * text; without bold, a first line of its own is the name; else it is all text, under a name of "Leader ability".
 */
export function leaderAbility(raw) {
  const full = plainText(raw) || '';
  const bold = /<b>(.*?)<\/b>/i.exec(raw || '');
  if (bold) {
    const name = bold[1].replace(/<[^>]+>/g, '').trim();
    return { name, description: full.replace(name, '').trim() };
  }
  if (/\n/.test(full)) return { name: full.split('\n')[0].trim(), description: full.slice(full.indexOf('\n')).trim() };
  return { name: 'Leader ability', description: full };
}

// Rewards: PvP's (build_pvp.mjs) and the event reward trees' (build_events.mjs) are the same kind of game object, and
// the page shows them side by side, so both builders name them by these rules.

/** The name of the one Star Point Tome the game hands out (its picture is the Modest tome's). */
export const STAR_POINT_TOME = 'Modest Star Point Tome';
// the game's function that makes a Star Point Tome on its server
const STAR_POINT_TOME_FN = '615b1b1247b78f04bb580b056fd54a21';

/** Whether game reward `g` is a Star Point Tome: one the game's server makes, or one named so. */
export const isStarPointTome = (g) => /StarPointTome/.test(g?.name || '') || (g?.type === 'RewardSet'
  && (g.m_rewardConfigs || []).length > 0 && g.m_rewardConfigs.every((c) => c.m_rewardGenerationFunction === STAR_POINT_TOME_FN));

/**
 * A reward's name as the tracker shows it: a currency reward's is its currency's (the game's own text is sometimes a
 * generic one: a Rare Core read "Arc Energy"); else the game's text (`text`, else `fallback`) without a trailing "!"
 * or "+N" (the amount is shown apart).
 */
export const rewardName = ({ text, fallback, currencyName }) => currencyName
  || String(text || fallback || '').replace(/!?\s*\+\d+$/, '').replace(/!+$/, '').trim();

/** A reward's kind from the game's grant type: 'choice' for a pick of items, else the type in lower case. */
export const rewardKind = (grantType) => (grantType === 'ItemChoice' ? 'choice' : grantType ? grantType.toLowerCase() : undefined);

/**
 * The highest level a mini can play at: the top XP level, the levels the top rarity gives, the most talent slots and
 * the best army slot's bonus, together. `rules` has maxXpLevel, talentSlotsByRarity and armySlots.tiers;
 * `topRarityLevels` is what the top rarity gives (its m_numBonusLevels).
 */
export const topLevel = (rules, topRarityLevels) => rules.maxXpLevel + (topRarityLevels || 0)
  + Math.max(...rules.talentSlotsByRarity) + rules.armySlots.tiers.at(-1).bonus;
