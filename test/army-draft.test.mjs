// The army being edited and its way to the tracker (web/scripts/army-draft.js), with the timer and the sending stood
// in for; and what the builder works out (web/scripts/lib/army.js). No page, no tracker.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createArmyDraft, emptyDraft, SAVE_AFTER, RETRY_AFTER } from '../web/scripts/army-draft.js';
import { slotFromPool, withMiniIn, armyTotals, nameToSave } from '../web/scripts/lib/army.js';

/** A draft with a clock of its own: `pass(ms)` lets time go by, `sent` is what reached the tracker, in order. */
function draftWith({ failing = 0 } = {}) {
  const at = { t: 0, timers: new Map(), next: 1, failing, sent: [], kept: [] };
  const draft = createArmyDraft({
    send: async (job) => {
      if (at.failing > 0) { at.failing--; throw new Error('The tracker does not answer.'); }
      at.sent.push(structuredClone(job));
    },
    later: (fn, ms) => { at.timers.set(at.next, { fn, due: at.t + ms }); return at.next++; },
    cancel: (id) => at.timers.delete(id),
    keep: (copy) => at.kept.push(copy),
  });
  const pass = async (ms) => {
    at.t += ms;
    for (const [id, timer] of [...at.timers]) {
      if (timer.due <= at.t) { at.timers.delete(id); await timer.fn(); }
    }
  };
  return { draft, at, pass };
}
const A = 'a'.repeat(32), B = 'b'.repeat(32);

test('a change is saved after a short pause, and several changes in a row are one save', async () => {
  const { draft, at, pass } = draftWith();
  draft.use(A, null);
  assert.deepEqual(draft.draft, emptyDraft(), 'an account without a draft starts an empty one');
  draft.draft.leader = 'tirion';
  draft.changed();
  await pass(SAVE_AFTER - 1);
  assert.deepEqual(at.sent, [], 'not yet');
  draft.draft.minis[0] = 'footmen';
  draft.changed();
  await pass(SAVE_AFTER - 1);
  assert.deepEqual(at.sent, [], 'the pause starts again with each change');
  await pass(1);
  assert.deepEqual(at.sent.map((job) => [job.account, job.draft.leader, job.draft.minis[0]]), [[A, 'tirion', 'footmen']]);
  await pass(10 * SAVE_AFTER);
  assert.equal(at.sent.length, 1, 'nothing more without a change');
  // what is saved is the draft as it was at the change: editing on does not reach into it
  draft.changed();
  draft.draft.name = 'Changed after';
  await pass(SAVE_AFTER);
  assert.equal(at.sent[1].draft.name, 'New army');
  // the page is given each change at once, to keep it in what it shows
  assert.equal(at.kept.length, 3);
  assert.equal(at.kept[1].minis[0], 'footmen');
});

test('a save that fails is tried again, with the newest change', async () => {
  const { draft, at, pass } = draftWith({ failing: 2 });
  draft.use(A, null);
  draft.draft.name = 'First';
  draft.changed();
  await pass(SAVE_AFTER);
  assert.deepEqual(at.sent, [], 'the save failed');
  assert.equal(draft.unsaved().draft.name, 'First', 'it is still to save');
  await pass(RETRY_AFTER - 1);
  assert.deepEqual(at.sent, []);
  await pass(1);
  assert.deepEqual(at.sent, [], 'the second try failed too');
  // a change made while a failed save waits is the one that goes out
  draft.draft.name = 'Second';
  draft.changed();
  await pass(SAVE_AFTER);
  assert.deepEqual(at.sent.map((job) => job.draft.name), ['Second']);
  assert.equal(draft.unsaved(), null);
  await pass(10 * RETRY_AFTER);
  assert.equal(at.sent.length, 1, 'the older change is not sent after the newer one');
});

test('the draft can be saved at once, and what is not saved yet is there for the page\'s last moment', async () => {
  const { draft, at, pass } = draftWith();
  draft.use(A, null);
  assert.equal(draft.unsaved(), null);
  await draft.flush();
  assert.deepEqual(at.sent, [], 'nothing to save');
  draft.draft.name = 'Closing';
  draft.changed();
  assert.deepEqual([draft.unsaved().account, draft.unsaved().draft.name], [A, 'Closing'], 'what a closing page still sends');
  await draft.flush(); // (as before the window closes)
  assert.deepEqual(at.sent.map((job) => job.draft.name), ['Closing']);
  assert.equal(draft.unsaved(), null);
  await pass(SAVE_AFTER);
  assert.equal(at.sent.length, 1, 'the pause it was waiting out is over with it');
});

test('another account\'s draft is taken up only after the last change of the one before is saved', async () => {
  const { draft, at, pass } = draftWith();
  draft.use(A, { name: 'Mine', minis: ['x', null, null, null, null, null] });
  assert.deepEqual([draft.account, draft.draft.name, draft.draft.minis[0], draft.draft.tags], [A, 'Mine', 'x', []],
    'what the tracker kept, with what it lacks filled in');
  draft.draft.name = 'Mine, edited';
  draft.changed();
  draft.use(B, { name: 'Other', minis: [null, null, null, null, null, null] });
  await pass(0);
  assert.deepEqual(at.sent.map((job) => [job.account, job.draft.name]), [[A, 'Mine, edited']], 'saved under its own account');
  assert.deepEqual([draft.account, draft.draft.name], [B, 'Other']);
  // the same account again keeps the draft that is being edited, whatever the tracker's copy says
  draft.draft.name = 'Other, edited';
  draft.use(B, { name: 'Stale', minis: [] });
  assert.equal(draft.draft.name, 'Other, edited');
  // a kept draft that is no draft (no board) is not taken
  draft.use(A, { name: 'Broken' });
  assert.deepEqual(draft.draft, emptyDraft());
});

test('a saved army is taken up, followed, and let go of', async () => {
  const { draft, at, pass } = draftWith();
  draft.use(A, null);
  const saved = { id: 's1', name: 'Saved', leader: 'tirion', minis: ['a', 'b', null, null, null, null], talents: { a: 1 }, tags: ['pvp'] };
  draft.open(A, saved);
  draft.draft.minis[0] = 'changed';
  assert.equal(saved.minis[0], 'a', 'the draft is a copy');
  await pass(SAVE_AFTER);
  assert.equal(at.sent.at(-1).draft.id, 's1', 'taking it up is saved');
  // the Armory renames it: a draft that edits it follows, another one does not
  draft.follow('s1', { name: 'Renamed', tags: [] });
  draft.follow('other', { name: 'Not mine' });
  assert.deepEqual([draft.draft.name, draft.draft.tags], ['Renamed', []]);
  // the saved army is deleted: the draft becomes a new army, and that is saved
  draft.detach('other');
  assert.equal(draft.draft.id, 's1');
  draft.detach('s1');
  assert.equal(draft.draft.id, null);
  await pass(SAVE_AFTER);
  assert.deepEqual([at.sent.at(-1).draft.id, at.sent.at(-1).draft.name], [null, 'Renamed']);
  // replaced whole, and dropped after a restore (it is then taken up again from what the tracker has)
  draft.set({ ...emptyDraft(), name: 'Imported' });
  await pass(SAVE_AFTER);
  assert.equal(at.sent.at(-1).draft.name, 'Imported');
  draft.forget();
  assert.equal(draft.draft, null);
  draft.use(A, { name: 'Restored', minis: [null, null, null, null, null, null] });
  assert.equal(draft.draft.name, 'Restored');
});

test('a mini from the pool goes to a slot that matches it, then a Wildcard slot, then any empty one', () => {
  const board = ['a', null, 'c', null, null, 'f'];
  assert.deepEqual(slotFromPool(board, 'x', [1, 4], [1, 2, 4]), { place: 4 }, 'the first matching slot that is empty');
  assert.deepEqual(slotFromPool(board, 'x', [1, 3], [1, 2, 3]), { place: 2 }, 'no matching slot is empty: a Wildcard one');
  assert.deepEqual(slotFromPool(board, 'x', [1], [1, 3]), { place: 2 }, 'neither: the first empty slot');
  assert.deepEqual(slotFromPool(board, 'x', [], []), { place: 2 }, 'no leader to match');
  assert.deepEqual(slotFromPool(board, 'c', [2, 4], [2, 4]), { clear: 3 }, 'a mini on the board is taken off');
  assert.deepEqual(slotFromPool(['a', 'b', 'c', 'd', 'e', 'f'], 'x', [1], [1]), { full: true });
  // put in a slot: what was there goes, and a mini already on the board changes places with it
  assert.deepEqual(withMiniIn(board, 'x', 2), ['a', 'x', 'c', null, null, 'f']);
  assert.deepEqual(withMiniIn(board, 'x', 1), ['x', null, 'c', null, null, 'f']);
  assert.deepEqual(withMiniIn(board, 'c', 1), ['c', null, 'a', null, null, 'f']);
  assert.deepEqual(withMiniIn(board, 'f', 2), ['a', 'f', 'c', null, null, null]);
  assert.deepEqual(board, ['a', null, 'c', null, null, 'f'], 'the board handed in is left as it was');
});

test('an army\'s totals count the minis it holds, and its name when saved is the one typed', () => {
  const mini = (name, cost) => ({ name, cost });
  const slots = [
    { slug: 'tirion', m: mini('Tirion', 4), u: { id: 1 }, level: 12 }, { slug: 'footmen', m: mini('Footmen', 2), u: { id: 2 }, level: 9 },
    { slug: 'drake', m: mini('Drake', 3), u: null, level: null }, { slug: 'from-a-later-patch', m: null, u: null, level: null },
    { slug: null, m: null, u: null, level: null },
  ];
  assert.deepEqual(armyTotals(slots), { avgLevel: '10.5', avgCost: '3.0', missing: ['Drake'], unknown: 1 });
  assert.deepEqual(armyTotals([]), { avgLevel: '-', avgCost: '-', missing: [], unknown: 0 });
  assert.equal(armyTotals([slots[2]]).avgLevel, '-', 'no level is known of a mini the account does not own');
  const name = (o) => nameToSave({ replacing: false, draftName: 'New army', leaderName: 'Tirion', saved: 2, ...o });
  assert.equal(name({ typed: '  My army  ' }), 'My army');
  assert.equal(name({ typed: '' }), 'Tirion army 3');
  assert.equal(name({ typed: undefined, leaderName: null }), 'Army 3');
  assert.equal(name({ typed: ' ', replacing: true, draftName: 'Kept name' }), 'Kept name', 'saved over itself, it keeps its name');
});

test('a move on the board: what it does, and when it is refused, the same for a click and a drag', async () => {
  const { moveRefused, boardAfter, NO_LEADER, ARMY_FULL } = await import('../web/scripts/lib/army.js');
  const empty = { leader: null, minis: [null, null, null, null, null, null] };
  const led = { leader: 'tirion', minis: ['a', null, 'c', null, null, null] };
  // a leader may always be set, and taken off
  assert.deepEqual(boardAfter(empty, { setLeader: 'jaina' }), { ...empty, leader: 'jaina' });
  assert.deepEqual(boardAfter(led, { takeOffLeader: true }).leader, null);
  // with no leader, a mini goes nowhere, whether picked in the pool or dropped on a slot
  for (const m of [{ place: 'x', slot: 2 }, { fromPool: 'x', fits: [], wild: [] }]) {
    assert.equal(moveRefused(empty, m), NO_LEADER, JSON.stringify(m));
    assert.equal(boardAfter(empty, m), empty, 'the board stays as it was');
  }
  // with a leader: picked in the pool, a mini takes a matching slot, then any empty one
  assert.deepEqual(boardAfter(led, { fromPool: 'x', fits: [4], wild: [] }).minis, ['a', null, 'c', 'x', null, null]);
  assert.deepEqual(boardAfter(led, { fromPool: 'x', fits: [], wild: [] }).minis, ['a', 'x', 'c', null, null, null]);
  // one on the board already comes off when picked again (no leader needed for that)
  assert.deepEqual(boardAfter({ ...led, leader: null }, { fromPool: 'c', fits: [], wild: [] }).minis, ['a', null, null, null, null, null]);
  // dropped on a slot: it goes there, and one already on the board changes places
  assert.deepEqual(boardAfter(led, { place: 'x', slot: 1 }).minis, ['x', null, 'c', null, null, null]);
  assert.deepEqual(boardAfter(led, { place: 'c', slot: 1 }).minis, ['c', null, 'a', null, null, null]);
  assert.equal(moveRefused(led, { place: 'x', slot: 0 }), 'That slot can\'t take a mini.');
  // a full board takes no more from the pool
  const full = { leader: 'tirion', minis: ['a', 'b', 'c', 'd', 'e', 'f'] };
  assert.equal(moveRefused(full, { fromPool: 'x', fits: [1], wild: [] }), ARMY_FULL);
  // slots change places, and a slot is emptied
  assert.deepEqual(boardAfter(led, { swap: [1, 3] }).minis, ['c', null, 'a', null, null, null]);
  assert.ok(moveRefused(led, { swap: [1, 1] }) && moveRefused(led, { swap: [0, 2] }));
  assert.deepEqual(boardAfter(led, { takeOff: 3 }).minis, ['a', null, null, null, null, null]);
  // the board handed in is left as it was
  assert.deepEqual(led, { leader: 'tirion', minis: ['a', null, 'c', null, null, null] });
});

test('a restore drops a save of the draft still waiting, so the draft from before it doesn\'t come back', async () => {
  const { draft, at, pass } = draftWith({ failing: 5 });
  draft.use(A, null);
  draft.draft.leader = 'tirion';
  draft.changed();
  await pass(SAVE_AFTER); // (it fails, and is to be tried again)
  assert.ok(draft.unsaved());
  draft.forget(); // (a backup was restored)
  at.failing = 0;
  await pass(RETRY_AFTER * 3);
  assert.deepEqual(at.sent, [], 'nothing sent after the restore');
  assert.equal(draft.unsaved(), null);
});
