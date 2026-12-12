// The running context (server/context.mjs) and the host it sits on (server/host.mjs): the test helper builds the same
// shape the app does, the host can be swapped and reset, and the label helper needs only the names table.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createContext } from '../server/context.mjs';
import { createHost, host } from '../server/host.mjs';
import { accountLabel } from '../server/userdata.mjs';
import { pcFacts } from '../server/report-facts.mjs';
import { testContext, scratchDir, hexId } from './helpers.mjs';

test('the test helper makes the same context the app does: every part is declared by createContext', async () => {
  const t = scratchDir();
  const bare = createContext({ root: t.dir, data: t.dir });
  const { ctx, cleanup } = await testContext();
  try {
    assert.deepEqual(Object.keys(ctx).sort(), Object.keys(bare).sort());
    for (const name of ['restoring', 'official', 'testBuild', 'game', 'tables', 'user', 'appUpdate', 'host']) {
      assert.ok(name in bare, `${name} is declared`);
    }
    assert.ok(ctx.tables && ctx.user && ctx.appUpdate, 'and the test helper fills in what main.mjs does');
  } finally {
    await cleanup();
    t.cleanup();
  }
});

test('a context sits on a host of its own: a fake one answers without touching the real one', () => {
  const t = scratchDir();
  const fake = createHost();
  fake.attach({ options: { port: 9999, storage: { folder: 'F' } } });
  const ctx = createContext({ root: t.dir, data: t.dir, host: fake });
  assert.equal(ctx.host, fake);
  assert.equal(ctx.host.options.port, 9999);
  assert.equal(host.attached, false, 'the real host is left alone');
  assert.equal(createContext({ root: t.dir, data: t.dir }).host, host, 'the app sits on the real one');
  t.cleanup();
});

test('a host can be put back to where it started', () => {
  const h = createHost();
  const seen = [];
  h.attach({ options: { port: 1 } });
  h.onQuit(() => seen.push('quit'));
  h.onGame((r) => seen.push(r), () => seen.push('failed'));
  h.reportGame(true);
  h.setNotificationIdentity({ appId: 'x' });
  h.setLauncherAsking(true);
  h.requestTab('armory');
  h.reset();
  assert.equal(h.attached, false);
  assert.deepEqual(h.options, {});
  assert.equal(h.quit('again'), false, 'no quit handler is left');
  h.reportGame(false);
  h.gameWatchFailed();
  assert.deepEqual(seen, [true], 'no listener is left');
  assert.deepEqual(h.notificationIdentity(), { appId: null, launch: null, pending: false });
  assert.equal(h.launcherAsking, false);
  assert.deepEqual(h.showTab(), { tab: '', n: 0, at: 0 });
});

test('whether this is the exe comes from the context alone', async () => {
  const t = scratchDir();
  const ctx = createContext({ root: t.dir, data: t.dir, standalone: true, host: createHost() });
  const facts = await pcFacts(ctx, { webview2: '120.0.1', exe: 'C:\\x\\RumbleTracker.exe', home: 'C:\\Users\\a', env: {} });
  assert.match(facts[0], /standalone exe/, 'a context of the exe says so, whatever the host reports');
  const source = createContext({ root: t.dir, data: t.dir, standalone: false });
  assert.match((await pcFacts(source, { exe: 'node', home: 'C:\\Users\\a', env: {} }))[0], /run from source/);
  t.cleanup();
});

test('an account is labelled from the names table alone', () => {
  const id = hexId(1, 0x12345678);
  assert.equal(accountLabel({ accounts: { [id]: 'Main' } }, id), 'Main');
  assert.match(accountLabel({ accounts: {} }, id), /^Account …/);
});
