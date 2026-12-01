// Which army board (Player_<name>_ArmyBoard in the game files) is a leader's: a part of army_boards.mjs that the
// tests load by itself. The board names a leader by part of its name ("Player_Thrall_ArmyBoard"), never by its key.

const norm = (s) => String(s).toLowerCase().replace(/[^a-z]/g, '');

/** A board's name as a leader's would be written: "Player_Baron_Rivendare_ArmyBoard" -> "baronrivendare". */
export const boardKey = (board) => norm(String(board).replace(/^Player_|_ArmyBoard$/g, ''));

/**
 * Pairs each leader ({ slug, name }) with its board ({ board }), by name: the board whose name is the longest part of
 * the leader's ("Baron Rivendare" takes Player_BaronRivendare over a Player_Baron), else the one board that starts
 * as the leader does (its first 5 letters), if only one does. A leader no board fits is in `none`; a board two
 * leaders would take goes to neither, and they are in `shared`, so no leader gets another's slots.
 * Returns { boards: Map(leader -> board), none: [leader], shared: [leader] }.
 */
export function matchBoards(leaders, boards) {
  const keyed = boards.map((b) => ({ b, key: boardKey(b.board) })).filter((x) => x.key);
  const found = new Map();
  const none = [];
  for (const leader of leaders) {
    const key = norm(leader.slug || leader.name);
    const inName = keyed.filter((x) => key.includes(x.key)).sort((a, b) => b.key.length - a.key.length);
    const longest = inName.filter((x) => x.key.length === inName[0]?.key.length);
    const start = keyed.filter((x) => x.key.startsWith(key.slice(0, 5)));
    const pick = longest.length === 1 ? longest[0] : !inName.length && start.length === 1 ? start[0] : null;
    if (pick) found.set(leader, pick.b);
    else none.push(leader);
  }
  const takers = new Map();
  for (const [leader, b] of found) takers.set(b, [...(takers.get(b) || []), leader]);
  const shared = [...takers.values()].filter((l) => l.length > 1).flat();
  for (const leader of shared) found.delete(leader);
  return { boards: found, none, shared };
}
