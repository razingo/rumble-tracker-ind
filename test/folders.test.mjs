// The folders of this PC as the page's folder picker is told of them (server/folders.mjs), in a temporary folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { listFolders, makeFolder, FOLDER_NAME_MAX } from '../server/folders.mjs';
import { platform } from '../server/platform/index.mjs';
import { scratchDir } from './helpers.mjs';

const scratch = () => scratchDir('rt-folders-');
const PLACES = [{ name: 'Documents', path: 'C:\\Users\\Jo\\Documents' }];
const roots = { roots: async () => ['C:\\', 'D:\\'], places: async () => PLACES };

test('a folder is listed with its folders by name, without its files and Windows\' own folders', async () => {
  const s = scratch();
  try {
    for (const name of ['Games', 'games 10', 'games 2', 'apps', '$RECYCLE.BIN', 'System Volume Information']) fs.mkdirSync(s.at(name));
    fs.writeFileSync(s.at('notes.txt'), 'x');
    const listed = await listFolders(s.dir, roots);
    assert.equal(listed.path, s.dir);
    assert.equal(listed.parent, path.dirname(s.dir));
    assert.deepEqual(listed.folders, ['apps', 'Games', 'games 2', 'games 10'].map((name) => ({ name, path: s.at(name) })));
    // a path with dots and a slash at its end is the same folder
    assert.equal((await listFolders(`${s.at('Games', '..')}${path.sep}`, roots)).path, s.dir);
    assert.deepEqual((await listFolders(s.at('apps'), roots)).folders, []);
    assert.deepEqual(listed.places, PLACES, 'the user\'s own folders are named with every folder');
  } finally {
    s.cleanup();
  }
});

test('without a folder the disks are listed, and a disk leads back to them', async () => {
  assert.deepEqual(await listFolders('', roots), { path: '', parent: null,
    folders: [{ name: 'C:\\', path: 'C:\\' }, { name: 'D:\\', path: 'D:\\' }], places: PLACES, notes: { cloud: null, tooLong: null } });
  assert.deepEqual(await listFolders(null, roots), await listFolders('  ', roots));
  const top = path.parse(os.tmpdir()).root;
  assert.equal((await listFolders(top, roots)).parent, '');
  // this system's own: at least the disk the temporary folder is on
  assert.ok((await platform.roots()).some((root) => root.toLowerCase() === top.toLowerCase()), 'the disk in use is listed');
});

test('a folder that can\'t be listed is refused with a sentence', async () => {
  const s = scratch();
  try {
    fs.writeFileSync(s.at('file.txt'), 'x');
    await assert.rejects(listFolders('Games', roots), /whole path/);
    await assert.rejects(listFolders(s.at('nothing'), roots), /There is no folder/);
    await assert.rejects(listFolders(s.at('file.txt'), roots), /There is no folder/);
  } finally {
    s.cleanup();
  }
});

test('a new folder is made in the one that is open, under a name Windows takes', async () => {
  const s = scratch();
  try {
    assert.equal(await makeFolder(s.dir, '  Rumble  '), s.at('Rumble'));
    assert.ok(fs.statSync(s.at('Rumble')).isDirectory());
    await assert.rejects(makeFolder(s.dir, 'rumble'), /already/);
    await assert.rejects(makeFolder(s.dir, ''), /Give the new folder a name/);
    await assert.rejects(makeFolder('', 'x'), /Open the folder/);
    await assert.rejects(makeFolder('Games', 'x'), /Open the folder/);
    await assert.rejects(makeFolder(String.raw`\\server\share`, 'x'), /network folder/);
    for (const bad of ['a\\b', 'a/b', '..', 'what?', 'a:b', 'dot.', 'x'.repeat(FOLDER_NAME_MAX + 1)]) {
      await assert.rejects(makeFolder(s.dir, bad), /name/, bad);
    }
    await assert.rejects(makeFolder(s.at('nothing', 'deeper'), 'x'), /could not be made/);
    assert.deepEqual(fs.readdirSync(s.dir), ['Rumble']);
  } finally {
    s.cleanup();
  }
});

test('a folder is listed with what the tracker\'s own folder would meet there: OneDrive, and a path too deep', async () => {
  const s = scratch();
  try {
    const here = s.at('Games');
    fs.mkdirSync(here);
    const plain = await listFolders(here, roots);
    assert.deepEqual(plain.notes, { cloud: null, tooLong: null });
    const inCloud = await listFolders(here, { ...roots, env: { OneDrive: s.dir } });
    assert.match(inCloud.notes.cloud, /^This folder is in OneDrive/);
    const deep = s.at('x'.repeat(200));
    fs.mkdirSync(deep);
    assert.match((await listFolders(deep, roots)).notes.tooLong, /characters long/);
    assert.deepEqual((await listFolders('', roots)).notes, { cloud: null, tooLong: null }, 'the disks have none');
  } finally {
    s.cleanup();
  }
});
