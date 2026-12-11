// Two windows share one truth (server/http/handlers.mjs, server/userdata.mjs): an Armory edit changes only its own
// fields, a saved army and the draft carry revisions so a save made on an older copy is refused with the current one,
// and a restore is counted so every window drops its draft. Through real requests from two clients, as two windows
// would make them, to a tracker's server (test/tracker-server.mjs).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTracker, ACC } from './tracker-server.mjs';

let ctx, api, stop;
before(async () => { ({ ctx, api, stop } = await startTracker()); });
after(() => stop());

const saveArmy = (army, base) => api('POST', '/api/armies/save', { account: ACC, army, ...(base !== undefined ? { base } : {}) });
const change = (id, fields) => api('POST', '/api/armies/change', { account: ACC, id, change: fields });

test('Armory edits from two windows change only their own fields, and each change moves the army\'s revision', async () => {
  const army = (await saveArmy({ name: 'Rush', tags: [] })).body.army;
  assert.equal(army.rev, 1);
  // window A tags it, window B (which still shows it untagged) renames it: both are kept
  const a = await change(army.id, { tags: ['pvp'] });
  const b = await change(army.id, { name: 'Fast rush' });
  assert.deepEqual([a.status, b.status], [200, 200]);
  const kept = ctx.user.armies[ACC].find((x) => x.id === army.id);
  assert.deepEqual([kept.name, kept.tags, kept.rev], ['Fast rush', ['pvp'], 3]);
  assert.deepEqual(b.body.army, kept, 'the answer is the army as it is kept');
  // only the name, the description and the tags are changed this way
  await change(army.id, { leader: 'thrall', minis: [] });
  assert.equal(ctx.user.armies[ACC].find((x) => x.id === army.id).leader, null);
  const gone = await change('no-such-army', { name: 'X' });
  assert.deepEqual([gone.status, gone.body.error], [400, 'This army is not in the Armory any more.']);
});

test('a save over a saved army that changed since it was opened is refused with the current copy', async () => {
  const army = (await saveArmy({ name: 'Control' })).body.army;
  await change(army.id, { name: 'Control, renamed elsewhere' });
  const stale = await saveArmy({ ...army, description: 'mine' }, army.rev);
  assert.equal(stale.status, 409);
  assert.equal(stale.body.code, 'changed');
  assert.equal(stale.body.army.name, 'Control, renamed elsewhere');
  assert.equal(ctx.user.armies[ACC].find((x) => x.id === army.id).description, '', 'nothing was saved');
  // made on the current copy, or saved over on purpose (no revision), it is saved
  assert.equal((await saveArmy({ ...stale.body.army, description: 'mine' }, stale.body.army.rev)).status, 200);
  assert.equal((await saveArmy({ ...army, description: 'over it' })).status, 200);
  assert.equal(ctx.user.armies[ACC].find((x) => x.id === army.id).description, 'over it');
});

test('an army kept before revisions counts as revision 1', async () => {
  ctx.user.armies[ACC].push({ id: 'old-army', name: 'Old', leader: null, minis: [null, null, null, null, null, null], talents: {},
    description: '', tags: [] });
  assert.equal((await saveArmy({ id: 'old-army', name: 'Old, saved' }, 1)).status, 200);
  assert.equal(ctx.user.armies[ACC].find((x) => x.id === 'old-army').rev, 2);
});

test('the draft has a revision: a save made on an older one is refused with the current draft', async () => {
  const draft = (name) => ({ id: null, name, leader: null, minis: [null, null, null, null, null, null], talents: {}, tags: [] });
  const revBefore = ctx.rev;
  const first = await api('POST', '/api/draft', { account: ACC, draft: draft('A\'s army'), base: 0 });
  assert.deepEqual(first.body, { ok: true, draftRev: 1 });
  assert.equal(ctx.rev, revBefore, 'a draft save draws no window again');
  // window B saves on the revision it had
  const stale = await api('POST', '/api/draft', { account: ACC, draft: draft('B\'s army'), base: 0 });
  assert.deepEqual([stale.status, stale.body.code, stale.body.draft.name, stale.body.draft.draftRev], [409, 'changed', 'A\'s army', 1]);
  // the state says the draft's revision, and is answered whole to a window that has another
  const state = (await api('GET', `/api/state?account=${ACC}`)).body;
  assert.equal(state.draft.draftRev, 1);
  const q = `/api/state?account=${ACC}&rev=${state.rev}&for=${ACC}`;
  assert.equal((await api('GET', `${q}&draft=1`)).body.unchanged, true);
  assert.equal((await api('GET', `${q}&draft=0`)).body.unchanged, undefined);
  // a save with no revision (the page's last save as it closes, from an older page) is taken as before
  assert.equal((await api('POST', '/api/draft', { account: ACC, draft: draft('Closing') })).status, 200);
});

test('a restore is counted, and moves the draft revision, so every window drops its draft', async () => {
  const before = (await api('GET', `/api/state?account=${ACC}`)).body;
  const backup = (await api('GET', '/api/backup')).body;
  assert.equal((await api('POST', '/api/restore', { backup })).status, 200);
  const after = (await api('GET', `/api/state?account=${ACC}`)).body;
  assert.equal(after.restores, before.restores + 1);
  assert.ok(after.draft.draftRev > before.draft.draftRev, 'the restored draft is newer than any a window has');
  const q = `/api/state?account=${ACC}&rev=${after.rev}&for=${ACC}&draft=${after.draft.draftRev}`;
  assert.equal((await api('GET', q)).body.restores, after.restores, 'an unchanged answer says it too');
});
