// The IDs the save uses for the game's objects (tools/gamedata/unityfs.mjs): the GUID's characters in another order.
// A mistake would leave every mini and event of a game-data read without a name, so both ways are checked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { saveIdOf, guidOfSaveId } from '../tools/gamedata/unityfs.mjs';

const guid = '0123456789abcdef0123456789ABCDEF';

test('a save ID is a GUID\'s own characters in another order, and goes back to the same GUID', () => {
  const id = saveIdOf(guid);
  assert.notEqual(id, guid);
  assert.deepEqual([...id].sort(), [...guid].sort(), 'no character lost or doubled');
  assert.equal(guidOfSaveId(id), guid);
  assert.equal(saveIdOf(guidOfSaveId(id)), id, 'and back again');
});

test('every place of a GUID goes to a place of its own', () => {
  // (each character told apart by where it was: none may land on another's place)
  const marks = Array.from({ length: 32 }, (_, i) => String.fromCharCode(65 + i)).join('');
  assert.equal(new Set(saveIdOf(marks)).size, 32);
});
