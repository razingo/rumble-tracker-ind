// The window's key (server/guard.mjs, server/http/basics.mjs): in the exe the window is opened with a key made at each
// start, which becomes a cookie, and the API answers only requests that carry it.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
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
  const stale = await ask('/api/state', { cookie: `${cookie()}=${'x'.repeat(32)}` });
  assert.equal(stale.status, 403);
  // (a window of a tracker that started again with another key: the page tells this refusal apart, and says the window
  // lost its tracker)
  assert.deepEqual(await stale.json(), { error: 'The tracker only answers its own window.', code: 'not_this_window' });
  assert.equal((await ask('/api/state', { cookie: `other=1; ${cookie()}=${KEY}` })).status, 200);
  // the page itself is not secret, only what it asks for
  assert.equal((await ask('/')).status, 200);
  // the launcher's look at a port, and a second start asking for the window, come without it
  const probe = await ask('/api/report');
  assert.deepEqual(Object.keys(await probe.json()).sort(), ['appVersion', 'owner', 'repo'], 'told only who it is, and whose (as hashes)');
  assert.equal((await ask('/api/report', { cookie: `${cookie()}=${KEY}` })).status, 200);
  assert.equal((await ask('/api/show-window', { 'content-type': 'application/json' }, 'POST')).status, 200);
});

test('the post and folder list of the first-start page want the key, and the cleaned address stays on this server', async () => {
  assert.equal((await ask('/browse?dir=C:/', {})).status, 403);
  assert.equal((await ask('/game-folder', { 'content-type': 'application/x-www-form-urlencoded' }, 'POST')).status, 403);
  const r = await ask(`//example.com/x?k=${KEY}`);
  assert.match(r.headers.get('location'), /^\/(?!\/)/, 'a path on this server, never a link to another host');
});

/** A request sent as it is, with no clean-up of its address on the way (as fetch does). */
function raw(p, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: ctx.port, path: p, headers: { host: `127.0.0.1:${ctx.port}`, ...headers } },
      (res) => {
        let body = '';
        res.on('data', (d) => { body += d; });
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
      });
    req.on('error', reject);
    req.end();
  });
}

test('an address that does not parse is refused at once and never reaches the problem list', async () => {
  ctx.errorLog.clear();
  for (const p of ['//', '//[', '/%zz']) {
    const r = await raw(p);
    assert.equal(r.status, 400, p);
    assert.ok(r.headers['content-security-policy'], `${p} has the shared headers`);
  }
  assert.deepEqual(ctx.errorLog.list(), [], 'nothing a website sends can fill the report');
});

test('a name Windows reads as another file is no file of the tracker\'s', async () => {
  const keyed = { cookie: `${cookie()}=${KEY}` };
  assert.equal((await raw('/index.html', keyed)).status, 200);
  for (const p of ['/index.html::$DATA', '/index.html.', '/index.html%20', '/styles/style.css.']) {
    assert.equal((await raw(p, keyed)).status, 404, p);
  }
});

test('the key\'s redirect has the shared headers and never names another host', async () => {
  for (const p of [`/?k=${KEY}`, `/%5Cexample.com?k=${KEY}`, `/%2F%5Cexample.com?k=${KEY}`, `/caf%C3%A9?k=${KEY}`]) {
    const r = await raw(p);
    assert.equal(r.status, 302, p);
    assert.ok(r.headers['content-security-policy'], `${p} has the shared headers`);
    assert.match(r.headers.location, /^\/(?![\\/])/, `${p}: ${r.headers.location}`);
  }
});
