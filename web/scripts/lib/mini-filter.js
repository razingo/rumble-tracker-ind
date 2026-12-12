// Filtering minis by type, faction, trait and name: the Collection's filters and the Army tab's pools are the same
// filter, each with the buttons it offers. Nothing here reads the page: the choices and the buttons are handed in.

/** A mini's factions: both of a dual-faction leader's, else its one. */
export const factionsOf = (m) => (m.families?.length > 1 ? m.families : [m.family]);

/**
 * Whether a mini passes the filters. `m` is the mini from minis.json, or null for a unit not identified yet (its type
 * is 'unknown', and it has no faction or trait). The choices:
 *   types      the types chosen (a mini's category, or 'unknown'); none chosen lets every type through
 *   factions   the factions chosen: a mini of any of them passes (a dual-faction leader by either of its two)
 * A choice that has no button where it is used (`offered` for factions, `offeredTypes` for types, `offeredTraits` for
 * traits) filters nothing:
 * a filter the player can't see can't hide minis (the 'unknown' type's button comes and goes with such minis).
 *   traits     the traits chosen, and traitMode: 'any' passes a mini with one of them, else it needs all of them
 *   name       a part of the mini's name, in any case
 * `skip` leaves one group out ('types', 'factions' or 'traits'), for counting what a button would let through.
 */
export function passesFilter(m, { types = [], factions = [], traits = [], traitMode = 'all', name = '' } = {},
  { offered = null, offeredTypes = null, offeredTraits = null, skip = null } = {}) {
  const shownTypes = offeredTypes ? shownChoices(types, offeredTypes) : types;
  if (skip !== 'types' && shownTypes.length && !shownTypes.includes(m ? m.category : 'unknown')) return false;
  const shown = offered ? shownChoices(factions, offered) : factions;
  if (skip !== 'factions' && shown.length && !(m && factionsOf(m).some((f) => shown.includes(f)))) return false;
  const shownTraits = offeredTraits ? shownChoices(traits, offeredTraits) : traits;
  if (skip !== 'traits' && shownTraits.length) {
    if (!m) return false;
    const has = new Set(m.traits.map((t) => t.name));
    if (!(traitMode === 'any' ? shownTraits.some((t) => has.has(t)) : shownTraits.every((t) => has.has(t)))) return false;
  }
  const q = name.trim().toLowerCase();
  return !q || (!!m && m.name.toLowerCase().includes(q));
}

/** The choices made that have a button: those that filter. */
export const shownChoices = (chosen, offered) => chosen.filter((c) => offered.includes(c));
