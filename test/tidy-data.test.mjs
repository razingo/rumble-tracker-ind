// Names kept tidy (hidden characters left out, cut between whole characters), and removing what is kept for an
// account the game's save no longer has.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tidyText, charsOf } from '../web/scripts/lib/limits.js';
import { cleanArmy, cleanAccountName } from '../server/rules.mjs';
import { hexId } from './helpers.mjs';
import { startTracker, ACC } from './tracker-server.mjs';

let ctx, api, stop;
before(async () => { ({ ctx, api, stop } = await startTracker()); });
after(() => stop());

test('text is kept without hidden characters, and cut between whole characters', () => {
  const zw = String.fromCharCode(0x200b), rtl = String.fromCharCode(0x202e);
  assert.equal(tidyText(` ${zw}Main${rtl} `), 'Main');
  assert.equal(tidyText('ab👍🏽cd', 3), 'ab👍🏽', 'an emoji with its skin tone is one character');
  assert.equal(charsOf('é👍🏽').length, 2);
  assert.equal(tidyText('ab   cd', 3), 'ab', 'trimmed after the cut');
  assert.equal(cleanAccountName(`${zw} `), '');
  assert.equal(cleanArmy({ name: `${zw}` }).name, 'Army');
});

test('an account name of spaces only is refused; one with hidden characters is kept without them', async () => {
  assert.equal((await api('POST', '/api/name', { kind: 'account', id: ACC, value: '   ' })).status, 400);
  const zw = String.fromCharCode(0x200b);
  assert.equal((await api('POST', '/api/name', { kind: 'account', id: ACC, value: `Al${zw}t ` })).status, 200);
  assert.equal(ctx.user.names.accounts[ACC], 'Alt');
  assert.equal((await api('POST', '/api/name', { kind: 'account', id: ACC, value: '' })).status, 200, 'clearing is fine');
});

test('what is kept for an account the save no longer has can be removed, after a backup', async () => {
  const gone = hexId(9, 9);
  ctx.user.names.accounts[gone] = 'Old one';
  ctx.user.armies[gone] = [cleanArmy({ id: 'g1', name: 'Gone army' })];
  await writeFile(path.join(ctx.paths.STATE, `${gone}.json`), '{"snapshot":null,"events":[]}');
  const list = (await api('GET', '/api/accounts/gone')).body.accounts;
  assert.deepEqual(list, [{ id: gone, label: 'Old one' }]);
  // an account the save has is not one to remove
  assert.equal((await api('POST', '/api/accounts/remove', { id: ACC })).status, 400);
  assert.equal((await api('POST', '/api/accounts/remove', { id: gone })).status, 200);
  assert.equal(gone in ctx.user.armies, false);
  assert.equal(gone in ctx.user.names.accounts, false);
  assert.equal(existsSync(path.join(ctx.paths.STATE, `${gone}.json`)), false);
  assert.ok((await readdir(ctx.paths.BACKUPS)).some((n) => n.startsWith('rumble-tracker-backup-')), 'a backup first');
  assert.deepEqual((await api('GET', '/api/accounts/gone')).body.accounts, []);
});
