// Reading and writing the tracker's JSON files (server/store.mjs): queued writes, damaged files moved aside, and a
// folder swapped in whole.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { readJson, writeJson, flushWrites, replaceFolder, isRecord } from '../server/store.mjs';
import { scratchDir } from './helpers.mjs';

test('overlapping writes to one file all succeed, in order, without temp files left', async (t) => {
  const { dir, cleanup } = scratchDir('rumble-store-');
  t.after(cleanup);
  const p = path.join(dir, 'army.json');
  await Promise.all(Array.from({ length: 25 }, (_, i) => writeJson(p, { n: i })));
  assert.deepEqual(JSON.parse(await readFile(p, 'utf8')), { n: 24 });
  assert.deepEqual(await readdir(dir), ['army.json']);
  // The value is taken when writeJson is called, not when the queued write runs.
  const v = { n: 1 };
  const w = writeJson(p, v);
  v.n = 2;
  await w;
  assert.deepEqual(await readJson(p), { n: 1 });
  writeJson(p, { n: 3 });
  await flushWrites();
  assert.deepEqual(await readJson(p), { n: 3 });
});

test('missing files give the fallback; damaged files are moved aside when allowed', async (t) => {
  const { dir, cleanup } = scratchDir('rumble-store-');
  t.after(cleanup);
  const p = path.join(dir, 'names.json');
  assert.deepEqual(await readJson(p, { a: 1 }), { a: 1 });
  await assert.rejects(readJson(p), { code: 'ENOENT' });
  await writeFile(p, '\uFEFF{"ok":true}');
  assert.deepEqual(await readJson(p, {}), { ok: true }); // byte-order mark
  await writeFile(p, '{"broken":');
  await assert.rejects(readJson(p, {}), { code: 'BAD_JSON' });
  const seen = [];
  assert.deepEqual(await readJson(p, { fresh: true }, { onCorrupt: (f, moved) => seen.push(path.basename(moved)) }), { fresh: true });
  assert.equal(seen.length, 1);
  assert.match(seen[0], /^names\.json\.corrupt-/);
  assert.deepEqual(await readdir(dir), seen);
  // a file that is JSON, but not what is kept in it, is damaged too
  for (const text of ['null', '[]', '"text"', '7']) {
    await writeFile(p, text);
    await assert.rejects(readJson(p, {}, { shape: isRecord }), { code: 'BAD_JSON' });
    assert.deepEqual(await readJson(p, { fresh: true }, { shape: isRecord, onCorrupt: () => seen.push('shape') }), { fresh: true });
  }
  assert.equal(seen.filter((s) => s === 'shape').length, 4);
  await writeFile(p, '{"kept":1}');
  assert.deepEqual(await readJson(p, {}, { shape: isRecord, onCorrupt: () => assert.fail('it is whole') }), { kept: 1 });
});

test('a finished folder takes the old one\'s place, and a failure leaves the old one where it was', async () => {
  const { dir, cleanup } = scratchDir('rumble-swap-');
  const data = path.join(dir, 'gamedata'), fresh = path.join(dir, 'gamedata-new');
  const fill = async (folder, text) => {
    await mkdir(folder, { recursive: true });
    await writeFile(path.join(folder, 'minis.json'), text);
  };
  try {
    await fill(fresh, 'first');
    await replaceFolder(fresh, data); // nothing there yet
    assert.equal(await readFile(path.join(data, 'minis.json'), 'utf8'), 'first');
    await fill(fresh, 'second');
    await replaceFolder(fresh, data);
    assert.equal(await readFile(path.join(data, 'minis.json'), 'utf8'), 'second');
    assert.deepEqual(await readdir(dir), ['gamedata'], 'neither the new folder nor the old one is left beside it');
    // the new folder is not there: the old data stays
    await assert.rejects(replaceFolder(fresh, data), { code: 'ENOENT' });
    assert.equal(await readFile(path.join(data, 'minis.json'), 'utf8'), 'second');
    assert.deepEqual(await readdir(dir), ['gamedata']);
  } finally {
    cleanup();
  }
});
