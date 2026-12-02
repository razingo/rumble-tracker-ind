// What the page sends the server besides the player's data (server/http/routes.mjs): the errors it reports, clearing
// the problem list, and the test notification. Through real requests to a tracker's server of this file's own.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTracker } from './tracker-server.mjs';

let ctx, api, calls, stop;
before(async () => { ({ ctx, api, calls, stop } = await startTracker()); });
after(() => stop());

test('a script error of the page is noted with where it came from, cut short, and at most twenty a minute', async () => {
  const where = 'x'.repeat(50);
  assert.equal((await api('POST', '/api/client-error', { where, message: 'boom', stack: 'at a\nat b' })).status, 200);
  const noted = ctx.errorLog.list();
  assert.equal(noted.length, 1);
  assert.equal(noted[0].source, `page ${'x'.repeat(20)}`, 'where is cut to 20 characters');
  assert.match(noted[0].message, /^boom\nat a\nat b$/);
  for (let i = 0; i < 40; i++) await api('POST', '/api/client-error', { where: `w${i}`, message: `error ${i}` });
  assert.ok(ctx.errorLog.list().length <= 20, 'the rest is not kept');
  ctx.errorLog.clear();
});

test('a report of more than 8 KB is refused', async () => {
  const r = await api('POST', '/api/client-error', { message: 'y'.repeat(9 * 1024) });
  assert.equal(r.status, 413);
  assert.equal(ctx.errorLog.list().length, 0);
});

test('clearing the problem list empties it and tells the page, by a new revision', async () => {
  ctx.errorLog.add('test', 'a problem');
  const before = ctx.rev;
  assert.equal((await api('POST', '/api/report/clear', {})).status, 200);
  assert.deepEqual(ctx.errorLog.list(), []);
  assert.ok(ctx.rev > before, 'the revision went up');
});

test('the test notification says when Windows did not take it', async () => {
  assert.equal((await api('POST', '/api/notifications/test', {})).status, 200);
  calls.notifies = false;
  const refused = await api('POST', '/api/notifications/test', {});
  assert.equal(refused.status, 500);
  assert.match(refused.body.error, /Windows did not accept the notification/);
});
