// The army being edited (the draft) and getting it to the tracker, which keeps it (drafts.json, one per account). A
// change is saved after a short pause, so typing makes one save; a save that fails says so and is tried again a few
// times; the last change goes out as the page closes (and is kept in the window's storage when it could not be
// saved); and an account's draft is saved before another account's is taken up. Each save carries the draft revision
// it was made on: one made on an older draft than the tracker's (another window's) is refused, and this window takes
// up the newer one, as it does at a refresh when it has no change waiting. A restore drops the draft in every window.
// The Army tab draws the draft, and the Armory, the pools, backups and closing the window go through this too.
// The waiting and the sending are handed in (createArmyDraft), so the tests run it without a page or a tracker.
import { BY_SLUG, post, state, store } from './core.js';
import { lostTracker } from './data.js';
import { showDialog } from './dialogs.js';
import { SECOND } from './lib/constants.js';
import { isLeaderMini } from './lib/game-rules.js';
import { requestRedraw } from './redraw.js';
import { ownedUnit } from './units.js';

export const SAVE_AFTER = 400; // ms without a change before the draft is saved
export const RETRY_AFTER = 3 * SECOND; // a save that failed is tried again after this
export const RETRIES = 5; // and that many times, after which it waits for Try again
export const CHANGED_ELSEWHERE = 'This army was changed in another window, so your last change was not kept.';

export const emptyDraft = () => ({ id: null, name: 'New army', leader: null, minis: [null, null, null, null, null, null],
  talents: {}, description: '', tags: [] });

/**
 * A draft and its way to the tracker. Handed in:
 *   send(job)            saves { account, draft, base } with the tracker (`base`: the draft revision it was made on);
 *                        resolves to its answer ({ draftRev }), rejects when that fails (as core.js request does)
 *   later(fn, ms), cancel(id)   a timer, as setTimeout and clearTimeout
 *   keep(draft)          is given each change's copy at once (the page keeps it in its state, so a redraw shows it)
 *   told(status)         is told when status() changes
 * The draft itself is `draft` (changed in place by whoever edits it, then `changed()` is called), and `account` is
 * whose it is. status() is null when all is saved, or { kind, reason }: 'retrying' (a save failed and is tried again),
 * 'failed' (it stopped trying: retry() tries again) or 'changed' (another window's newer draft was taken up).
 */
export function createArmyDraft({ send, later = setTimeout, cancel = clearTimeout, keep = () => {}, told = () => {} }) {
  let draft = null;
  let account = null;
  let rev = 0; // the tracker's draft revision this draft was made on
  let pending = null; // the change not saved yet: { account, draft }
  let timer = null;
  let sending = null; // the save on its way: the next one waits for it, to carry the revision it gives
  let tries = 0; // failed saves in a row
  let status = null;
  let restoresSeen; // the tracker's count of restores, as this draft last saw it
  let taken = 0; // how many times another army was taken up (a save's answer is put only on the army it saved)
  const setStatus = (next) => {
    if (JSON.stringify(next) === JSON.stringify(status)) return;
    status = next;
    told(status);
  };
  /** Takes up the tracker's draft `kept` (another window's, or a restored one) in place of this one. */
  const takeUp = (kept) => {
    taken++;
    draft = kept && Array.isArray(kept.minis) ? { ...emptyDraft(), ...kept } : emptyDraft();
    rev = kept?.draftRev ?? 0;
  };

  /** Saves what is not saved yet now, without the short pause. A save that fails is tried again later. */
  async function flush() {
    cancel(timer);
    while (sending) await sending;
    const job = pending;
    pending = null;
    if (!job) return;
    const base = job.account === account ? rev : job.base;
    let done;
    sending = new Promise((r) => { done = r; });
    try {
      const answer = await send({ ...job, base });
      if (job.account === account && Number.isInteger(answer?.draftRev)) {
        rev = answer.draftRev;
        if (draft) keep({ ...structuredClone(draft), draftRev: rev });
      }
      tries = 0;
      if (!pending) setStatus(null);
    } catch (e) {
      if (e.code === 'changed' && job.account === account && e.answer?.draft) {
        // (another window saved a newer draft: it is taken up, and this change is not kept)
        takeUp(e.answer.draft);
        pending = null;
        keep({ ...structuredClone(draft), draftRev: rev });
        setStatus({ kind: 'changed', reason: CHANGED_ELSEWHERE });
        return;
      }
      pending = pending || { ...job, base }; // (a newer change made meanwhile is the one to save)
      // (one the tracker refused is not tried again; one it did not answer is, a few times)
      if (e.status || ++tries > RETRIES) setStatus({ kind: 'failed', reason: e.message });
      else {
        setStatus({ kind: 'retrying', reason: e.message });
        timer = later(flush, RETRY_AFTER);
      }
    } finally {
      sending = null;
      done();
    }
  }

  /** The draft was changed: a copy of it as it is now is saved after a short pause. */
  function changed() {
    pending = { account, draft: JSON.parse(JSON.stringify(draft)), base: rev };
    keep({ ...pending.draft, draftRev: rev });
    tries = 0;
    setStatus(null);
    cancel(timer);
    timer = later(flush, SAVE_AFTER);
  }

  /** Drops the draft and a save of it still waiting or being tried again. */
  function forget() {
    taken++;
    cancel(timer);
    pending = null;
    draft = null;
    tries = 0;
    setStatus(null);
  }

  return {
    get draft() { return draft; },
    get account() { return account; },
    /** Counts the armies taken up: the same number before and after a wait means the draft is the same army. */
    get taken() { return taken; },
    flush,
    changed,
    status: () => status,
    /** Try again, after the tries stopped. */
    retry() {
      tries = 0;
      return flush();
    },
    /**
     * Makes the draft the one of `forAccount`: when there is none, or it is another account's, that account's last
     * change is saved first and the draft is the one the tracker kept for this account (`kept`), or an empty one.
     */
    use(forAccount, kept) {
      if (draft && account === forAccount) return;
      if (pending && pending.account !== forAccount) flush();
      takeUp(kept);
      account = forAccount;
    },
    /**
     * What the tracker has, at each refresh: its draft for `forAccount` and its count of restores. A restore drops
     * this draft (it is taken up again from what the tracker has then); a newer draft (another window's) is taken up
     * when this one has no change waiting. Returns whether the draft changed, so the Army tab is drawn again.
     */
    adopt(forAccount, kept, restores) {
      const restored = restoresSeen !== undefined && restores !== undefined && restores !== restoresSeen;
      if (restores !== undefined) restoresSeen = restores;
      if (restored) {
        forget();
        return true;
      }
      if (!draft || account !== forAccount || pending || sending || !((kept?.draftRev ?? 0) > rev)) return false;
      takeUp(kept);
      return true;
    },
    /** Replaces the draft and saves it (a change made on the board: the same army). */
    set(next) {
      draft = next;
      changed();
    },
    /** Puts another army in the draft's place and saves it (New, an imported code). */
    replace(next) {
      taken++;
      draft = next;
      changed();
    },
    /** A saved army is taken up for editing: the draft becomes a copy of it, for `forAccount`. */
    open(forAccount, saved) {
      taken++;
      draft = { ...emptyDraft(), ...structuredClone(saved) };
      account = forAccount;
      changed();
    },
    /** A saved army was changed elsewhere (the Armory): a draft that edits it follows. */
    follow(id, change) {
      if (draft?.id !== id) return;
      Object.assign(draft, change);
      changed();
    },
    /** A saved army is gone: a draft that edited it becomes a new army. */
    detach(id) {
      if (draft?.id !== id) return;
      draft = { ...draft, id: null };
      changed();
    },
    /**
     * The draft is dropped (after a restore: it is taken up again from what the tracker has then), and so is a save of
     * it still waiting or being tried again: it would put the draft from before the restore back.
     */
    forget,
    /** The change not saved yet, with the revision it is made on, for a last save as the page closes, or null. */
    unsaved: () => pending && { ...pending, base: pending.account === account ? rev : pending.base },
  };
}

// What the Army tab does when the draft's status changes (army.js draws it).
let onStatus = () => {};
export const onDraftStatus = (fn) => { onStatus = fn; };

// The page's own draft
export const armyDraft = createArmyDraft({
  send: (job) => post('/api/draft', job),
  keep: (copy) => { state.draft = copy; },
  told: (s) => onStatus(s),
});

// Where a draft that could not be saved as the window closed is kept, for the next start.
export const UNSAVED_ARMY = 'unsavedArmy';

/**
 * Sends the last change when the page closes (a save still waiting would not be made any more). When it could not be
 * saved (its saves failed, or the window lost its tracker), it is also kept in the window's storage, and offered back
 * at the next start (offerUnsavedArmy).
 */
export function saveAsPageCloses(page = window, sender = navigator, storage = store, draft = armyDraft) {
  page.addEventListener('pagehide', () => {
    const job = draft.unsaved();
    if (!job) return;
    sender.sendBeacon?.('/api/draft', new Blob([JSON.stringify(job)], { type: 'application/json' }));
    if (draft.status() || lostTracker()) storage.set(UNSAVED_ARMY, { account: job.account, draft: job.draft });
  });
}

// (what makes two drafts the same army, for the offer below)
const ARMY_FIELDS = ['id', 'name', 'leader', 'minis', 'talents', 'description', 'tags'];
const sameArmy = (a, b) => ARMY_FIELDS.every((k) => JSON.stringify(a?.[k] ?? null) === JSON.stringify(b?.[k] ?? null));

let offering = false;
/**
 * At the start, a draft kept as the window closed (saveAsPageCloses) is offered back once the state of its account is
 * there: taken up and saved, or dropped. One that is the tracker's draft already is dropped without a question.
 */
export async function offerUnsavedArmy({ storage = store, armyDraft: draft = armyDraft, ask = showDialog,
  redrawn = requestRedraw } = {}) {
  const kept = storage.get(UNSAVED_ARMY, null);
  if (offering || !kept?.draft || !state?.account || kept.account !== state.account) return;
  if (sameArmy(kept.draft, state.draft)) {
    storage.set(UNSAVED_ARMY, null);
    return;
  }
  offering = true;
  try {
    const take = await ask({ title: 'Take up the unsaved army?',
      message: 'The army you were building was not saved when the window closed. Take it up again?',
      buttons: [{ label: 'Drop it', value: false }, { label: 'Take it up', value: true, primary: true }] });
    storage.set(UNSAVED_ARMY, null);
    if (!take) return;
    draft.use(state.account, state.draft);
    draft.set({ ...emptyDraft(), ...kept.draft });
    redrawn();
  } finally {
    offering = false;
  }
}

// The army builder: the draft being edited and the state of its pickers and pop-ups.
export const builder = {
  get draft() { return armyDraft.draft; },
  nameText: '', codeMsg: null, codeText: '', talentPop: null, poolTraitOpen: null, poolTraitQ: {}, pools: null,
};

/**
 * An army's leader for its board: the player's unit, or for a leader the account doesn't own (an imported army) a
 * stand-in with the slots every such leader has. Nothing for an empty leader slot.
 */
export const boardLeader = (slug) => ownedUnit(slug)
  || (isLeaderMini(BY_SLUG.get(slug)) ? { id: null, slug, army: null, unowned: true } : null);
/** The draft's leader, as boardLeader gives it. */
export const draftLeader = () => boardLeader(builder.draft.leader);
