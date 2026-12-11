// The tracker's folder pickers keep to one set of rules (desktop/picker.cjs): the one the server lists folders for
// (server/folders.mjs, for the page) and the launcher's own (desktop/popup.ps1, run here as the launcher runs it but
// not shown) list the same folder the same way, and say the same to a new folder's name. On Windows only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import look from '../desktop/look.cjs';
import picker from '../desktop/picker.cjs';
import popup from '../desktop/launcher/popup.cjs';
import { listFolders, makeFolder } from '../server/folders.mjs';
import { parsePlaces } from '../server/platform/windows/places.mjs';
import { POWERSHELL } from '../server/platform/windows/system.mjs';
import { scratchDir, DESKTOP, windows } from './helpers.mjs';

const system = { roots: async () => ['C:\\'], places: async () => [] };
const onWindows = (seconds) => ({ skip: !windows && 'Windows only', timeout: seconds * 1000 });

/** The launcher's picker, built at `folder` and not shown. Resolves to the lines it prints (RT_CHECK). */
const launcherPicker = (folder, check, more = {}) => new Promise((resolve, reject) => {
  execFile(POWERSHELL, popup.psArgs(popup.PS_RUN_FILE), { windowsHide: true, env: { ...process.env,
    RT_SCRIPT: path.join(DESKTOP, 'popup.ps1'), RT_LOOK: look.lookForScripts(), RT_PICKER: picker.pickerForScripts(),
    RT_KIND: 'ask', RT_TITLE: 'Test', RT_HEAD: 'Where?', RT_TEXT: 'One folder.', RT_FOLDER: folder, RT_CHECK: check, ...more } },
  (e, stdout, stderr) => (e ? reject(new Error(stderr || e.message)) : resolve(stdout.split('\n'))));
});
const scratch = () => scratchDir('rt-pickers-');

test('the rules are plain values a script can be handed, and their words are filled in the same everywhere', () => {
  const given = JSON.parse(picker.pickerForScripts({}));
  assert.deepEqual(given, { notShown: picker.NOT_SHOWN, badName: picker.BAD_NAME, nameMax: picker.NAME_MAX,
    homeMax: picker.HOME_MAX, cloudRoots: [], places: picker.PLACES, words: picker.WORDS });
  const oneDrives = { OneDrive: 'C:\\Users\\Jo\\OneDrive', OneDriveConsumer: 'C:\\Users\\Jo\\OneDrive' };
  assert.deepEqual(JSON.parse(picker.pickerForScripts(oneDrives)).cloudRoots,
    ['C:\\Users\\Jo\\OneDrive', 'C:\\Users\\Jo\\OneDrive'], 'where Windows keeps OneDrive');
  assert.ok(picker.pickerForScripts().length < 4000, 'short enough for the environment of a program');
  // (what a value is put into: the words themselves may change)
  assert.equal(picker.say(picker.WORDS.exists, { name: 'Games' }), picker.WORDS.exists.replace('{name}', 'Games'));
  assert.match(picker.say(picker.WORDS.longName, { max: 100 }), /\b100\b/);
  assert.doesNotMatch(picker.say(picker.WORDS.longName, { max: 100 }), /\{max\}/);
  assert.equal(picker.say('{a} and {b}', { a: '$&' }), '$& and {b}', 'a value is put in as it is; one not given stays');
  // the places, in the pickers' order, are the ones the server reads from Windows' notes
  assert.deepEqual(parsePlaces('', {}, 'C:\\Users\\Jo').map((p) => p.name), picker.PLACES.map((p) => p.name));
});

test('the launcher\'s picker and the page\'s list a folder the same way', onWindows(60), async () => {
  const s = scratch();
  try {
    const names = ['Games', 'games 10', 'games 2', 'apps', 'Zeta', 'älter', 'Beta 1', 'beta 12', 'Beta 3', 'New folder (2)',
      'New folder (10)', '2024', '100', '$RECYCLE.BIN', 'System Volume Information', 'recovery', 'Config.Msi'];
    for (const name of names) fs.mkdirSync(s.at(name));
    fs.writeFileSync(s.at('notes.txt'), 'x');
    const page = (await listFolders(s.dir, system)).folders.map((f) => f.name);
    assert.equal(page.length, names.length - 4, 'Windows\' own folders are left out, whatever their letters\' case');
    assert.ok(page.indexOf('games 2') < page.indexOf('games 10') && page.indexOf('100') < page.indexOf('2024'),
      'a number in a name counts as a number');
    const [built, ...listed] = await launcherPicker(s.dir, 'folders');
    assert.equal(built, `built ${page.length} folders in ${s.dir}`);
    assert.deepEqual(listed, page);
  } finally {
    s.cleanup();
  }
});

test('the launcher\'s picker and the page\'s say the same to a new folder\'s name', onWindows(120), async () => {
  const s = scratch();
  try {
    fs.mkdirSync(s.at('Games'));
    const refused = ['', '   ', 'a\\b', 'a/b', '..', 'what?', 'a:b', 'dot.', 'x'.repeat(picker.NAME_MAX + 1), 'games'];
    // (none of these makes a folder, so they are asked all at once)
    await Promise.all(refused.map(async (name) => {
      const page = await makeFolder(s.dir, name).then(() => 'made', (e) => e.message);
      const [, said, at] = await launcherPicker(s.dir, 'make', { RT_NEW: name });
      assert.equal(said, page, JSON.stringify(name));
      assert.equal(at, s.dir, 'the picker stays where it was');
    }));
    assert.deepEqual(fs.readdirSync(s.dir), ['Games'], 'nothing was made');
    // a name that will do: the folder is made and opened (the name without the spaces around it, as on the page)
    const [, said, at] = await launcherPicker(s.dir, 'make', { RT_NEW: '  Rumble 2  ' });
    assert.deepEqual([said, at], ['', s.at('Rumble 2')]);
    assert.equal(await makeFolder(s.dir, '  Rumble 3  '), s.at('Rumble 3'));
    assert.deepEqual(fs.readdirSync(s.dir).sort(), ['Games', 'Rumble 2', 'Rumble 3']);
  } finally {
    s.cleanup();
  }
});

test('the launcher\'s picker says at once that a folder is too deep for the tracker\'s files, ' +
  'or in OneDrive, like the page does', onWindows(90), async () => {
  const s = scratch();
  try {
    const deep = s.at('d'.repeat(picker.HOME_MAX - s.dir.length - 1));
    fs.mkdirSync(deep);
    const tooLong = (dir) => picker.lengthProblem(dir);
    // (a folder one character longer than the most a folder can be)
    const over = path.join(deep, 'x');
    fs.mkdirSync(over);
    assert.equal(tooLong(deep), null);
    const note = async (dir, env = {}) => (await launcherPicker(dir, 'note', { RT_PICKER: picker.pickerForScripts(env) }))[1];
    assert.equal(await note(s.dir), '', 'a folder with room, and not in OneDrive: nothing is said');
    assert.equal(await note(deep), '');
    assert.equal(await note(over), tooLong(over), 'the page\'s words, with the length filled in');
    assert.match(await note(over), /That folder's path is \d+ characters long, and 129 is the most/);
    assert.equal(await note(s.dir, { OneDrive: s.dir }), picker.WORDS.cloud, 'in OneDrive');
    assert.equal(await note(s.dir, { OneDriveCommercial: path.dirname(s.dir) }), picker.WORDS.cloud, 'below its folder');
    assert.equal(await note(s.dir, { OneDrive: `${s.dir}x` }), '', 'a folder that only starts like it is not in it');
    assert.equal(await note(over, { OneDrive: s.dir }), tooLong(over), 'the one that refuses comes first');
  } finally {
    s.cleanup();
  }
});

test('without the rules the launcher\'s question is not shown, so Windows\' own is', onWindows(60), async () => {
  await assert.rejects(launcherPicker(os.tmpdir(), '1', { RT_PICKER: '' }), /RT_PICKER/);
  await assert.rejects(launcherPicker(os.tmpdir(), '1', { RT_LOOK: '' }), /RT_LOOK/);
});
