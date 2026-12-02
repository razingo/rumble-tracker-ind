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
