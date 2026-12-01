// The army being edited (the draft) and getting it to the tracker, which keeps it (drafts.json, one per account). A
// change is saved after a short pause, so typing makes one save; a save that fails is tried again; the last change
// goes out as the page closes; and an account's draft is saved before another account's is taken up. The Army tab
// draws the draft, and the Armory, the pools, backups and closing the window go through this too.
// The waiting and the sending are handed in (createArmyDraft), so the tests run it without a page or a tracker.
import { BY_SLUG, post, state } from './core.js';
import { SECOND } from './lib/constants.js';
import { isLeaderMini } from './lib/game-rules.js';
import { ownedUnit } from './units.js';

export const SAVE_AFTER = 400; // ms without a change before the draft is saved
export const RETRY_AFTER = 3 * SECOND; // a save that failed is tried again after this

export const emptyDraft = () => ({ id: null, name: 'New army', leader: null, minis: [null, null, null, null, null, null],
  talents: {}, description: '', tags: [] });

/**
 * A draft and its way to the tracker. Handed in:
 *   send(job)            saves { account, draft } with the tracker; rejects when that fails
 *   later(fn, ms), cancel(id)   a timer, as setTimeout and clearTimeout
 *   keep(draft)          is given each change's copy at once (the page keeps it in its state, so a redraw shows it)
 * The draft itself is `draft` (changed in place by whoever edits it, then `changed()` is called), and `account` is
 * whose it is.
 */
export function createArmyDraft({ send, later = setTimeout, cancel = clearTimeout, keep = () => {} }) {
  let draft = null;
  let account = null;
  let pending = null; // the change not saved yet: { account, draft }
  let timer = null;

  /** Saves what is not saved yet now, without the short pause. A save that fails is tried again later. */
  async function flush() {
    cancel(timer);
    const job = pending;
    pending = null;
    if (!job) return;
    try {
      await send(job);
    } catch {
      pending = pending || job; // (a newer change made meanwhile is the one to save)
      timer = later(flush, RETRY_AFTER);
    }
  }

  /** The draft was changed: a copy of it as it is now is saved after a short pause. */
  function changed() {
    pending = { account, draft: JSON.parse(JSON.stringify(draft)) };
    keep(pending.draft);
    cancel(timer);
    timer = later(flush, SAVE_AFTER);
  }

  return {
    get draft() { return draft; },
    get account() { return account; },
    flush,
    changed,
    /**
     * Makes the draft the one of `forAccount`: when there is none, or it is another account's, that account's last
     * change is saved first and the draft is the one the tracker kept for this account (`kept`), or an empty one.
     */
    use(forAccount, kept) {
      if (draft && account === forAccount) return;
      if (pending && pending.account !== forAccount) flush();
      draft = kept && Array.isArray(kept.minis) ? { ...emptyDraft(), ...kept } : emptyDraft();
      account = forAccount;
    },
    /** Replaces the draft and saves it. */
    set(next) {
      draft = next;
      changed();
    },
    /** A saved army is taken up for editing: the draft becomes a copy of it, for `forAccount`. */
    open(forAccount, saved) {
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
    forget() {
      cancel(timer);
      pending = null;
      draft = null;
    },
    /** The change not saved yet, for a last save as the page closes, or null. */
    unsaved: () => pending,
  };
}

// The page's own draft
export const armyDraft = createArmyDraft({
  send: (job) => post('/api/draft', job),
  keep: (copy) => { state.draft = copy; },
});

/** Sends the last change when the page closes (a save still waiting would not be made any more). */
export function saveAsPageCloses(page = window, sender = navigator) {
  page.addEventListener('pagehide', () => {
    const job = armyDraft.unsaved();
    if (job) sender.sendBeacon?.('/api/draft', new Blob([JSON.stringify(job)], { type: 'application/json' }));
  });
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
