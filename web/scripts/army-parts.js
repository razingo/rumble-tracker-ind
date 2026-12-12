// What the Army and Armory tabs draw and do the same way: an army's name, description and tag fields, its totals, the
// note on minis the game data lacks, and saving, opening and deleting a saved army. They sit here so neither tab has
// to import the other.
import { armyDraft, builder, boardLeader } from './army-draft.js';
import { BY_SLUG, state } from './core.js';
import { save } from './data.js';
import { confirmDialog } from './dialogs.js';
import { armyTotals } from './lib/army.js';
import { esc, NOT_IN_DATA, ARENT_IN_DATA } from './lib/format.js';
import { LIMITS } from './lib/limits.js';
import { ownedUnit, levelInSlot, talentIndex } from './units.js';

// The name, description and tag fields of an army, the same on the Army and Armory tabs. `attrs` are the field's own
// attributes (id, cls for its classes, data-*).
const attributes = ({ cls, ...rest }) => [cls ? `class="${cls}"` : '',
  ...Object.entries(rest).map(([k, v]) => `${k}="${esc(v)}"`)].filter(Boolean).join(' ');

export const nameField = (attrs, value, placeholder = 'Name this army') =>
  `<input ${attributes(attrs)} value="${esc(value || '')}" maxlength="${LIMITS.armyName}"
    placeholder="${esc(placeholder)}" aria-label="Army name">`;

export const descriptionField = (attrs, description,
  placeholder = 'Description (optional). When to use it, what it counters.') =>
  `<textarea ${attributes(attrs)} rows="1" maxlength="${LIMITS.description}"
    placeholder="${esc(placeholder)}"
    aria-label="Army description">${esc(description || '')}</textarea>`;

/**
 * Tag chips with remove buttons (`removeAttr` is the buttons' data attribute) and an input for new tags. With
 * `suggestions` it brings its own suggestion list; without, `listId` names one already on the page.
 */
export function tagEditor(tags, { attrs, removeAttr, listId, suggestions, cls = '',
  placeholder = 'Tags (optional). Press Enter after each.' }) {
  const chips = tags.map((t) => `<span class="tag-chip">${esc(t)}<button ${removeAttr}="${esc(t)}"
    aria-label="Remove tag ${esc(t)}" title="Remove tag ${esc(t)}">✕</button></span>`).join('');
  const list = suggestions
    ? `<datalist id="${listId}">${suggestions.filter((t) => !tags.some((x) =>
      x.toLowerCase() === t.toLowerCase())).map((t) => `<option value="${esc(t)}">`).join('')}</datalist>`
    : '';
  return `<div class="tag-editor${cls ? ` ${cls}` : ''}" role="group" aria-label="Tags">${chips}
    <input ${attributes(attrs)} list="${listId}" maxlength="${LIMITS.tag}"
      placeholder="${esc(tags.length ? 'Add a tag' : placeholder)}">
    ${list}
  </div>`;
}

/**
 * An army's slots (the leader first), each with its mini, the player's unit, the level it plays at there and its
 * talent; and the average level and cost, and the minis the account doesn't own.
 */
export function armyStats(army) {
  const leader = boardLeader(army.leader);
  const slots = [army.leader, ...army.minis].map((slug, i) => {
    const m = slug ? BY_SLUG.get(slug) : null;
    const u = slug ? ownedUnit(slug) : null;
    const lv = leader ? levelInSlot(u, leader, i) : { level: u && !u.synthetic ? u.level : null, match: false, bonus: 0 };
    const ti = talentIndex(army, m, u);
    return { slug, m, u, lv, level: lv.level, bonus: lv.bonus || 0, ti, talent: m && ti != null ? m.talents[ti] : null };
  });
  return { slots, ...armyTotals(slots) };
}

/** What is said of an army's minis that the game data doesn't list yet. */
export const unknownNote = (count) => `${count === 1 ? `One mini of this army ${NOT_IN_DATA}`
  : `${count} minis of this army ${ARENT_IN_DATA}`} `
  + `(likely from a game patch it hasn't read). ${count === 1 ? 'It stays' : 'They stay'} in the army.`;

/**
 * Saves one army: a new one, or over the saved army with its ID; resolves to the army as the tracker keeps it. `base`
 * is the revision the army was opened at: when it was changed since (another window), this rejects with `code`
 * 'changed' and `answer.army`, the copy that is kept. Without it, it is saved over whatever is kept.
 */
export async function persistArmy(army, base) {
  const answer = await save('/api/armies/save', { account: state.account, army, ...(Number.isInteger(base) ? { base } : {}) });
  return answer.army;
}

/**
 * Changes the name, description or tags of a saved army (an Armory card): only those fields are sent, and the tracker
 * puts them in the copy it keeps, so that what another window changed stays. Resolves to the army as it is kept.
 */
export async function changeArmy(id, change) {
  return (await save('/api/armies/change', { account: state.account, id, change })).army;
}

// What a draft holds that makes it worth keeping, with what each is when it holds nothing.
const BOARD = { leader: null, minis: [], talents: {}, description: '', tags: [] };
const part = (army, k) => JSON.stringify(k === 'minis' ? (army?.minis || []).map((m) => m || null).filter(Boolean)
  : army?.[k] ?? BOARD[k]);
/**
 * Whether the army on the board has changes that are not saved in the Armory: a new army with a leader, a mini, a
 * description or a tag on it, or a saved army whose board, talents, description or tags differ from its saved copy.
 */
export function unsavedChanges(d = armyDraft.draft ?? state?.draft) {
  if (!d) return false;
  const saved = d.id ? (state?.savedArmies || []).find((a) => a.id === d.id) : null;
  if (!saved) return !!(d.leader || (d.minis || []).some(Boolean) || d.description || d.tags?.length);
  return Object.keys(BOARD).some((k) => part(d, k) !== part(saved, k));
}

/** Whether the army on the board may be replaced: at once without unsaved changes, else when the player says so. */
export async function mayReplaceDraft() {
  if (!unsavedChanges()) return true;
  return confirmDialog('The army on the board has changes that are not saved in the Armory. They are lost if you go on.',
    { title: 'Replace the army on the board?', ok: 'Replace', cancel: 'Keep editing' });
}

/** Opens a saved army in the builder (the Armory's Edit), once the player agrees to replace what is there. */
export async function editArmy(saved) {
  if (!(await mayReplaceDraft())) return false;
  armyDraft.open(state.account, saved);
  builder.nameText = '';
  builder.codeMsg = { ok: true, text: `Editing "${saved.name}". Save it to update the Armory.` };
  return true;
}

/** Asks, then deletes a saved army; a draft editing it becomes a new army. Returns whether it was deleted. */
export async function deleteSavedArmy(army) {
  const ok = await confirmDialog(`"${army.name}" is removed from your saved armies.`,
    { title: 'Delete this army?', ok: 'Delete', danger: true });
  if (!ok) return false;
  await save('/api/armies/delete', { account: state.account, id: army.id });
  armyDraft.detach(army.id);
  return true;
}
