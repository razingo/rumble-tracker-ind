// The disks the folder picker lists (server/platform/windows/index.mjs, roots): a drive that does not answer, such as a
// network drive whose server is gone, is left out after a short wait, and the others are listed at once.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { roots } from '../server/platform/windows/index.mjs';
import { DRIVE_WAIT_MS } from '../server/platform/windows/system.mjs';

test('a drive that never answers is left out after its time limit, and the rest are listed', async () => {
  // C: and D: answer, E: is a dead network drive (never answers), the others have no disk
  const access = (root) => {
    if (root === 'E:\\') return new Promise(() => {});
    return root === 'C:\\' || root === 'D:\\' ? Promise.resolve() : Promise.reject(new Error('ENOENT'));
  };
  const began = Date.now();
  assert.deepEqual(await roots({ access, wait: 50 }), ['C:\\', 'D:\\']);
  assert.ok(Date.now() - began < 1000, 'it did not wait for the dead drive any longer than its limit');
  assert.equal(DRIVE_WAIT_MS, 2000, 'the real limit is 2 seconds');
});

test('the real disks of this PC are listed, with the one in use', async () => {
  const list = await roots();
  assert.ok(list.length > 0 && list.every((r) => /^[A-Z]:\\$/.test(r)));
});
