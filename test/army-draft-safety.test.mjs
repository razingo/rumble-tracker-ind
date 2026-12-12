// The Army draft never quietly loses work (web/scripts/army-draft.js): a save that fails says so and stops after a few
// tries, a save made from an older draft than the tracker's is refused and the window follows the newer one, another
// window's newer draft is taken up, a restore drops the draft, and a draft not saved as the window closes is kept in
// the window's own storage and offered back. The timer, the sending and the storage are stood in for.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createArmyDraft, emptyDraft, SAVE_AFTER, RETRY_AFTER, RETRIES, saveAsPageCloses, UNSAVED_ARMY,
  offerUnsavedArmy } from '../web/scripts/army-draft.js';
import { setState } from '../web/scripts/core.js';

const A = 'a'.repeat(32);
/** A failure as the page's requests give it: `status` when the tracker answered. */
const failure = (message, more = {}) => Object.assign(new Error(message), more);

/**
 * A draft with a clock of its own. `reply(job)` answers each save (throws to fail it); `sent` is every save asked for,
 * `told` each status the draft gave the page.
 */
function draftWith(reply = (job) => ({ ok: true, draftRev: (job.base ?? 0) + 1 })) {
  const at = { t: 0, timers: new Map(), next: 1, sent: [], told: [], kept: [], reply };
  const draft = createArmyDraft({
    send: async (job) => {
      at.sent.push(structuredClone(job));
      return at.reply(job);
    },
    later: (fn, ms) => { at.timers.set(at.next, { fn, due: at.t + ms }); return at.next++; },
    cancel: (id) => at.timers.delete(id),
    keep: (copy) => at.kept.push(copy),
    told: (s) => at.told.push(s && { ...s }),
  });
  const pass = async (ms) => {
    at.t += ms;
    for (const [id, timer] of [...at.timers]) {
      if (timer.due <= at.t) { at.timers.delete(id); await timer.fn(); }
    }
  };
  return { draft, at, pass };
}
const edit = (draft, name) => {
  draft.draft.name = name;
  draft.changed();
};

test('a save that keeps failing says so while it is tried again, and stops after a few tries', async () => {
  const { draft, at, pass } = draftWith(() => {
    throw failure('The tracker has stopped. Start RumbleTracker.exe again.', { lost: true });
  });
  draft.use(A, null);
  edit(draft, 'Mine');
  await pass(SAVE_AFTER);
  assert.deepEqual(draft.status(), { kind: 'retrying', reason: 'The tracker has stopped. Start RumbleTracker.exe again.' });
  for (let i = 0; i < RETRIES + 3; i++) await pass(RETRY_AFTER);
  assert.equal(RETRIES, 5);
  assert.equal(at.sent.length, 1 + RETRIES, 'the first try and five more');
  assert.equal(draft.status().kind, 'failed');
  assert.equal(draft.unsaved().draft.name, 'Mine', 'it is still there to save');
  // Try again: one more save, which works now
  at.reply = (job) => ({ ok: true, draftRev: 1 + (job.base ?? 0) });
  await draft.retry();
  assert.equal(at.sent.length, 2 + RETRIES);
  assert.deepEqual([draft.status(), draft.unsaved()], [null, null]);
  assert.equal(at.told.at(-1), null, 'the page was told it is saved');
});

test('a save the tracker refuses is not tried again', async () => {
  const { draft, at, pass } = draftWith(() => { throw failure('The tracker could not save this.', { status: 400 }); });
  draft.use(A, null);
  edit(draft, 'Mine');
  await pass(SAVE_AFTER);
  await pass(10 * RETRY_AFTER);
  assert.equal(at.sent.length, 1);
  assert.deepEqual(draft.status(), { kind: 'failed', reason: 'The tracker could not save this.' });
  // a new change is a new try
  edit(draft, 'Mine again');
  assert.equal(draft.status(), null);
});

test('each save carries the draft revision the last one gave, and a second waits for the first', async () => {
  let let1;
  const first = new Promise((r) => { let1 = r; });
  const { draft, at, pass } = draftWith(async (job) => {
    if (at.sent.length === 1) await first;
    return { ok: true, draftRev: job.base + 1 };
  });
  draft.use(A, { ...emptyDraft(), draftRev: 4 });
  edit(draft, 'One');
  const one = pass(SAVE_AFTER); // (the first save is on its way, and waits)
  await new Promise((r) => { setImmediate(r); });
  edit(draft, 'Two');
  const two = pass(SAVE_AFTER);
  await new Promise((r) => { setImmediate(r); });
  assert.equal(at.sent.length, 1, 'the second waits for the first');
  let1();
  await Promise.all([one, two]);
  assert.deepEqual(at.sent.map((j) => [j.draft.name, j.base]), [['One', 4], ['Two', 5]]);
  assert.equal(at.kept.at(-1).draftRev, 6, 'the page knows the revision it has');
});

test('a save from an older draft than the tracker\'s is refused, and the window takes up the newer one', async () => {
  const theirs = { ...emptyDraft(), name: 'Built in the other window', leader: 'thrall', draftRev: 9 };
  const { draft, at, pass } = draftWith(() => {
    throw failure('changed meanwhile', { status: 409, code: 'changed', answer: { draft: theirs } });
  });
  draft.use(A, { ...emptyDraft(), draftRev: 3 });
  edit(draft, 'Mine');
  await pass(SAVE_AFTER);
  assert.deepEqual([draft.draft.name, draft.draft.leader, draft.unsaved()], ['Built in the other window', 'thrall', null]);
  assert.deepEqual(draft.status(), { kind: 'changed',
    reason: 'This army was changed in another window, so your last change was not kept.' });
  assert.equal(at.kept.at(-1).name, 'Built in the other window', 'the page shows it');
  // the next change is made on it
  at.reply = (job) => ({ ok: true, draftRev: job.base + 1 });
  edit(draft, 'Mine on theirs');
  await pass(SAVE_AFTER);
  assert.equal(at.sent.at(-1).base, 9);
});

test('another window\'s newer draft is taken up when this one has no change waiting, and a restore drops the draft', async () => {
  const { draft, pass } = draftWith();
  draft.use(A, { ...emptyDraft(), name: 'Old', draftRev: 2 });
  assert.equal(draft.adopt(A, { ...emptyDraft(), name: 'Old', draftRev: 2 }, 0), false, 'the same revision: nothing to do');
  assert.equal(draft.adopt(A, { ...emptyDraft(), name: 'Newer', draftRev: 3 }, 0), true);
  assert.equal(draft.draft.name, 'Newer');
  // with a change of its own waiting, it keeps it (its save is then refused if it was made on an older draft)
  edit(draft, 'Mine');
  assert.equal(draft.adopt(A, { ...emptyDraft(), name: 'Newest', draftRev: 7 }, 0), false);
  assert.equal(draft.draft.name, 'Mine');
  // a restore elsewhere: the draft and the save waiting for it are dropped
  assert.equal(draft.adopt(A, { ...emptyDraft(), name: 'Restored', draftRev: 8 }, 1), true);
  assert.deepEqual([draft.draft, draft.unsaved()], [null, null]);
  draft.use(A, { ...emptyDraft(), name: 'Restored', draftRev: 8 });
  await pass(10 * SAVE_AFTER);
  assert.equal(draft.draft.name, 'Restored');
});

/** A window and storage stood in for. */
function closingPage() {
  const listeners = {}, beacons = [], kept = new Map();
  return {
    page: { addEventListener: (name, fn) => { listeners[name] = fn; } },
    sender: { sendBeacon: (url, blob) => { beacons.push(url); return true; } },
    storage: { get: (k, d) => (kept.has(k) ? kept.get(k) : d), set: (k, v) => kept.set(k, v) },
    close: () => listeners.pagehide(), beacons, kept,
  };
}

test('a draft not saved as the window closes is sent, and kept in the window\'s storage', async () => {
  const { draft, pass } = draftWith(() => { throw failure('The tracker isn\'t responding.', { lost: true }); });
  const w = closingPage();
  saveAsPageCloses(w.page, w.sender, w.storage, draft);
  draft.use(A, null);
  edit(draft, 'Unsaved');
  await pass(SAVE_AFTER);
  w.close();
  assert.deepEqual(w.beacons, ['/api/draft']);
  assert.equal(w.kept.get(UNSAVED_ARMY).draft.name, 'Unsaved');
  assert.equal(w.kept.get(UNSAVED_ARMY).account, A);
});

test('a draft only waiting out the short pause as the window closes is sent, and not kept', () => {
  const { draft } = draftWith();
  const w = closingPage();
  saveAsPageCloses(w.page, w.sender, w.storage, draft);
  draft.use(A, null);
  edit(draft, 'Quick');
  w.close();
  assert.deepEqual([w.beacons.length, w.kept.has(UNSAVED_ARMY)], [1, false]);
});

test('a draft kept as the window closed is offered back at the next start, and gone whatever the answer', async () => {
  const { draft, at, pass } = draftWith();
  const w = closingPage();
  const unsaved = { ...emptyDraft(), name: 'Unsaved', leader: 'thrall' };
  setState({ account: A, draft: { ...emptyDraft(), name: 'Tracker\'s', draftRev: 2 } });
  w.storage.set(UNSAVED_ARMY, { account: A, draft: unsaved });
  const asked = [];
  await offerUnsavedArmy({ storage: w.storage, armyDraft: draft, redrawn: () => {}, ask: async (q) => { asked.push(q); return true; } });
  assert.deepEqual(asked, [{ title: 'Take up the unsaved army?',
    message: 'The army you were building was not saved when the window closed. Take it up again?',
    buttons: [{ label: 'Drop it', value: false }, { label: 'Take it up', value: true, primary: true }] }]);
  assert.equal(w.storage.get(UNSAVED_ARMY, null), null);
  assert.equal(draft.draft.name, 'Unsaved');
  await pass(SAVE_AFTER);
  assert.deepEqual([at.sent.at(-1).draft.name, at.sent.at(-1).base], ['Unsaved', 2], 'saved over the tracker\'s draft');
  // dropped: the tracker's stays; and one that is the tracker's draft already is not asked about
  w.storage.set(UNSAVED_ARMY, { account: A, draft: unsaved });
  await offerUnsavedArmy({ storage: w.storage, armyDraft: draft, redrawn: () => {}, ask: async () => false });
  assert.equal(w.storage.get(UNSAVED_ARMY, null), null);
  setState({ account: A, draft: { ...unsaved, draftRev: 5 } });
  w.storage.set(UNSAVED_ARMY, { account: A, draft: unsaved });
  await offerUnsavedArmy({ storage: w.storage, armyDraft: draft, redrawn: () => {}, ask: async () => assert.fail('not asked') });
  assert.equal(w.storage.get(UNSAVED_ARMY, null), null);
  // another account's waits for that account
  w.storage.set(UNSAVED_ARMY, { account: 'b'.repeat(32), draft: unsaved });
  await offerUnsavedArmy({ storage: w.storage, armyDraft: draft, redrawn: () => {}, ask: async () => assert.fail('not asked') });
  assert.notEqual(w.storage.get(UNSAVED_ARMY, null), null);
});
