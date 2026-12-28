// Armory tab: the saved armies as cards, with their name, description and tags editable in place, and the whole
// Armory exported to a file or imported from one.
import { encodeArmyCode } from './army-code.js';
import { nameField, descriptionField, tagEditor, armyStats, changeArmy, editArmy, deleteSavedArmy,
  unknownNote } from './army-parts.js';
import { armyDraft } from './army-draft.js';
import { $, showMessage, copyText, BY_SLUG, state, openTab, store, LAZY, smallArt } from './core.js';
import { save } from './data.js';
import { alertDialog } from './dialogs.js';
import { esc, plural, NOT_IN_DATA } from './lib/format.js';
import { newMiniName } from './lib/game-rules.js';
import { LIMITS, tagKey } from './lib/limits.js';
import { redraw } from './redraw.js';
import { rarityColor } from './units.js';

// The Armory's search and tag filter.
const view = storedView(store.get('armoryView', null));

/** The search and tags as they were kept; anything that doesn't fit is left out. */
function storedView(kept) {
  const k = kept && typeof kept === 'object' ? kept : {};
  return { q: typeof k.q === 'string' ? k.q.slice(0, 200) : '',
    tags: Array.isArray(k.tags) ? k.tags.filter((t) => typeof t === 'string').slice(0, LIMITS.tagsPerArmy * 5) : [] };
}
const keepView = () => store.set('armoryView', view);

/** Level and talent per slot of a saved army. */
function armoryCard(a) {
  const s = armyStats(a);
  const portrait = (x, i) => x.m
    ? `<span class="armory-mini${i === 0 ? ' armory-leader' : ''}${x.u ? '' : ' missing'}"
      title="${esc(x.m.name)}${x.level != null ? ` · level ${x.level}` : ''}${x.talent
      ? ` · ${esc(x.talent.name)}` : ''}${x.u ? '' : ' · not owned'}"
        style="--rarity-color:${x.u ? rarityColor(x.u.rarity) : 'var(--line)'}">
        <img ${LAZY} src="/static/${smallArt(x.m)}" alt="${esc(x.m.name)}">
        ${x.level != null ? `<b>${x.level}</b>` : ''}
        ${x.talent ? `<img ${LAZY} class="armory-talent" src="/static/${x.talent.icon}"
          alt="${esc(x.talent.name)}">` : ''}
      </span>`
    : x.slug ? `<span class="armory-mini empty${i === 0 ? ' armory-leader' : ''}"
      title="${esc(newMiniName(x.slug))} ${NOT_IN_DATA} · it stays in the army">?</span>`
      : `<span class="armory-mini empty${i === 0 ? ' armory-leader' : ''}" title="${i === 0 ? 'Leader' : `Slot ${i + 1}`}: empty">+</span>`;
  return `<article class="panel armory-card" data-armory-id="${esc(a.id)}">
    <div class="armory-head">
      ${nameField({ cls: 'armory-name', 'data-armory-field': 'name' }, a.name)}
      <span class="army-stat small-stat" title="Average level"><span class="hex">⬢</span>${s.avgLevel}</span>
      <span class="army-stat small-stat" title="Average gold cost"><span class="gold">●</span>${s.avgCost}</span>
    </div>
    <div class="armory-minis">${s.slots.map(portrait).join('')}</div>
    ${s.missing.length ? `<div class="small text-warn">Not owned on this account: ${s.missing.map(esc).join(', ')}</div>` : ''}
    ${s.unknown ? `<div class="small muted">${unknownNote(s.unknown)}</div>` : ''}
    ${descriptionField({ cls: 'armory-desc', 'data-armory-field': 'description' }, a.description, 'Add a description…')}
    ${tagEditor(a.tags || [], { attrs: { cls: 'armory-tag-input' }, removeAttr: 'data-armory-tag-remove', listId: 'armoryTagList',
      cls: 'armory-tags', placeholder: 'Add a tag' })}
    <div class="armory-actions">
      <button class="button" data-armory-action="edit" title="Open this army on the Army tab">Edit</button>
      <button class="chip" data-armory-action="copy" title="Copy the army code to paste into the game">Copy code</button>
      <span class="armory-message small" role="status"></span>
      <button class="chip danger armory-delete" data-armory-action="delete" title="Remove this saved army">Delete</button>
    </div>
  </article>`;
}

function armoryFiltered() {
  const q = view.q.trim().toLowerCase();
  const want = view.tags.map((t) => t.toLowerCase());
  return (state.savedArmies || []).filter((a) => {
    const tags = (a.tags || []).map((t) => t.toLowerCase());
    if (want.length && !want.every((t) => tags.includes(t))) return false;
    if (!q) return true;
    const minis = [a.leader, ...a.minis].filter(Boolean).map((s) => BY_SLUG.get(s)?.name || '');
    return [a.name, a.description, ...(a.tags || []), ...minis].some((x) => (x || '').toLowerCase().includes(q));
  });
}

export function renderArmory() {
  if (!state) return;
  const page = $('#tab-armory');
  const all = state.savedArmies || [];
  const tags = state.armyTags || [];
  // (a tag no army has any more is not pressed; once the armies are here, so that a reload does not forget them early)
  if (state.savedArmies) view.tags = view.tags.filter((t) => tags.some((x) => x.tag.toLowerCase() === t.toLowerCase()));
  const list = armoryFiltered();
  // The focus and the caret stay where they were (every card has the same fields: the card tells them apart).
  redraw(page, () => {
    page.innerHTML = `<div class="panel armory-toolbar">
        <div class="section-head"><h2>Armory</h2><span class="muted small">${plural(all.length, 'saved army', 'saved armies')}</span></div>
        <input id="armorySearch" type="search" aria-label="Search the Armory" title="Search names, descriptions, tags and minis"
          placeholder="Search names, descriptions, tags, minis…" value="${esc(view.q)}">
        <span class="armory-files">
          ${all.length ? `<a class="chip" href="/api/armory?account=${encodeURIComponent(state.account || '')}" download
            title="Save every army here, with its name, description and tags, to one file">Export armory</a>` : ''}
          <button class="chip" data-armory-import title="Add the armies from an exported Armory file">Import armory…</button>
          <input type="file" id="armoryFile" accept="application/json,.json" hidden>
        </span>
        ${tags.length ? `<div class="chips armory-tag-filters">${tags.map((t) => `<button class="chip small-chip"
          aria-pressed="${view.tags.some((x) => x.toLowerCase() === t.tag.toLowerCase())}"
          data-armory-tag-filter="${esc(t.tag)}" title="Show only the armies with this tag">${esc(t.tag)}<small>${
            t.count}</small></button>`).join('')}</div>` : ''}
      </div>
      <datalist id="armoryTagList">${tags.map((t) => `<option value="${esc(t.tag)}">`).join('')}</datalist>
      ${all.length === 0
        ? '<div class="panel muted">No saved armies yet. Build one on the Army tab and click Save as new.</div>'
        : list.length === 0
          ? '<div class="panel muted">No armies match the search or tags. Clear them to see every army.</div>'
          : `<div class="armory-grid">${list.map(armoryCard).join('')}</div>`}`;
  }, { within: '[data-armory-id]' });
}

async function updateSavedArmy(id, change, card) {
  const army = (state.savedArmies || []).find((a) => a.id === id);
  const msg = card?.querySelector('.armory-message');
  if (!army) return; // (deleted meanwhile: nothing to change)
  try {
    // (only what changed is sent: what another window changed of the army stays)
    const kept = await changeArmy(id, change);
    armyDraft.follow(id, { ...change, ...(kept?.rev ? { rev: kept.rev } : {}) }); // (the builder's copy follows)
    // Redraw at once; the focus is restored.
    renderArmory();
    const m2 = $(`#tab-armory [data-armory-id="${CSS.escape(id)}"] .armory-message`);
    showMessage(m2, 'Saved.', 'good');
  } catch (err) {
    showMessage(msg, `Not saved. ${err.message}`, 'warn');
  }
}

/** The card an element is in, and its saved army. */
function armyOfCard(el) {
  const card = el.closest('[data-armory-id]');
  return card ? { card, army: (state.savedArmies || []).find((a) => a.id === card.dataset.armoryId) } : {};
}

/** Redraws on every key in the search (the caret stays where it was). */
function searchInput(e) {
  if (e.target.id !== 'armorySearch') return;
  view.q = e.target.value;
  keepView();
  renderArmory();
}

const NOT_ARMORY = 'This file is not an Armory exported from the tracker. Pick a file saved with Export armory.';

/** What an import added, skipped and left out. */
function importSummary({ added, duplicates, full, noLeader, leftOut }) {
  return [
    added ? `Added ${plural(added, 'army', 'armies')}.` : 'No armies were added.',
    duplicates ? `${plural(duplicates, 'army was', 'armies were')} already in the Armory.` : '',
    full ? `${plural(full, 'army', 'armies')} didn't fit: the Armory holds at most ${LIMITS.savedArmies}.` : '',
    noLeader ? `${plural(noLeader, 'army had', 'armies had')} no leader and ${noLeader === 1 ? 'was' : 'were'} skipped.` : '',
    leftOut ? `${plural(leftOut, 'mini was', 'minis were')} left out: the file names ${leftOut === 1 ? 'it' : 'them'} in a `
      + 'way the tracker can\'t read.' : '',
  ].filter(Boolean).join(' ');
}

/** Adds the armies of the chosen Armory file to this account. */
async function importArmory(input) {
  const picked = input.files?.[0];
  input.value = '';
  if (!picked) return;
  if (!state.account) {
    return alertDialog('There is no Warcraft Rumble account to add the armies to yet. Play the game on this PC once, '
      + 'then import again.', { title: 'Not imported' });
  }
  let file;
  try {
    file = JSON.parse(await picked.text());
  } catch {
    return alertDialog(NOT_ARMORY, { title: 'Not imported' });
  }
  try {
    const r = await save('/api/armory/import', { account: state.account, file });
    // (what was searched for or filtered by could hide the armies just added: the view starts over)
    view.q = '';
    view.tags = [];
    keepView();
    renderArmory();
    alertDialog(importSummary(r), { title: 'Armory imported' });
  } catch (err) {
    alertDialog(err.message, { title: 'Not imported' });
  }
}

/** The name and description are saved when the field loses focus, and the name also on Enter. */
function fieldChange(e) {
  if (e.target.id === 'armoryFile') return importArmory(e.target);
  const field = e.target.dataset?.armoryField;
  if (!field) return;
  const { card, army } = armyOfCard(e.target);
  if (!army) return;
  let value = e.target.value;
  if (field === 'name') value = value.trim() || army.name;
  if (value === (army[field] || '')) {
    e.target.value = value; // (a name cleared is kept: the field shows it again)
    return;
  }
  updateSavedArmy(army.id, { [field]: value }, card);
}

function cardKeys(e) {
  if (e.target.classList?.contains('armory-name') && e.key === 'Enter') {
    e.preventDefault();
    e.target.blur();
    return;
  }
  if (!e.target.classList?.contains('armory-tag-input')) return;
  const { card, army } = armyOfCard(e.target);
  if (!army) return;
  const next = tagKey(e, army.tags || [], (state.armyTags || []).map((t) => t.tag));
  if (!next) return;
  updateSavedArmy(army.id, { tags: next }, card); // (the tag box keeps the focus)
}

async function copyCode(army, msg) {
  try {
    const { code, note } = await encodeArmyCode(army);
    const copied = await copyText(code);
    // (what was left out is said, copied or not: the code is shown when it couldn't be copied)
    showMessage(msg, copied ? `Code copied.${note ? ` ${note}` : ''}` : code, copied ? (note ? 'warn' : 'good') : 'code');
  } catch (err) {
    showMessage(msg, err.message, 'warn');
  }
}

async function cardClick(e) {
  if (e.target.closest('[data-armory-import]')) return $('#armoryFile').click();
  const filter = e.target.closest('[data-armory-tag-filter]');
  if (filter) {
    const tag = filter.dataset.armoryTagFilter.toLowerCase();
    view.tags = view.tags.some((t) => t.toLowerCase() === tag) ? view.tags.filter((t) => t.toLowerCase() !== tag)
      : [...view.tags, filter.dataset.armoryTagFilter];
    keepView();
    return renderArmory();
  }
  const remove = e.target.closest('[data-armory-tag-remove]');
  if (remove) {
    const { card, army } = armyOfCard(remove);
    if (!army) return;
    return updateSavedArmy(army.id, { tags: (army.tags || []).filter((t) => t !== remove.dataset.armoryTagRemove) }, card);
  }
  const act = e.target.closest('[data-armory-action]');
  if (!act) return;
  const { card, army } = armyOfCard(act);
  if (!army) return;
  if (act.dataset.armoryAction === 'edit') {
    if (await editArmy(army)) openTab('army');
  } else if (act.dataset.armoryAction === 'copy') await copyCode(army, card.querySelector('.armory-message'));
  else if (act.dataset.armoryAction === 'delete') {
    try {
      if (await deleteSavedArmy(army)) renderArmory();
    } catch (err) {
      alertDialog(err.message, { title: 'Not deleted' });
    }
  }
}

export function bindArmory() {
  const page = $('#tab-armory');
  page.addEventListener('input', searchInput);
  page.addEventListener('change', fieldChange);
  page.addEventListener('keydown', cardKeys);
  page.addEventListener('click', cardClick);
}
