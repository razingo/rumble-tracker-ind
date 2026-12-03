// How the tracker's server sends a file (server/http/basics.mjs serveFile): the tag that spares a second send, the
// folder it never leaves, and a plain answer for a file that is missing against one that can't be read.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { serveFile, withTimeLimits } from '../server/http/basics.mjs';
import { scratchDir } from './helpers.mjs';

const scratch = scratchDir('rumble-static-');
const base = scratch.dir;
mkdirSync(scratch.at('fonts', 'inner'), { recursive: true });
scratch.file('fonts/a.woff2', 'font bytes');
scratch.file('secret.txt', 'not for the page');
after(scratch.cleanup);

/** Asks for `rel` and resolves to what was answered. */
async function ask(rel, headers = {}, folder = path.join(base, 'fonts')) {
  const got = { status: null, headers: null, body: null };
  const res = { writeHead: (status, head) => Object.assign(got, { status, headers: head }),
    end: (body) => { got.body = body; } };
  await serveFile({ headers }, res, folder, rel);
  return got;
}

test('a file is sent with its type and a tag, and the same tag asks for nothing more', async () => {
  const first = await ask('/a.woff2');
  assert.equal(first.status, 200);
  assert.equal(first.headers['content-type'], 'font/woff2');
  assert.equal(String(first.body), 'font bytes');
  const again = await ask('/a.woff2', { 'if-none-match': first.headers.etag });
  assert.equal(again.status, 304);
  assert.equal(again.body, undefined, 'nothing is sent again');
  assert.equal((await ask('/a.woff2', { 'if-none-match': '"old"' })).status, 200, 'another tag gets the file');
});

test('a request is never answered from outside the folder', async () => {
  for (const rel of ['/../secret.txt', '/../../secret.txt', '/..\\secret.txt']) {
    const r = await ask(rel);
    assert.equal(r.status, 403, rel);
    assert.match(r.body, /outside the tracker's folders/);
  }
});

test('a missing file, or a folder, is "no such file"; one that can\'t be read says that instead', async () => {
  assert.equal((await ask('/nothing.woff2')).status, 404);
  assert.equal((await ask('/inner')).status, 404, 'a folder is not a file');
  const broken = await ask('/a\0b.woff2');
  assert.equal(broken.status, 500);
  assert.match(broken.body, /could not read that file/);
});

test('both servers close a request that takes too long', () => {
  const s = withTimeLimits({});
  assert.equal(s.headersTimeout, 30_000);
  assert.equal(s.requestTimeout, 60_000);
});
