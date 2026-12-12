// Game army codes, as the game copies and pastes them: "rumblo:" and base64 protobuf { 1: leader index, 2: leader
// talent, 3: [{ 1: mini index, 2: talent }] x6 }, with the game's short IDs as indices (army_code_minis.json). A mini
// the code table doesn't know (an army from a PC with newer game data, or a patch before the data is read again) is
// left out of a code, and a code's mini this table doesn't know is left out of the army: both say what they left out.
import { NOT_IN_DATA } from './format.js';
import { parseMessage, fieldsOf, findField, numberOf, concat, int, embedded } from './protobuf.js';

/**
 * The code table, from army_code_minis.json: { prefix, toSlug, toId, toApp, toGame }. Codes list talents in the game's
 * order; talentOrder[slug][gameIndex] gives the tracker's index (toApp), and toGame turns it back.
 */
export function codeTable(t) {
  const toSlug = new Map(Object.entries(t.shortIds || {}).map(([id, slug]) => [Number(id), slug]));
  const toId = new Map([...toSlug].map(([id, slug]) => [slug, id]));
  const order = t.talentOrder || {};
  const toApp = (slug, gameIdx) => order[slug]?.[gameIdx] ?? gameIdx;
  const toGame = (slug, appIdx) => {
    const k = order[slug]?.indexOf(appIdx) ?? -1;
    return k >= 0 ? k : appIdx;
  };
  return { prefix: t.prefix || 'rumblo:', toSlug, toId, toApp, toGame };
}

/** A code can't be made: no leader, or one the table doesn't know (`slug`). */
export class NoLeader extends Error {
  constructor(slug) {
    super(slug ? `This leader can't go in a code: it ${NOT_IN_DATA}.` : 'Pick a leader first.');
    this.slug = slug || null;
  }
}

/**
 * The code of `army` ({ leader, minis, talents }): { code, leftOut }, `leftOut` the minis the table doesn't know (their
 * slugs). `talentOf(slug)` is the talent a mini uses, by the tracker's index. Throws NoLeader.
 */
export function encodeArmy(table, army, talentOf) {
  const known = (slug) => table.toId.has(slug);
  if (!army.leader || !known(army.leader)) throw new NoLeader(army.leader);
  const talent = (slug) => int(2, table.toGame(slug, talentOf(slug) ?? 0));
  const minis = (army.minis || []).filter(Boolean);
  const bytes = concat(int(1, table.toId.get(army.leader)), talent(army.leader),
    ...minis.filter(known).map((slug) => embedded(3, int(1, table.toId.get(slug)), talent(slug))));
  return { code: `${table.prefix}${btoa(String.fromCharCode(...bytes))}`, leftOut: minis.filter((slug) => !known(slug)) };
}

/**
 * The army a code holds: { army: { leader, minis (six, null where empty), talents }, unknown }, `unknown` how many of
 * its minis the table doesn't know (their places are left empty). Throws when it is no army code, or its leader is
 * unknown.
 */
export function decodeArmy(table, code) {
  const notCode = () => new Error('Not a Warcraft Rumble army code. Copy the whole code from the game\'s Army screen.');
  const cutOff = () => new Error('This code looks cut off. Copy the whole code from the game\'s Army screen.');
  const prefix = table.prefix.toLowerCase();
  const text = String(code ?? '').trim();
  if (text.toLowerCase().split(prefix).length > 2) throw new Error('That looks like two codes. Paste one code at a time.');
  const body = (text.toLowerCase().startsWith(prefix) ? text.slice(prefix.length) : text).replace(/\s+/g, '');
  if (!body) throw new Error('Paste an army code first.');
  // (the URL-safe alphabet and missing padding are the same code)
  const letters = body.replace(/=+$/, '').replace(/-/g, '+').replace(/_/g, '/');
  const whole = letters.length % 4 === 1 ? letters.slice(0, -1) : letters; // (one letter alone holds no byte)
  let bytes, top;
  try {
    bytes = Uint8Array.from(atob(whole + '='.repeat((4 - (whole.length % 4)) % 4)), (c) => c.charCodeAt(0));
  } catch {
    throw notCode();
  }
  // (an army code starts with its leader, field 1 as a number: anything else is no code)
  if (bytes[0] !== 0x08) throw notCode();
  if (letters.length % 4 === 1) throw cutOff();
  try {
    top = parseMessage(bytes);
  } catch {
    throw cutOff();
  }
  const leaderField = findField(top, 1);
  const leader = leaderField ? table.toSlug.get(numberOf(leaderField)) : null;
  if (!leader) throw new Error(`This code's leader ${NOT_IN_DATA}.`);
  const talents = { [leader]: table.toApp(leader, numberOf(findField(top, 2))) };
  let unknown = 0;
  const minis = top.filter((f) => f.fn === 3 && f.wt === 2).map((f) => {
    const fields = fieldsOf(bytes, f);
    const slug = table.toSlug.get(numberOf(findField(fields, 1)));
    if (!slug) {
      unknown++;
      return null;
    }
    talents[slug] = table.toApp(slug, numberOf(findField(fields, 2)));
    return slug;
  }).slice(0, 6);
  while (minis.length < 6) minis.push(null);
  return { army: { leader, minis, talents }, unknown };
}
