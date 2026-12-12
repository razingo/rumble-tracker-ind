// The HTTP server: saved armies and the Armory.
// Through real requests to a tracker's server (test/tracker-server.mjs).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { addArmory, armoryFile } from '../server/http/armory.mjs';
import { cleanArmy } from '../server/rules.mjs';
import { hexId } from './helpers.mjs';
import { startTracker, ACC } from './tracker-server.mjs';

let ctx, api, base, stop;
before(async () => { ({ ctx, api, base, stop } = await startTracker()); });
after(() => stop());

test('saved armies are saved and deleted one by one', async () => {
  const other = 'f'.repeat(32);
  const save = (army) => api('POST', '/api/armies/save', { account: other, army });
  // an account the save doesn't have takes nothing
  assert.deepEqual((await save({ name: 'One' })).body.code, 'stale');
  ctx.accounts.set(other, { snapshot: null, events: [] });
  const first = (await save({ name: 'One', leader: 'No Such Key' })).body.army;
  assert.match(first.id, /^[0-9a-f-]{36}$/);
  assert.equal(first.leader, null);
  await save({ name: 'Two' });
  assert.equal((await save({ ...first, name: 'One again' })).body.army.id, first.id);
  assert.deepEqual(ctx.user.armies[other].map((a) => a.name), ['One again', 'Two']);
  assert.equal((await api('POST', '/api/armies/delete', { account: other, id: first.id })).status, 200);
  assert.equal((await api('POST', '/api/armies/delete', { account: other, id: first.id })).status, 200); // already gone
  assert.deepEqual(ctx.user.armies[other].map((a) => a.name), ['Two']);
  assert.equal((await api('POST', '/api/armies/delete', { account: other })).status, 400);
  assert.equal((await api('POST', '/api/armies/delete', { account: other, id: '' })).status, 400, 'no army has no ID');
  assert.equal((await api('POST', '/api/armies/save', { account: other })).status, 400);
  assert.equal((await api('POST', '/api/armies/save', { account: other, army: [{ name: 'A list' }] })).status, 400);
  // a full Armory takes no new army, and still saves over one of its own
  ctx.user.armies[other] = Array.from({ length: 50 }, (_, i) => ({ id: `x${i}`, name: `Army ${i}` }));
  assert.equal((await save({ name: 'One too many' })).status, 400);
  assert.equal((await save({ id: 'x3', name: 'Changed' })).status, 200);
  assert.equal(ctx.user.armies[other][3].name, 'Changed');
  delete ctx.user.armies[other];
  ctx.accounts.delete(other);
});

test('exports the Armory and imports it, skipping armies already there', async () => {
  await api('POST', '/api/armies', { account: ACC, armies: [
    { id: 'x1', name: 'Rush', leader: 'kobold-miner', minis: ['footmen'], talents: { footmen: 1 }, description: 'Fast', tags: ['pvp'] },
  ] });
  const r = await fetch(`${base}/api/armory?account=${ACC}`);
  assert.match(r.headers.get('content-disposition'), /attachment; filename="rumble-armory-Account-[0-9a-f]+-\d{4}-\d{2}-\d{2}\.json"/);
  const file = await r.json();
  assert.equal(file.format, 'rumble-tracker-armory');
  assert.deepEqual(file.armies, [{ name: 'Rush', leader: 'kobold-miner', minis: ['footmen', null, null, null, null, null],
    talents: { footmen: 1 }, description: 'Fast', tags: ['pvp'] }]);
  let res = await api('POST', '/api/armory/import', { account: ACC, file });
  assert.deepEqual(res.body, { ok: true, added: 0, duplicates: 1, full: 0, noLeader: 0, leftOut: 0 });
  file.armies.push({ ...file.armies[0], name: 'Rush 2' });
  res = await api('POST', '/api/armory/import', { account: ACC, file });
  assert.deepEqual([res.body.added, res.body.duplicates], [1, 1]);
  const saved = ctx.user.armies[ACC];
  assert.deepEqual(saved.map((a) => a.name), ['Rush', 'Rush 2']);
  assert.notEqual(saved[1].id, saved[0].id);
  assert.equal((await api('POST', '/api/armory/import', { account: ACC, file: { armies: [] } })).status, 400);
});

test('an imported Armory is cleaned and stops at the limit, and says what it left out', () => {
  const file = armoryFile(Array.from({ length: 60 }, (_, i) => ({ id: `s${i}`, name: `A${i}`, leader: 'tirion', minis: ['a'],
    talents: {}, description: '', tags: [] })));
  const r = addArmory([], file);
  assert.deepEqual([r.added, r.duplicates, r.full, r.leftOut], [50, 0, 10, 0]);
  assert.equal(new Set(r.armies.map((a) => a.id)).size, 50);
  assert.equal(addArmory([], { format: 'other', armies: [] }), null);
  // a mini the game data here does not list is kept, as a restore keeps it: the file may be from a newer game patch
  const newer = addArmory([], armoryFile([{ id: 'n', name: 'Newer', leader: 'a-leader-from-a-later-patch',
    minis: ['a', 'a-mini-from-a-later-patch'], talents: { 'a-mini-from-a-later-patch': 2 }, description: '', tags: [] }]));
  assert.deepEqual([newer.armies[0].leader, newer.armies[0].minis.slice(0, 2), newer.armies[0].talents, newer.leftOut],
    ['a-leader-from-a-later-patch', ['a', 'a-mini-from-a-later-patch'], { 'a-mini-from-a-later-patch': 2 }, 0]);
  // what is no mini's key at all (a file changed by hand) is left out, and counted
  const edited = armoryFile([{ id: 'e', name: 'Edited', leader: 'tirion', minis: ['a', 'Also Bad', 7, '', null], talents: {},
    description: '', tags: [] }]);
  const cut = addArmory([], edited);
  assert.deepEqual([cut.armies[0].leader, cut.armies[0].minis.slice(0, 3), cut.leftOut], ['tirion', ['a', null, null], 2]);
  // an army not added (already there, or past the limit) has nothing left out to tell of
  assert.equal(addArmory(cut.armies, edited).leftOut, 0);
  const full = addArmory([], file).armies;
  assert.deepEqual([addArmory(full, edited).full, addArmory(full, edited).leftOut], [1, 0]);
});

test('an army keeps a mini the game data does not know, whichever way it comes in', async () => {
  const account = hexId(7, 7);
  const later = 'a-mini-from-a-later-patch';
  // an army made where the game has a newer patch than this tracker has read
  const army = { id: 'r1', name: 'Newer', leader: 'kobold-miner', minis: ['footmen', later, null, null, null, null],
    talents: { [later]: 1 }, description: '', tags: [] };
  const kept = (a) => [a.minis[1], a.talents];
  const whole = [later, { [later]: 1 }];
  ctx.accounts.set(account, { snapshot: null, events: [] });
  try {
    // edited on the page
    assert.equal((await api('POST', '/api/draft', { account, draft: army })).status, 200);
    assert.deepEqual(kept(ctx.user.drafts[account]), whole);
    // saved, as a new army (nothing here had the mini before)
    const saved = await api('POST', '/api/armies/save', { account, army });
    assert.deepEqual([saved.status, kept(saved.body.army)], [200, whole]);
    // all armies at once, as an older page sends them
    const all = await api('POST', '/api/armies', { account, armies: [army, { ...army, id: 'r2' }] });
    assert.deepEqual(all.body.armies.map(kept), [whole, whole]);
    // imported from an Armory file
    const file = { format: 'rumble-tracker-armory', version: 1, armies: [{ ...army, name: 'From a friend' }] };
    const imported = await api('POST', '/api/armory/import', { account, file });
    assert.deepEqual([imported.body.added, imported.body.leftOut], [1, 0]);
    assert.deepEqual(kept(ctx.user.armies[account].find((a) => a.name === 'From a friend')), whole);
    // and the rulebook itself, which a restore and a load go by
    assert.deepEqual(kept(cleanArmy(army)), whole);
  } finally {
    delete ctx.user.armies[account];
    delete ctx.user.drafts[account];
    ctx.accounts.delete(account);
  }
});

test('a mini is in an army once, and a talent is kept only for a mini that is in it', () => {
  const a = cleanArmy({ id: 'x', name: 'Twice', leader: 'footmen', minis: ['a', 'footmen', 'a', 'b'],
    talents: { a: 1, b: 2, gone: 0, footmen: 1 } });
  assert.deepEqual(a.minis, ['a', null, null, 'b', null, null]);
  assert.deepEqual(a.talents, { a: 1, b: 2, footmen: 1 });
});

test('an import into full saved armies adds nothing and says so; an account over the limit keeps what it has', async () => {
  const account = hexId(8, 8);
  ctx.accounts.set(account, { snapshot: null, events: [] });
  try {
    // more than the limit, as a restored backup can leave
    ctx.user.armies[account] = Array.from({ length: 55 }, (_, i) => cleanArmy({ id: `o${i}`, name: `Old ${i}`, leader: 'footmen' }));
    const res = await api('POST', '/api/armory/import', { account,
      file: armoryFile([{ name: 'New', leader: 'footmen', minis: [] }]) });
    assert.equal(res.status, 200);
    assert.deepEqual([res.body.added, res.body.full], [0, 1]);
    assert.equal(ctx.user.armies[account].length, 55);
    // saving all of them again is no change in number, so it is not refused
    assert.equal((await api('POST', '/api/armies', { account, armies: ctx.user.armies[account] })).status, 200);
    assert.equal(ctx.user.armies[account].length, 55);
    // an army that differs only in its talents is the one already saved
    const one = armoryFile([{ name: 'Old 0', leader: 'footmen', minis: [], talents: { a: 1 } }]);
    assert.equal(addArmory(ctx.user.armies[account], one).duplicates, 1);
  } finally {
    ctx.accounts.delete(account);
  }
});

// The Armory file: what it refuses, skips and counts
const NEWER = 'This file is from a newer tracker. Update the tracker and try again.';
const soldier = (i, extra = {}) => ({ name: `Army ${i}`, leader: 'footmen', minis: ['a'], talents: {}, description: '', tags: [],
  ...extra });

test('a file from a newer tracker is refused, and nothing is added', async () => {
  const file = { format: 'rumble-tracker-armory', version: 2, armies: [soldier(1)] };
  const before = (ctx.user.armies[ACC] || []).length;
  const res = await api('POST', '/api/armory/import', { account: ACC, file });
  assert.deepEqual([res.status, res.body.error], [400, NEWER]);
  assert.equal((ctx.user.armies[ACC] || []).length, before);
  // a file without a version is the first one
  const plain = await api('POST', '/api/armory/import', { account: ACC, file: { ...file, version: undefined, armies: [] } });
  assert.equal(plain.status, 200);
});

test('armies with no leader are skipped and counted, not added as blank armies', async () => {
  const file = { format: 'rumble-tracker-armory', version: 1, armies: [1, 'abc', null, {}, { name: 'Renamed fields', chief: 'footmen' }] };
  const res = await api('POST', '/api/armory/import', { account: ACC, file });
  assert.deepEqual([res.status, res.body.added, res.body.noLeader], [200, 0, 5]);
  assert.ok(!ctx.user.armies[ACC].some((a) => a.name === 'Army' || a.name === 'Renamed fields'));
});

test('an army that differs only in its description or tags is not the one already there', () => {
  const have = addArmory([], armoryFile([soldier(1, { description: 'Old', tags: ['pvp'] })])).armies;
  const same = addArmory(have, armoryFile([soldier(1, { description: 'Old', tags: ['pvp'] })]));
  assert.deepEqual([same.added, same.duplicates], [0, 1]);
  const edited = addArmory(have, armoryFile([soldier(1, { description: 'New words', tags: ['pvp'] })]));
  assert.deepEqual([edited.added, edited.duplicates], [1, 0]);
  const tagged = addArmory(have, armoryFile([soldier(1, { description: 'Old', tags: ['pvp', 'fast'] })]));
  assert.deepEqual([tagged.added, tagged.duplicates], [1, 0]);
});

test('the summary counts every army in the file, not the first 500', () => {
  const file = armoryFile(Array.from({ length: 600 }, (_, i) => soldier(i)));
  const r = addArmory([], file);
  assert.deepEqual([r.added, r.full], [50, 550]);
});

test('a file over the size limit is called a file that is too big', async () => {
  const file = { format: 'rumble-tracker-armory', version: 1, armies: [], pad: 'x'.repeat(1.1 * 1024 * 1024) };
  const body = JSON.stringify({ account: ACC, file });
  const r = await fetch(`${base}/api/armory/import`, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
  assert.equal(r.status, 413);
  assert.equal((await r.json()).error, 'The file is too big for the Armory. Armies are small: pick a file saved with Export armory.');
});

test('the exported file is named after the account and the day, so two accounts do not share a name', async () => {
  const name = async (label) => {
    ctx.user.names.accounts[ACC] = label;
    const r = await fetch(`${base}/api/armory?account=${ACC}`);
    return r.headers.get('content-disposition');
  };
  try {
    assert.match(await name('Main account'), /filename="rumble-armory-Main-account-\d{4}-\d{2}-\d{2}\.json"/);
    assert.match(await name('Zoë "alt"/2'), /filename="rumble-armory-Zo-alt-2-\d{4}-\d{2}-\d{2}\.json"/);
  } finally {
    delete ctx.user.names.accounts[ACC];
  }
  assert.match(await (await fetch(`${base}/api/armory?account=${ACC}`)).headers.get('content-disposition'),
    /filename="rumble-armory-Account-[0-9a-f]+-\d{4}-\d{2}-\d{2}\.json"/);
});
