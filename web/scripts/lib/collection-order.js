// The Collection's order and count, apart from drawing them (web/scripts/collection.js draws the grid). Nothing here
// reads the page: what a unit's level, name and readiness are is handed in.

/** The orders the Collection offers (its Sort list), the first being the one used for any other. */
export const SORTS = ['level', 'name', 'rarity', 'ready'];

/**
 * The units in the order `sort` names: highest level first, by name, highest rarity first, or ready to upgrade
 * first; ties go by level, then by name. A sort the Collection doesn't offer (one kept by an older version) is by
 * level. `of` gives each unit's { level(u), name(u), ready(u) }.
 */
export function sortUnits(units, sort, of) {
  const byLevel = (a, b) => of.level(b) - of.level(a);
  const byName = (a, b) => of.name(a).localeCompare(of.name(b));
  const order = {
    level: (a, b) => byLevel(a, b) || byName(a, b),
    name: (a, b) => byName(a, b),
    rarity: (a, b) => b.rarity - a.rarity || byLevel(a, b) || byName(a, b),
    ready: (a, b) => Number(of.ready(b)) - Number(of.ready(a)) || byLevel(a, b) || byName(a, b),
  };
  return [...units].sort(order[SORTS.includes(sort) ? sort : 'level']);
}

/**
 * The minis not owned, in the order `sort` names, as the units are: one not owned has no level and is not ready, so
 * those orders, and any other, go by name.
 */
export const sortMinis = (minis, sort) => sortUnits(minis.map((m) => ({ mini: m, rarity: 0 })), sort,
  { level: () => 0, name: (x) => x.mini.name, ready: () => false }).map((x) => x.mini);

/**
 * How many minis the Collection has to show: the units owned, and with `all` the minis of the game data not owned. A
 * unit the game data doesn't list (yet, or any more) counts once, as the unit it is.
 */
export function collectionTotal(units, minis, all) {
  const owned = new Set(units.map((u) => u.slug).filter(Boolean));
  return units.length + (all ? minis.filter((m) => !owned.has(m.slug)).length : 0);
}
