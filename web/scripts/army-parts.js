// What the Army and Armory tabs draw and do the same way: an army's name, description and tag fields, its totals, the
// note on minis the game data lacks, and saving, opening and deleting a saved army. They sit here so neither tab has
// to import the other.
import { armyDraft, builder, boardLeader } from './army-draft.js';
import { BY_SLUG, state } from './core.js';
import { save } from './data.js';
import { confirmDialog } from './dialogs.js';
import { armyTotals } from './lib/army.js';
import { esc } from './lib/format.js';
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
    aria-label="Remove tag ${esc(t)}">×</button></span>`).join('');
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
export const unknownNote = (count) => `${count === 1 ? 'One mini of this army isn\'t' : `${count} minis of this army aren't`} in the `
  + `tracker's game data yet (likely from a game patch it hasn't read). ${count === 1 ? 'It stays' : 'They stay'} in the army.`;

/** Saves one army: a new one, or over the saved army with its ID. */
export async function persistArmy(army) {
  await save('/api/armies/save', { account: state.account, army });
}

/** Opens a saved army in the builder (the Armory's Edit). */
export function editArmy(saved) {
  armyDraft.open(state.account, saved);
  builder.nameText = '';
  builder.codeMsg = { ok: true, text: `Editing "${saved.name}". Save it to update the Armory.` };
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
