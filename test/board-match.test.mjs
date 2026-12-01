// Which army board is a leader's (tools/gamedata/board-match.mjs): a wrong pick would give every player another
// leader's slot types in the army builder, and nothing else would notice.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardKey, matchBoards } from '../tools/gamedata/board-match.mjs';

const board = (name) => ({ board: `Player_${name}_ArmyBoard` });
const leader = (slug, name = slug) => ({ slug, name });
const pairs = (r) => new Map([...r.boards].map(([l, b]) => [l.slug, b.board]));

test('a board\'s name as a leader\'s would be written', () => {
  assert.equal(boardKey('Player_Baron_Rivendare_ArmyBoard'), 'baronrivendare');
  assert.equal(boardKey('Player_Thrall_ArmyBoard'), 'thrall');
});

test('a leader takes the board whose name is the longest part of its own', () => {
  const boards = [board('Baron'), board('BaronRivendare'), board('Thrall')];
  const r = matchBoards([leader('baron-rivendare'), leader('thrall')], boards);
  assert.deepEqual(pairs(r), new Map([['baron-rivendare', 'Player_BaronRivendare_ArmyBoard'],
    ['thrall', 'Player_Thrall_ArmyBoard']]));
  assert.deepEqual([r.none, r.shared], [[], []]);
});

test('a board named shorter than the leader is found by how both start, when only one board starts so', () => {
  const r = matchBoards([leader('sylvanas-windrunner')], [board('Sylvana'), board('Thrall')]);
  assert.equal(pairs(r).get('sylvanas-windrunner'), 'Player_Sylvana_ArmyBoard');
  const two = matchBoards([leader('sylvanas-windrunner')], [board('SylvaA'), board('SylvaB')]);
  assert.deepEqual(two.none.map((l) => l.slug), ['sylvanas-windrunner'], 'two boards start the same: neither is taken');
});

test('two leaders that would take one board take neither, and a leader no board fits is told of', () => {
  const r = matchBoards([leader('baron-one'), leader('baron-two'), leader('jaina')], [board('Baron')]);
  assert.equal(r.boards.size, 0);
  assert.deepEqual(r.shared.map((l) => l.slug).sort(), ['baron-one', 'baron-two']);
  assert.deepEqual(r.none.map((l) => l.slug), ['jaina']);
});
