// The page's folder picker (web/scripts/folder-picker.js): one pick at a time, though Browse… is clicked again while
// the disks are still being listed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakePage, until, mockFetch } from './helpers.mjs';

test('a second pick asked for while one is under way opens no second picker, and takes nothing', async (t) => {
  const window = await fakePage('<!doctype html><body><dialog id="folderDialog"></dialog><div id="messageDialog"></div></body>');
  let asked = 0, release;
  // (a slow disk listing: the answer comes once the test lets it)
  const listed = new Promise((r) => { release = r; });
  mockFetch(async () => {
    asked++;
    await listed;
    return { path: '', parent: null, folders: [{ name: 'C:', path: 'C:\\' }], places: [], words: {} };
  }, t);
  const { pickFolder } = await import('../web/scripts/folder-picker.js');
  const first = pickFolder();
  const second = pickFolder(); // (Browse… clicked again)
  release();
  const dlg = window.document.querySelector('#folderDialog');
  assert.equal(await until(() => dlg.open), true);
  assert.equal(asked, 1, 'the disks were listed once, for one picker');
  dlg.close('');
  assert.deepEqual(await Promise.all([first, second]), [null, null]);
});

test('two folders opened quickly show the second, though the first one\'s answer comes last', async (t) => {
  const window = await fakePage('<!doctype html><body><dialog id="folderDialog"></dialog><div id="messageDialog"></div></body>');
  const held = {}; // the answer to each folder, let go of by the test
  const listing = (p) => ({ path: p, parent: '', folders: [{ name: 'A', path: 'C:/A' }, { name: 'B', path: 'C:/B' }], places: [],
    words: {} });
  mockFetch(async (url) => {
    const dir = new URL(url, 'http://x').searchParams.get('dir');
    if (dir === 'C:/A' || dir === 'C:/B') await new Promise((r) => { held[dir] = r; });
    return listing(dir);
  }, t);
  const { pickFolder } = await import(`../web/scripts/folder-picker.js?again`);
  const picked = pickFolder({ start: 'C:/' });
  const dlg = window.document.querySelector('#folderDialog');
  await until(() => dlg.open);
  const open = (name) => [...dlg.querySelectorAll('.picker-folder')].find((b) => b.textContent.trim() === name).click();
  open('A');
  open('B');
  await until(() => held['C:/A'] && held['C:/B']);
  held['C:/B']();
  await until(() => dlg.querySelector('#pickerPath').textContent === 'C:/B');
  held['C:/A'](); // (the first one's answer comes last)
  for (let i = 0; i < 5; i++) await new Promise((r) => { setImmediate(r); });
  assert.equal(dlg.querySelector('#pickerPath').textContent, 'C:/B');
  dlg.returnValue = 'use';
  dlg.close('use');
  assert.equal(await picked, 'C:/B');
});
