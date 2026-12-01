// The page's folder picker (web/scripts/folder-picker.js): one pick at a time, though Browse… is clicked again while
// the disks are still being listed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakePage, until } from './helpers.mjs';

test('a second pick asked for while one is under way opens no second picker, and takes nothing', async () => {
  const window = await fakePage('<!doctype html><body><dialog id="folderDialog"></dialog><div id="messageDialog"></div></body>');
  window.HTMLDialogElement.prototype.showModal = function show() { this.open = true; };
  window.HTMLDialogElement.prototype.close = function close(v) {
    this.returnValue = v ?? this.returnValue;
    this.open = false;
    this.dispatchEvent(new window.Event('close'));
  };
  let asked = 0, release;
  const realFetch = globalThis.fetch;
  // (a slow disk listing: the answer comes once the test lets it)
  const listed = new Promise((r) => { release = r; });
  globalThis.fetch = async () => {
    asked++;
    await listed;
    return new Response(JSON.stringify({ path: '', parent: null, folders: [{ name: 'C:', path: 'C:\\' }], places: [],
      words: {} }), { headers: { 'content-type': 'application/json' } });
  };
  try {
    const { pickFolder } = await import('../web/scripts/folder-picker.js');
    const first = pickFolder();
    const second = pickFolder(); // (Browse… clicked again)
    release();
    const dlg = window.document.querySelector('#folderDialog');
    assert.equal(await until(() => dlg.open), true);
    assert.equal(asked, 1, 'the disks were listed once, for one picker');
    dlg.close('');
    assert.deepEqual(await Promise.all([first, second]), [null, null]);
  } finally {
    globalThis.fetch = realFetch;
  }
});
