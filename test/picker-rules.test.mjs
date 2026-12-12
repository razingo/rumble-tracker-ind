// What the folder pickers refuse and warn about (desktop/picker.cjs): a path with no drive, a folder too deep for the
// tracker's own files, and a place inside OneDrive.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import picker from '../desktop/picker.cjs';

test('a path with no drive is not a whole path, and a network path still says so', () => {
  for (const dir of ['\\foo', '/foo', 'D:foo', 'D:', 'foo\\bar', '\\Games\\Rumble']) {
    assert.equal(picker.wholeProblem(dir), picker.WORDS.notWhole, dir);
  }
  for (const dir of ['\\\\server\\share', '//server/share']) assert.equal(picker.wholeProblem(dir), picker.WORDS.network, dir);
  for (const dir of ['D:\\Games', 'd:/Games', 'C:\\', 'C:/']) assert.equal(picker.wholeProblem(dir), null, dir);
  assert.match(picker.WORDS.notWhole, /starting with its drive, such as D:\\Games\./);
});

test('a folder is too deep when the tracker\'s own files would not fit below it, and the sentence says by how much', () => {
  const dir = (n) => `D:\\${'a'.repeat(n - 3)}`;
  assert.equal(picker.lengthProblem(dir(picker.HOME_MAX)), null);
  const long = picker.lengthProblem(dir(picker.HOME_MAX + 1));
  assert.match(long, new RegExp(`${picker.HOME_MAX + 1} characters long, and ${picker.HOME_MAX} is the most`));
  assert.match(long, /Windows stops at 260\. Pick a shorter place, such as D:\\Games\.$/);
  assert.equal(picker.lengthProblem('D:\\Games\\'), null, 'a slash at the end is no character');
});

test('the room the tracker\'s own files need is at least what its deepest bundled file takes', (t) => {
  // (the Python the exe carries is the deepest of them; it is there once `npm run fetch-python` has run)
  const python = path.resolve('tools', 'gamedata', 'python');
  if (!fs.existsSync(python)) return t.skip('tools/gamedata/python is not fetched here');
  let deepest = 0;
  const walk = (dir, depth) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === '__pycache__') continue;
      const rel = depth + e.name.length + 1;
      if (e.isDirectory()) walk(path.join(dir, e.name), rel);
      else deepest = Math.max(deepest, rel);
    }
  };
  walk(python, 0);
  // \RumbleTracker\app\python-<12 characters>\ then the file
  const below = '\\RumbleTracker\\app\\python-'.length + 12 + deepest;
  assert.ok(below <= picker.BELOW_HOME,
    `the Python's deepest file takes ${below} characters below the folder; room is ${picker.BELOW_HOME}`);
  assert.equal(picker.HOME_MAX, 259 - picker.BELOW_HOME);
});

test('a place inside OneDrive gets a note, wherever the PC says OneDrive is', () => {
  const env = { OneDrive: 'C:\\Users\\Jo\\OneDrive', OneDriveConsumer: 'C:\\Users\\Jo\\OneDrive',
    OneDriveCommercial: 'D:\\Work\\OneDrive - Firm' };
  const note = (dir) => picker.cloudNote(dir, env);
  assert.equal(note('C:\\Users\\Jo\\OneDrive'), picker.WORDS.cloud);
  assert.equal(note('c:\\users\\jo\\onedrive\\Documents\\Games'), picker.WORDS.cloud);
  assert.equal(note('D:\\Work\\OneDrive - Firm\\Games'), picker.WORDS.cloud);
  assert.equal(note('C:\\Users\\Jo\\OneDriveBackup'), null, 'a folder that only starts with the same letters');
  assert.equal(note('D:\\Games'), null);
  assert.equal(picker.cloudNote('C:\\Users\\Jo\\OneDrive', {}), null, 'no OneDrive named: nothing to say');
  assert.match(picker.WORDS.cloud, /^This folder is in OneDrive\. OneDrive syncs every change the tracker makes/);
});
