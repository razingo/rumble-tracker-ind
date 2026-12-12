// A tracker's server for the HTTP tests (http*.test.mjs): a test context with one account, served on a port the
// system gives, with what it does to the PC stood in for. Each test file starts its own, so no file depends on what
// another's tests left behind.
import { createHttpServer } from '../server/http/server.mjs';
import { flushWrites } from '../server/store.mjs';
import { createTrackerUpdate } from '../server/update/tracker-update.mjs';
import { testContext, hexId, freePort, ACC } from './helpers.mjs';

export { ACC };
export const UNIT = hexId(0xa, 0xb), OTHER = hexId(0xc, 0xd);

/**
 * Starts a server: resolves to { ctx, api(method, path, body, headers), base, calls, github, stop() }. `calls` notes
 * what the tracker asked of the PC (quit reasons, update checks, Start with Windows; `notifies` is whether Windows
 * takes a test notification); `github` is what the update checks are answered with (a version, or an error) and the
 * clock they go by. With a `key` the server wants it as the cookie, as in the exe.
 */
export async function startTracker({ key = null } = {}) {
  const { ctx, cleanup } = await testContext({ standalone: true });
  ctx.key = key; // (the exe's window key: with one, the API answers only requests that carry its cookie)
  const calls = { quit: [], checks: 0, autostart: false, notifies: true, gameFolder: '' };
  const github = { version: '1.0.0', error: null, now: Date.now() };
  ctx.accounts.set(ACC, { snapshot: { units: [{ id: UNIT, level: 1 }], currencies: [] }, events: [] });
  ctx.user.pvpHistory[ACC] = [{ id: 'P1', t: 'T1', season: 's', honor: 5, vp: 50, dh: 5, dv: 50, unexplained: true }];
  ctx.appUpdate = createTrackerUpdate(ctx, { now: () => github.now, latest: async () => {
    calls.checks++;
    if (github.error) throw new Error(github.error);
    return { version: github.version, app: null };
  } });
  const deps = {
    // (what the tracker does after its answer is done at once here, so no test waits for it)
    afterAnswer: (fn) => fn(),
    shutdown: (reason) => calls.quit.push(reason),
    notifier: { test: async () => calls.notifies },
    gameRunning: async () => false,
    // (the folder the game is read from: a test sets calls.gameFolder)
    gameData: { check: () => {}, gameFolder: async () => calls.gameFolder },
    autostart: { get: async () => calls.autostart, set: async (on) => {
      calls.autostart = on;
      return true;
    } },
  };
  // The server answers only for the port it was made for, as the tracker knows its port before it starts. A free
  // port can be taken by another test file in the moment before this one listens on it: then another is tried.
  let server;
  for (let tries = 0; !server; tries++) {
    ctx.port = await freePort();
    const made = createHttpServer(ctx, deps);
    const listening = await new Promise((resolve, reject) => {
      made.once('error', (e) => (e.code === 'EADDRINUSE' && tries < 5 ? resolve(false) : reject(e)));
      made.listen(ctx.port, '127.0.0.1', () => resolve(true));
    });
    if (listening) server = made;
  }
  const base = `http://localhost:${ctx.port}`;
  const api = async (method, p, body, headers = {}) => {
    const r = await fetch(`${base}${p}`, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}),
      ...headers }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => null) };
  };
  const stop = async () => {
    server.close();
    await flushWrites();
    await cleanup();
  };
  return { ctx, api, base, calls, github, stop };
}
