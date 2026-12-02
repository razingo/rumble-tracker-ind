// A game table a tab loads once (web/scripts/core.js cachedTable): asked for once, kept, and loaded anew after the
// game data was read again.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakePage, mockFetch } from './helpers.mjs';

await fakePage();
const { cachedTable, resetTableCaches } = await import('../web/scripts/core.js');

test('a table is asked for once, handed to those who want it as it loads, and asked for again after a reset', async (t) => {
  let version = 1;
  const asked = mockFetch((url) => ({ url, version }), t);
  const kept = [];
  const load = cachedTable('/static/x.json', 'the x table', { parse: (t) => ({ ...t, parsed: true }), keep: (t) => kept.push(t) });
  const [a, b] = await Promise.all([load(), load()]);
  assert.deepEqual(a, { url: '/static/x.json', version: 1, parsed: true });
  assert.equal(await load(), await load(), 'the same table each time');
  assert.equal(asked.length, 1, 'asked for once, though two asked at the same time');
  const first = asked.length;
  await load();
  assert.equal(asked.length, first, 'kept');
  assert.equal(b.version, 1);
  version = 2;
  resetTableCaches();
  assert.equal(kept.at(-1), null, 'a tab reading it as it draws is told it was dropped');
  assert.equal((await load()).version, 2, 'loaded again for the new game data');
  assert.equal(asked.length, first + 1);
});

test('a table that could not be loaded is asked for again at the next call', async (t) => {
  let works = false;
  const asked = mockFetch(() => (works ? { ok: 1 } : new Response('{}', { status: 500 })), t);
  const load = cachedTable('/static/y.json', 'the y table');
  await assert.rejects(load(), /Could not load the y table/);
  works = true;
  assert.deepEqual(await load(), { ok: 1 });
  assert.equal(asked.length, 2);
});
