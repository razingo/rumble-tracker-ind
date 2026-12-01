// What the army builder works out, apart from drawing it: where a mini goes on the board, what an army's totals are
// and what a saved army is called. Nothing here reads the page: the board and what else is needed are handed in.
// Slots are numbered as on the board: 0 is the leader's, 1 to 6 the minis'.

/**
 * Where a mini taken from the pool goes: { clear: slot } when it is on the board already (taking it again takes it
 * off), { full: true } when no slot is empty, else { place: slot }: the first empty slot that matches the mini, then
 * an empty Wildcard slot, then any empty slot. `minis` are the board's six, `fits` the slots the mini matches,
 * `wild` those with the Wildcard slots counted in.
 */
export function slotFromPool(minis, slug, fits, wild) {
  if (minis.includes(slug)) return { clear: minis.indexOf(slug) + 1 };
  const empty = minis.map((s, k) => (s ? null : k + 1)).filter((x) => x != null);
  if (!empty.length) return { full: true };
  const first = (slots) => slots.find((i) => empty.includes(i));
  return { place: first(fits) ?? first(wild) ?? empty[0] };
}

/**
 * The board's six with a mini put in a slot (1 to 6): one that is on the board already changes places with what was
 * there.
 */
export function withMiniIn(minis, slug, slot) {
  const next = [...minis];
  const was = next[slot - 1];
  const at = next.indexOf(slug);
  if (at >= 0) next[at] = was;
  next[slot - 1] = slug;
  return next;
}

/**
 * An army's totals from its slots, each { slug, m: the mini in the game data, u: the account's unit, level }:
 * { avgLevel, avgCost, missing, unknown }. The averages are of the slots that hold a known mini, to one decimal ('–'
 * with none, and for the level when no level is known); `missing` names the minis the account doesn't own; `unknown`
 * counts the minis the army holds that the game data here doesn't list yet (from a later game patch).
 */
export function armyTotals(slots) {
  const filled = slots.filter((s) => s.m);
  const levels = filled.map((s) => s.level).filter((x) => x != null);
  const average = (values) => (values.reduce((x, y) => x + y, 0) / values.length).toFixed(1);
  return {
    avgLevel: levels.length ? average(levels) : '–',
    avgCost: filled.length ? average(filled.map((s) => s.m.cost)) : '–',
    missing: filled.filter((s) => !s.u).map((s) => s.m.name),
    unknown: slots.filter((s) => s.slug && !s.m).length,
  };
}

/**
 * What an army is called when it is saved: the name typed, else the name it has when it is saved over itself
 * (`replacing`), else one made of its leader's name and how many armies there are with it.
 */
export function nameToSave({ typed, replacing, draftName, leaderName, saved }) {
  const made = `${leaderName ? `${leaderName} army` : 'Army'} ${saved + 1}`;
  return (typed || '').trim() || (replacing ? draftName : made);
}

// Moves on the board. A board is { leader, minis } (minis: the six, each a mini's key or null). A move is one of:
//   { setLeader: slug }          the leader's slot (0) takes a leader
//   { takeOffLeader: true }      the leader goes
//   { place: slug, slot }        a mini goes into slot 1-6 (one on the board already swaps with what was there)
//   { fromPool: slug, fits, wild }   a mini picked in the pool goes where slotFromPool says (or comes off)
//   { swap: [a, b] }             two slots change places
//   { takeOff: slot }            a slot is emptied
// A mini needs a leader on the board first: without one the slots can't say what they match or what level it plays at.
export const NO_LEADER = 'Pick a leader first.';
export const ARMY_FULL = 'The army is full. Drag a mini onto a slot to replace it.';

/** Why a move can't be made on a board, or null when it can. Click and drag both ask this. */
export function moveRefused(board, move) {
  if (move.setLeader != null) return null;
  if (move.place != null) {
    return move.slot >= 1 && move.slot <= 6 ? (board.leader ? null : NO_LEADER) : 'That slot can\'t take a mini.';
  }
  if (move.fromPool != null) {
    if (board.minis.includes(move.fromPool)) return null; // (taking one off needs no leader)
    if (!board.leader) return NO_LEADER;
    return slotFromPool(board.minis, move.fromPool, move.fits || [], move.wild || []).full ? ARMY_FULL : null;
  }
  if (move.swap) {
    const [a, b] = move.swap;
    return a >= 1 && a <= 6 && b >= 1 && b <= 6 && a !== b ? null : 'Those slots can\'t swap minis.';
  }
  return null;
}

/** The board after a move, or the board as it was when the move is refused (moveRefused says why). */
export function boardAfter(board, move) {
  if (moveRefused(board, move)) return board;
  if (move.setLeader != null) return { ...board, leader: move.setLeader };
  if (move.takeOffLeader) return { ...board, leader: null };
  if (move.place != null) return { ...board, minis: withMiniIn(board.minis, move.place, move.slot) };
  if (move.fromPool != null) {
    const to = slotFromPool(board.minis, move.fromPool, move.fits || [], move.wild || []);
    return to.clear ? boardAfter(board, { takeOff: to.clear }) : boardAfter(board, { place: move.fromPool, slot: to.place });
  }
  if (move.swap) {
    const [a, b] = move.swap;
    const minis = [...board.minis];
    [minis[a - 1], minis[b - 1]] = [minis[b - 1], minis[a - 1]];
    return { ...board, minis };
  }
  if (move.takeOff != null) return { ...board, minis: board.minis.map((s, k) => (k === move.takeOff - 1 ? null : s)) };
  return board;
}
