// The HTTP server once the tracker has begun to stop (server/lifecycle.mjs sets ctx.stopping): nothing more is
// changed, and the page is told plainly. Through real requests to a tracker's server (test/tracker-server.mjs).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTracker } from './tracker-server.mjs';

const CLOSING = 'The tracker is closing, so this was not saved. Start RumbleTracker.exe again, then try again.';

let ctx, api, calls, stop;
before(async () => {
  ({ ctx, api, calls, stop } = await startTracker());
  ctx.stopping = true;
});
after(() => stop());

test('while stopping, changes are refused with a plain message, and nothing is changed', async () => {
  const before = ctx.user.appSettings.closeWindow;
  for (const [p, body] of [['/api/settings', { closeWindow: 'quit' }], ['/api/restore', { backup: { format: 'x' } }],
    ['/api/backups/restore', { name: 'x' }], ['/api/name', { name: 'Me' }], ['/api/report/clear', {}]]) {
    const res = await api('POST', p, body);
    assert.equal(res.status, 503, p);
    assert.equal(res.body.error, CLOSING, p);
  }
  assert.equal(ctx.user.appSettings.closeWindow, before);
});

test('while stopping, reading, error reports, Quit and the window still answer', async () => {
  assert.equal((await api('GET', '/api/settings')).status, 200);
  assert.equal((await api('POST', '/api/client-error', { message: 'x', where: 'test' })).status, 200);
  assert.equal((await api('POST', '/api/quit', {})).status, 200);
  assert.deepEqual(calls.quit, ['Quit from the page']);
  // (a second start asks for the window, and is told to wait for this one to end: desktop/launcher/run.cjs)
  assert.deepEqual((await api('POST', '/api/show-window', {})).body, { stopping: true });
});
