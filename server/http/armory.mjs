// The armory file: one account's saved armies, to keep or share, and the import of one into any account.
import { cleanArmy, minisLeftOut } from '../rules.mjs';
import { LIMITS } from '../../web/scripts/lib/limits.js';
import { newId } from '../../web/scripts/lib/ids.js';
// An exported armory: one account's saved armies, to keep or share, and to import into any account.
const ARMORY_FORMAT = 'rumble-tracker-armory';

/** The file Export armory downloads: the armies without their IDs, which only matter inside one tracker. */
export function armoryFile(armies, now = new Date()) {
  return { format: ARMORY_FORMAT, version: 1, exported: now.toISOString(), armies: armies.map(({ id, ...a }) => a) };
}

/** Whether `file` is from a newer tracker (a later format version this tracker can't read). */
export const armoryTooNew = (file) => file?.format === ARMORY_FORMAT && Number(file.version) > 1;

/**
 * The saved armies with the armies of an exported armory added: cleaned, with new IDs, skipping ones already there
 * (same name, leader, minis, description and tags), ones with no leader and ones beyond the limit. Returns
 * { armies, added, duplicates, full, noLeader, leftOut }, or null when `file` isn't an exported armory.
 */
export function addArmory(saved, file) {
  if (file?.format !== ARMORY_FORMAT || !Array.isArray(file.armies)) return null;
  // (an army that only differs in its talents is the same army: the one saved keeps its own)
  const key = (a) => JSON.stringify([a.name, a.leader, a.minis, a.description, a.tags]);
  const have = new Set(saved.map(key));
  const armies = [...saved];
  let added = 0, duplicates = 0, full = 0, noLeader = 0, leftOut = 0;
  for (const raw of file.armies) {
    const army = cleanArmy({ ...raw, id: newId() });
    // (a file with renamed fields cleans to a blank army: it is skipped, not added as "Army")
    if (!army.leader) noLeader++;
    else if (have.has(key(army))) duplicates++;
    else if (armies.length >= LIMITS.savedArmies) full++;
    else {
      armies.push(army);
      have.add(key(army));
      added++;
      leftOut += minisLeftOut(raw); // (of the armies added: one left out keeps nothing to tell of)
    }
  }
  return { armies, added, duplicates, full, noLeader, leftOut };
}
