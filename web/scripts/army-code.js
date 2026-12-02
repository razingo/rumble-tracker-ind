// Game army codes for the Army tab and the Armory: the code table loaded once, what an army's minis use as talents,
// and the words for what a code left out. The codes themselves: lib/army-code.js.
import { cachedTable, BY_SLUG } from './core.js';
import { codeTable as tableOf, encodeArmy, decodeArmy, NoLeader } from './lib/army-code.js';
import { ownedUnit, talentIndex } from './units.js';
import { plural } from './lib/format.js';
import { newMiniName } from './lib/game-rules.js';

const codeTable = cachedTable('/static/army_code_minis.json', 'the army code table', { parse: tableOf });

const nameOf = (slug) => BY_SLUG.get(slug)?.name || newMiniName(slug);
const listed = (names) => (names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

/** The code of army `d`: { code, note }, `note` naming the minis left out, or ''. Throws with words for the player. */
export async function encodeArmyCode(d) {
  const table = await codeTable();
  try {
    const { code, leftOut } = encodeArmy(table, d, (slug) => talentIndex(d, BY_SLUG.get(slug), ownedUnit(slug)));
    const names = [...new Set(leftOut)].map(nameOf);
    return { code, note: names.length ? `Left out ${listed(names)}: ${names.length === 1
      ? 'it isn\'t' : 'they aren\'t'} in the tracker's game data yet.` : '' };
  } catch (e) {
    if (e instanceof NoLeader && e.slug) {
      throw new Error(`${nameOf(e.slug)} can't go in a code: it isn't in the tracker's game data yet.`);
    }
    throw e;
  }
}

/** The army a code holds: { army, note }, `note` saying how many of its minis were left out, or ''. */
export async function decodeArmyCode(code) {
  const { army, unknown } = decodeArmy(await codeTable(), code);
  const one = unknown === 1;
  return { army, note: unknown ? `${plural(unknown, 'mini')} in the code ${one ? 'isn\'t' : 'aren\'t'} in the tracker's game `
    + `data yet and ${one ? 'was' : 'were'} left out.` : '' };
}
