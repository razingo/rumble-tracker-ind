// Game army codes (web/scripts/lib/army-code.js): an army to a code and back, and what each leaves out when this
// PC's game data doesn't know a mini yet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { codeTable, encodeArmy, decodeArmy, NoLeader } from '../web/scripts/lib/army-code.js';

// a table that knows a leader and two minis; the leader's talents are kept in another order than the game's
const table = codeTable({ prefix: 'rumblo:', shortIds: { 5: 'lead', 300: 'a', 7: 'b' }, talentOrder: { lead: [2, 0, 1] } });
// a newer PC's table, which also knows 'fresh' (number 9)
const newer = codeTable({ prefix: 'rumblo:', shortIds: { 5: 'lead', 300: 'a', 7: 'b', 9: 'fresh' }, talentOrder: { lead: [2, 0, 1] } });
const talentOf = (talents) => (slug) => talents[slug] ?? 0;
const army = { leader: 'lead', minis: ['a', null, 'b', null, null, null], talents: { lead: 2, a: 0, b: 0 } };

test('an army reads back as the army it was made from, talents in the tracker\'s order', () => {
  const { code, leftOut } = encodeArmy(table, army, talentOf(army.talents));
  assert.match(code, /^rumblo:/);
  assert.deepEqual(leftOut, []);
  assert.deepEqual(decodeArmy(table, code), { army: { leader: 'lead', minis: ['a', 'b', null, null, null, null],
    talents: { lead: 2, a: 0, b: 0 } }, unknown: 0 });
  assert.deepEqual(decodeArmy(table, code.slice('rumblo:'.length)).army.leader, 'lead', 'without its prefix too');
});

test('a mini the table doesn\'t know is left out of a code, and named', () => {
  const withNew = { ...army, minis: ['a', 'fresh', 'b', null, null, null] };
  const { code, leftOut } = encodeArmy(table, withNew, talentOf(army.talents));
  assert.deepEqual(leftOut, ['fresh']);
  assert.deepEqual(decodeArmy(table, code).army.minis, ['a', 'b', null, null, null, null]);
  // no leader, or one the table doesn't know: no code
  assert.throws(() => encodeArmy(table, { ...army, leader: null }, talentOf({})), (e) => e instanceof NoLeader && e.slug === null);
  assert.throws(() => encodeArmy(table, { ...army, leader: 'fresh' }, talentOf({})), (e) => e instanceof NoLeader && e.slug === 'fresh');
});

test('a code from newer game data keeps the minis this PC knows, and says how many it left out', () => {
  const { code } = encodeArmy(newer, { ...army, minis: ['a', 'fresh', 'b', 'fresh', null, null] }, talentOf(army.talents));
  assert.deepEqual(decodeArmy(table, code), { army: { leader: 'lead', minis: ['a', null, 'b', null, null, null],
    talents: { lead: 2, a: 0, b: 0 } }, unknown: 2 });
  // a leader this PC doesn't know: the code can't be read
  const { code: led } = encodeArmy(newer, { ...army, leader: 'fresh' }, talentOf({}));
  assert.throws(() => decodeArmy(table, led), /leader isn't in the tracker's game data yet/);
  assert.throws(() => decodeArmy(table, 'rumblo:!!!'), /Not a Warcraft Rumble army code/);
});

test('a code built by hand, byte by byte, is what the tracker makes and reads (not only its own round trip)', () => {
  // leader 5, its talent 0; a mini numbered 300 (a two byte number: AC 02) and one numbered 7, each with talent 0
  const bytes = '08 05  10 00  1a 05 08 ac 02 10 00  1a 04 08 07 10 00'.replace(/ /g, '');
  const golden = `rumblo:${Buffer.from(bytes, 'hex').toString('base64')}`;
  assert.equal(golden, 'rumblo:CAUQABoFCKwCEAAaBAgHEAA=');
  assert.equal(encodeArmy(table, army, talentOf(army.talents)).code, golden);
  assert.deepEqual(decodeArmy(table, golden), { army: { leader: 'lead', minis: ['a', 'b', null, null, null, null],
    talents: { lead: 2, a: 0, b: 0 } }, unknown: 0 });
});

// The words for a code that can't be read: each cause has its own
const golden = 'rumblo:CAUQABoFCKwCEAAaBAgHEAA=';
const leaderOf = (code) => decodeArmy(table, code).army.leader;

test('an empty box, a word and a cut off code each get their own message', () => {
  assert.throws(() => decodeArmy(table, ''), /Paste an army code first/);
  assert.throws(() => decodeArmy(table, '  \n '), /Paste an army code first/);
  assert.throws(() => decodeArmy(table, 'rumblo:'), /Paste an army code first/);
  // "test" is valid base64, but no army code: it must not blame the leader missing from the game data
  assert.throws(() => decodeArmy(table, 'test'), /Not a Warcraft Rumble army code/);
  assert.throws(() => decodeArmy(table, 'rumblo:!!!'), /Not a Warcraft Rumble army code/);
  // the golden code cut in the middle of a mini: refused, not read as a smaller army
  assert.throws(() => decodeArmy(table, 'rumblo:CAUQABoFCKwCEA'), /cut off/);
  assert.throws(() => decodeArmy(table, 'rumblo:CAUQABoFCK'), /cut off/);
  // a length no whole code can have
  assert.throws(() => decodeArmy(table, 'rumblo:CAUQA'), /cut off/);
});

test('a code with spaces, newlines, no padding or URL-safe letters is the same code', () => {
  assert.equal(leaderOf(golden.replace('=', '')), 'lead', 'no padding');
  assert.equal(leaderOf(`  ${golden}\r\n`), 'lead', 'around it');
  assert.equal(leaderOf('rumblo:CAUQABoF\nCKwCEAAa\nBAgHEAA='), 'lead', 'broken over lines');
});

test('a URL-safe code that needs the dash and underscore is read', () => {
  // a mini numbered 16383 writes bytes ff 7f, which take the 62nd and 63rd base64 letters
  const big = codeTable({ prefix: 'rumblo:', shortIds: { 5: 'lead', 16383: 'x' } });
  const { code } = encodeArmy(big, { leader: 'lead', minis: ['x'], talents: {} }, () => 0);
  const urlSafe = code.replace(/\+/g, '-').replace(/\//g, '_');
  assert.match(code, /[+/]/, 'the table makes a code that has them');
  assert.match(urlSafe, /[-_]/);
  assert.deepEqual(decodeArmy(big, urlSafe).army.minis, ['x', null, null, null, null, null]);
});

test('two codes pasted together are refused, and never read as one', () => {
  assert.throws(() => decodeArmy(table, `${golden} ${golden}`), /two codes/);
  assert.throws(() => decodeArmy(table, `${golden}\n${golden}`), /two codes/);
});

test('more than six minis keep the first six', () => {
  const eight = { leader: 'lead', minis: Array(8).fill('a'), talents: {} };
  const { code } = encodeArmy(table, eight, () => 0);
  assert.equal(decodeArmy(table, code).army.minis.length, 6);
});
