// The licence texts Settings shows (server/licences.mjs, GET /api/licences): the exe's own copy of the version, or from
// source the ones the repository holds.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdir, writeFile } from 'node:fs/promises';
import { readLicences } from '../server/licences.mjs';
import { startTracker } from './tracker-server.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

let tracker;
before(async () => { tracker = await startTracker(); });
after(() => tracker.stop());

const put = async (root, name, text) => {
  const file = path.join(root, 'licences', ...name.split('/'));
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, text);
};

test('the exe\'s licences come in the order notice, own licence, then the others', async () => {
  const root = tracker.ctx.paths.ROOT;
  await put(root, 'THIRD-PARTY-NOTICES/b-LICENSE.txt', 'B text');
  await put(root, 'LICENSE.txt', 'MIT text');
  await put(root, 'NOTICE.md', '# Notices');
  await put(root, 'THIRD-PARTY-NOTICES/a-LICENSE.txt', 'A text');
  const files = await readLicences(root);
  assert.deepEqual(files.map((f) => f.name), ['NOTICE.md', 'LICENSE.txt', 'THIRD-PARTY-NOTICES/a-LICENSE.txt',
    'THIRD-PARTY-NOTICES/b-LICENSE.txt']);
  assert.equal(files[1].text, 'MIT text');
  const answer = await tracker.api('GET', '/api/licences');
  assert.equal(answer.status, 200);
  assert.deepEqual(answer.body.files, files);
});

test('from source, with no licences folder, the repository\'s notice and licences are shown', async () => {
  const names = (await readLicences(ROOT)).map((f) => f.name);
  assert.deepEqual(names.slice(0, 2), ['NOTICE.md', 'LICENSE.txt']);
  for (const own of ['THIRD-PARTY-NOTICES/Node.js-LICENSE.txt', 'THIRD-PARTY-NOTICES/Font-LilitaOne-OFL.txt',
    'THIRD-PARTY-NOTICES/Font-Nunito-OFL.txt']) assert.ok(names.includes(own), own);
});
