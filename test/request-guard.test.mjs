// Which requests the server answers (server/guard.mjs): only its own page, never another host, another site or a
// form.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGuard, requestPath } from '../server/guard.mjs';

const refusal = createGuard(8765);
const req = (headers, method = 'GET') => ({ method, headers: { host: 'localhost:8765', ...headers } });
const json = { 'content-type': 'application/json' };

test('own page is allowed', () => {
  assert.equal(refusal(req({}), '/'), null);
  assert.equal(refusal(req({ host: '127.0.0.1:8765' }), '/api/state'), null);
  assert.equal(refusal(req({ host: '[::1]:8765' }), '/'), null);
  assert.equal(refusal(req({ origin: 'http://localhost:8765', 'sec-fetch-site': 'same-origin', ...json }, 'POST'), '/api/army'), null);
  assert.equal(refusal(req({ 'sec-fetch-site': 'none' }), '/api/backup'), null);
  assert.equal(refusal(req({ 'content-type': 'application/json; charset=utf-8' }, 'POST'), '/api/name'), null);
});

test('other hosts (DNS rebinding) and ports are refused', () => {
  assert.match(refusal(req({ host: 'evil.example:8765' }), '/'), /its own address/);
  assert.match(refusal(req({ host: 'localhost:8766' }), '/'), /its own address/);
  assert.match(refusal(req({ host: undefined }), '/'), /its own address/);
});

test('cross-site requests are refused', () => {
  assert.match(refusal(req({ origin: 'https://evil.example' }), '/'), /not other websites/);
  assert.match(refusal(req({ origin: 'http://localhost:8766', ...json }, 'POST'), '/api/army'), /not other websites/);
  assert.match(refusal(req({ 'sec-fetch-site': 'cross-site' }), '/api/state'), /not other websites/);
  assert.match(refusal(req({ 'sec-fetch-site': 'same-site' }), '/api/state'), /not other websites/);
  // Pages and images may be opened from elsewhere (the launcher, a link), the API may not.
  assert.equal(refusal(req({ 'sec-fetch-site': 'cross-site' }), '/'), null);
});

test('every post must come from the page itself, also the form of the page shown while the game is not found', () => {
  assert.match(refusal(req({ 'sec-fetch-site': 'cross-site' }, 'POST'), '/game-folder'), /not other websites/);
  assert.match(refusal(req({ 'sec-fetch-site': 'same-site' }, 'POST'), '/game-folder'), /not other websites/);
  assert.equal(refusal(req({ 'sec-fetch-site': 'same-origin' }, 'POST'), '/game-folder'), null);
  // the page sends no referrer, so the browser posts its forms with Origin "null": ours only when it says same-origin
  assert.equal(refusal(req({ origin: 'null', 'sec-fetch-site': 'same-origin' }, 'POST'), '/retry'), null);
  assert.match(refusal(req({ origin: 'null', 'sec-fetch-site': 'cross-site' }, 'POST'), '/retry'), /not other websites/);
  assert.match(refusal(req({ origin: 'null' }, 'POST'), '/retry'), /not other websites/, 'no word from the browser: refused');
});

test('API writes must be JSON (a form cannot send it)', () => {
  assert.match(refusal(req({}, 'POST'), '/api/quit'), /only accepts JSON/);
  assert.match(refusal(req({ 'content-type': 'text/plain' }, 'POST'), '/api/quit'), /only accepts JSON/);
  assert.match(refusal(req({ 'content-type': 'application/x-www-form-urlencoded' }, 'POST'), '/api/restore'), /only accepts JSON/);
});

test('malformed addresses are recognized', () => {
  assert.equal(requestPath('/static/a%20b.webp?x=1'), '/static/a b.webp');
  assert.equal(requestPath('/%E0%A4%A'), null);
  assert.equal(requestPath('/%'), null);
});

test('the path is cleaned of "." and ".." steps once, so the gates and the files see the same one', () => {
  assert.equal(requestPath('/static/../api/state'), '/api/state');
  assert.equal(requestPath('/static/%2e%2e/api/state'), '/api/state');
  assert.equal(requestPath('/a/./b//c'), '/a/b/c');
  assert.equal(requestPath('/'), '/');
  assert.equal(requestPath('/../../x'), '/x');
});

test('with a key, the API wants it as the cookie of its port, and the launcher\'s two calls do not', () => {
  const keyed = createGuard(8765, 'secret-key');
  const own = { cookie: 'rt-key-8765=secret-key' };
  assert.match(keyed(req({}), '/api/state'), /its own window/);
  assert.match(keyed(req({ cookie: 'rt-key-8766=secret-key' }), '/api/state'), /its own window/, 'a cookie of another port');
  assert.match(keyed(req({ cookie: 'rt-key-8765=secret-kez' }), '/api/state'), /its own window/);
  assert.match(keyed(req({ cookie: 'rt-key-8765=secret' }), '/api/state'), /its own window/, 'a shorter one');
  assert.equal(keyed(req(own), '/api/state'), null);
  assert.equal(keyed(req({ ...own, ...json }, 'POST'), '/api/army'), null);
  assert.equal(keyed(req({}), '/'), null, 'pages and images are for anyone');
  assert.equal(keyed(req({}), '/api/report'), null);
  assert.equal(keyed(req(json, 'POST'), '/api/show-window'), null);
  assert.match(keyed(req({}, 'POST'), '/api/report'), /its own window|JSON/, 'only the look at a port is open');
});

test('with a key, every post and the folder list of the first-start page want it too, and a request says whether it had it', () => {
  const keyed = createGuard(8765, 'secret-key');
  const own = { cookie: 'rt-key-8765=secret-key' };
  assert.match(keyed(req({ 'sec-fetch-site': 'same-origin' }, 'POST'), '/game-folder'), /its own window/);
  assert.match(keyed(req({}), '/browse'), /its own window/);
  const mine = req(own, 'POST');
  assert.equal(keyed(mine, '/game-folder'), null);
  assert.equal(mine.keyed, true);
  const other = req({});
  assert.equal(keyed(other, '/api/report'), null);
  assert.equal(other.keyed, false, 'the open look at a port knows it came without the key');
  const none = req({});
  assert.equal(createGuard(8765)(none, '/api/state'), null);
  assert.equal(none.keyed, true, 'with no key (from source) every request counts');
});
