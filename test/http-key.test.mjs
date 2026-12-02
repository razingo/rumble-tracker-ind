// The window's key (server/guard.mjs, server/http/basics.mjs): in the exe the window is opened with a key made at each
// start, which becomes a cookie, and the API answers only requests that carry it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTracker } from './tracker-server.mjs';

const KEY = 'k'.repeat(32);
let ctx, base, stop;
before(async () => { ({ ctx, base, stop } = await startTracker({ key: KEY })); });
after(() => stop());

const cookie = () => `rt-key-${ctx.port}`;
const ask = (path, headers = {}, method = 'GET') => fetch(`${base}${path}`, { method, redirect: 'manual', headers,
  body: method === 'GET' ? undefined : '{}' });

test('the key in the window\'s address becomes a cookie, and the address is cleaned', async () => {
  const r = await ask(`/?k=${KEY}`);
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('location'), '/');
  const set = r.headers.get('set-cookie');
  assert.ok(set.startsWith(`${cookie()}=${KEY};`) && /HttpOnly/.test(set) && /SameSite=Strict/.test(set), set);
  // a wrong key gives nothing
  const wrong = await ask(`/?k=${'x'.repeat(32)}`);
  assert.equal(wrong.headers.get('set-cookie'), null);
});

test('the API answers only a request with the key, apart from the launcher\'s own two', async () => {
  assert.equal((await ask('/api/state')).status, 403, 'another program on this PC has no key');
  assert.equal((await ask('/api/state', { cookie: `${cookie()}=${'x'.repeat(32)}` })).status, 403);
  assert.equal((await ask('/api/state', { cookie: `other=1; ${cookie()}=${KEY}` })).status, 200);
  // the page itself is not secret, only what it asks for
  assert.equal((await ask('/')).status, 200);
  // the launcher's look at a port, and a second start asking for the window, come without it
  const probe = await ask('/api/report');
  assert.deepEqual(Object.keys(await probe.json()).sort(), ['appVersion', 'repo'], 'and is told no more than who it is');
  assert.equal((await ask('/api/report', { cookie: `${cookie()}=${KEY}` })).status, 200);
  assert.equal((await ask('/api/show-window', { 'content-type': 'application/json' }, 'POST')).status, 200);
});

test('the post and folder list of the first-start page want the key, and the cleaned address stays on this server', async () => {
  assert.equal((await ask('/browse?dir=C:/', {})).status, 403);
  assert.equal((await ask('/game-folder', { 'content-type': 'application/x-www-form-urlencoded' }, 'POST')).status, 403);
  const r = await ask(`//example.com/x?k=${KEY}`);
  assert.match(r.headers.get('location'), /^\/(?!\/)/, 'a path on this server, never a link to another host');
});
