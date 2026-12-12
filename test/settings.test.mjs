// The tracker's own settings (server/settings.mjs): a change is checked whole, and kept whole or not at all.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdir, writeFile } from 'node:fs/promises';
import { createSettings } from '../server/settings.mjs';
import { givenGameFolder } from '../server/game/folder.mjs';
import { testContext } from './helpers.mjs';

// Settings in the exe, with Windows answering `windows` (true: the change is taken) and the game data's checks counted.
async function exe(t, { windows = true, off = false, refusal = null } = {}) {
  const { ctx, cleanup } = await testContext({ standalone: true });
  t.after(cleanup); // (also when the test fails)
  const did = { autostart: false, gameChecks: 0, updateChecks: 0 };
  ctx.appUpdate = { check: () => { did.updateChecks++; }, settingsView: () => ({}) };
  const settings = createSettings(ctx, {
    autostart: { get: async () => did.autostart && !off, disabledInWindows: async () => did.autostart && off, refusal: () => refusal,
      set: async (on) => (windows ? ((did.autostart = on), true) : false) },
    gameData: { check: () => { did.gameChecks++; }, gameFolder: async () => '' },
  });
  return { ctx, did, settings };
}

test('a change of several settings keeps none when one of them is wrong', async (t) => {
  const { ctx, did, settings } = await exe(t);
  const before = { ...ctx.user.appSettings };
  const r = await settings.change({ startWithWindows: true, checkUpdates: false, closeWindow: 'later' });
  assert.deepEqual(r, { status: 400, error: 'That is not a choice for closing the window.' });
  assert.deepEqual([did.autostart, ctx.user.appSettings], [false, before]);
  const bad = await settings.change({ checkUpdates: false, gameFolder: 'relative\\folder' });
  assert.match(bad.error, /whole path/);
  assert.equal(ctx.user.appSettings.checkUpdates, true);
  assert.equal(did.updateChecks, 0);
});

test('when Windows refuses Start with Windows, nothing else changes', async (t) => {
  const { ctx, did, settings } = await exe(t, { windows: false });
  const r = await settings.change({ startWithWindows: true, closeWindow: 'tray' });
  assert.deepEqual(r, { status: 500, error: 'Windows did not accept the change.' });
  assert.equal(ctx.user.appSettings.closeWindow, 'ask');
  assert.equal(did.autostart, false);
});

test('when a file can not be written after Windows took the change, Windows goes back to what it was', async (t) => {
  const { ctx, did, settings } = await exe(t);
  ctx.user.save = async () => { throw new Error('disk full'); };
  await assert.rejects(settings.change({ startWithWindows: true, closeWindow: 'tray', checkUpdates: false }), /disk full/);
  assert.equal(did.autostart, false);
  // and the settings in memory are what the file still holds
  assert.deepEqual([ctx.user.appSettings.closeWindow, ctx.user.appSettings.checkUpdates], ['ask', true]);
});

test('a change that is right is kept whole, and sets off what it should', async (t) => {
  const { ctx, did, settings } = await exe(t);
  const game = path.join(ctx.paths.DATA, 'Rumble');
  await mkdir(path.join(game, 'Data', 'StreamingAssets', 'Bundles'), { recursive: true });
  await writeFile(path.join(game, 'WarcraftRumble.exe'), 'x');
  const r = await settings.change({ startWithWindows: true, closeWindow: 'quit', checkUpdates: false, gameFolder: `"${game}\\"` });
  assert.equal(r.error, undefined);
  assert.deepEqual([r.view.startWithWindows, r.view.closeWindow, r.view.checkUpdates, r.view.gameFolder], [true, 'quit', false, game]);
  assert.equal(await givenGameFolder(ctx), game, 'kept without its quotes and last slash');
  assert.deepEqual([did.updateChecks, did.gameChecks], [1, 1]);
  // a setting of the wrong kind is refused; one Settings doesn't have is left out
  assert.deepEqual(await settings.change({ checkUpdates: 'yes' }), { status: 400, error: 'That is not a choice for this setting.' });
  assert.equal((await settings.change({ other: 1 })).view.checkUpdates, false);
  // the close-window and new-version settings go in one write
  let writes = 0;
  const save = ctx.user.save;
  ctx.user.save = (key) => { writes++; return save(key); };
  await settings.change({ closeWindow: 'tray', checkUpdates: true });
  assert.equal(writes, 1);
});

test('from source, the settings of the exe are none', async (t) => {
  const { ctx, cleanup } = await testContext();
  t.after(cleanup); // (also when the test fails)
  const settings = createSettings(ctx);
  const view = await settings.get();
  assert.deepEqual([view.startWithWindows, view.closeWindow, view.storageFolder], [null, null, null]);
  assert.match((await settings.change({ startWithWindows: true })).error, /RumbleTracker\.exe/);
  assert.match((await settings.change({ closeWindow: 'tray' })).error, /RumbleTracker\.exe/);
});

test('a saved setting that is no choice for it gives the default', async (t) => {
  const { ctx, cleanup } = await testContext();
  t.after(cleanup); // (also when the test fails)
  await ctx.user.setAppSetting('closeWindow', 'later');
  assert.equal(ctx.user.appSettings.closeWindow, 'ask');
});

test('Start with Windows that Windows\' own Startup settings turned off is shown as off, with why', async (t) => {
  const { did, settings } = await exe(t, { off: true });
  did.autostart = true; // (the entry is there, and Windows has it turned off)
  const view = await settings.get();
  assert.deepEqual([view.startWithWindows, view.startWithWindowsOffInWindows], [false, true]);
  did.autostart = false;
  assert.deepEqual([(await settings.get()).startWithWindows, (await settings.get()).startWithWindowsOffInWindows], [false, false]);
});

test('Start with Windows is refused, with a sentence, from a place Windows clears', async (t) => {
  const { did, settings } = await exe(t, { refusal: 'Not saved. Move RumbleTracker.exe out of the temporary folder first.' });
  const r = await settings.change({ startWithWindows: true });
  assert.deepEqual(r, { status: 400, error: 'Not saved. Move RumbleTracker.exe out of the temporary folder first.' });
  assert.equal(did.autostart, false);
  // (turning it off is always allowed)
  assert.equal((await settings.change({ startWithWindows: false })).error, undefined);
});
