// Army tab: the army builder, a leader and six minis, with the level each mini plays at in its slot. The army being
// edited and how it gets to the tracker is army-draft.js; where a mini goes and an army's totals are lib/army.js.
import { encodeArmyCode, decodeArmyCode } from './army-code.js';
import { armyDraft, builder, emptyDraft, draftLeader, saveAsPageCloses, onDraftStatus } from './army-draft.js';
import { nameField, descriptionField, tagEditor, armyStats, unknownNote, persistArmy, deleteSavedArmy,
  mayReplaceDraft } from './army-parts.js';
import { bindDragAndDrop } from './army-drop.js';
import { pools, savePools, matchingSlots, renderPool, renderPoolGrid, updatePool, poolClick, poolFiltered } from './army-pools.js';
import { toggleIn, iconImage } from './page-parts.js';
import { $, copyText, RULES, BY_SLUG, TAG_ICONS, PAIR_ICONS, state, ui, LAZY, smallArt } from './core.js';
import { onState } from './data.js';
import { alertDialog, showDialog } from './dialogs.js';
import { openDrawer } from './drawer.js';
import { nameToSave, moveRefused, boardAfter } from './lib/army.js';
import { esc, plural, NOT_IN_DATA, NOT_IN_DATA_LABEL } from './lib/format.js';
import { newId } from './lib/ids.js';
import { withTag, tagKey } from './lib/limits.js';
import { redraw, requestRedraw } from './redraw.js';
import { bindTraitPicker } from './trait-picker.js';
import { rarityColor, ownedUnit, miniOf, effectivePicks, armyOf, talentIndex } from './units.js';
import { factionsOf } from './lib/mini-filter.js';

// Faction pennant
function familyFlag(m) {
  const fams = factionsOf(m);
  if (fams.length === 1) {
    return `<span class="family-flag family-${fams[0].toLowerCase()}"
      title="${esc(fams[0])}">${iconImage(TAG_ICONS[fams[0]], fams[0])}</span>`;
  }
  // (a pair with a combined icon, whichever of the two is named first)
  const combo = PAIR_ICONS[fams[0] + fams[1]] || PAIR_ICONS[fams[1] + fams[0]];
  const icon = combo ? `<img ${LAZY} class="icon" src="/static/${combo}" alt="">` : iconImage(TAG_ICONS[fams[0]], fams[0]);
  return `<span class="family-flag family-split"
    style="--family-a:var(--family-${fams[0].toLowerCase()});--family-b:var(--family-${fams[1].toLowerCase()})"
    title="${esc(fams.join(' + '))}">${icon}</span>`;
}

/** Tags in use, most used first: the saved armies' (from the server) and the draft's. */
function tagsInUse() {
  const used = (state.armyTags || []).map((t) => t.tag);
  return [...used, ...(builder.draft?.tags || []).filter((t) => !used.some((x) => x.toLowerCase() === t.toLowerCase()))];
}

// The draft was changed: it is saved after a short pause (army-draft.js).
const saveDraftLocal = () => armyDraft.changed();

/** The mini in slot i of the draft, by its key; slot 0 is the leader. */
const draftSlug = (i) => (i === 0 ? builder.draft.leader : builder.draft.minis[i - 1]);
/** The player's unit in slot i of the draft, or nothing for an empty slot or a mini the account doesn't own. */
function draftUnit(i) {
  return ownedUnit(draftSlug(i));
}

const equippedTalent = (u) => talentIndex(builder.draft, miniOf(u), u);

// Rendering
function armyToolbar(d) {
  const saved = state.savedArmies || [];
  const options = saved.map((a) => `<option value="${esc(a.id)}"
    ${a.id === d.id ? 'selected' : ''}>${esc(a.name)}${a.tags?.length ? ` · ${esc(a.tags.join(', '))}` : ''}</option>`).join('');
  return `<div class="army-toolbar panel">
    <label>Saved armies <select id="armySaved" title="Open a saved army to edit it"><option
      value="">(unsaved)</option>${options}</select></label>
    ${nameField({ id: 'armyName' }, builder.nameText, d.id ? 'Rename army' : 'Name this army')}
    <button class="button" data-army-action="save" title="${d.id ? 'Save the changes to this army'
      : 'Save this army to the Armory'}">${d.id ? 'Save' : 'Save as new'}</button>
    ${d.id ? '<button class="chip" data-army-action="saveas" title="Save as a new army, keeping this one">Save as copy</button>' : ''}
    <button class="chip" data-army-action="new" title="Start an empty army; the saved ones stay">New</button>
    ${d.id ? '<button class="chip danger" data-army-action="delete" title="Remove this saved army">Delete</button>' : ''}
    <div class="army-meta">
      ${descriptionField({ id: 'armyDesc' }, d.description)}
      ${tagEditor(d.tags || [], { attrs: { id: 'armyTagInput' }, removeAttr: 'data-army-tag-remove', listId: 'armyTagList',
        suggestions: tagsInUse() })}
    </div>
    <span class="code-box">
      <input id="armyCode" placeholder="Paste an army code" aria-label="Army code"
        value="${esc(builder.codeText || '')}">
      <button class="chip" data-army-action="import" title="Load the army from the code in the box">Import code</button>
      <button class="chip" data-army-action="export" title="Copy this army's code, to paste in the game">Copy code</button>
    </span>
    ${builder.codeMsg ? `<span class="small ${builder.codeMsg.ok ? 'text-good' : 'text-warn'}" role="status">${
      esc(builder.codeMsg.text)}</span>` : ''}
    ${draftStatus()}
  </div>`;
}

/** What the toolbar says of a draft that is not saved (army-draft.js status), with Try again once it stopped trying. */
function draftStatus() {
  const s = armyDraft.status();
  if (!s) return '';
  const text = s.kind === 'retrying' ? `Not saved yet: ${s.reason} Trying again...`
    : s.kind === 'failed' ? `This army is not saved: ${s.reason}` : s.reason;
  return `<span class="small text-warn" role="status">${esc(text)}</span>${s.kind === 'failed'
    ? '<button class="chip" data-army-action="retry" title="Try to save this army again">Try again</button>' : ''}`;
}

/** One board slot, with its type and tier from the leader's army board and the mini in it. */
function armySlot(i, s, leader) {
  // Without a leader the slots have no type yet.
  const slot = leader ? armyOf(leader)[i] : { type: i === 0 ? 'Leader' : '', tier: 0, boost: false };
  const tier = RULES.armySlots.tiers[slot.tier];
  const { m, u, lv, ti, talent } = s;
  // (without a leader a slot has no type to name: its head stays empty, and the slot says to pick a leader)
  const typeLabel = i === 0 ? 'Leader' : slot.type || (leader ? 'Type not set' : '');
  const typeIcon = TAG_ICONS[typeLabel];
  const noSynergy = u && i > 0 && leader && !lv.match;
  const cls = `army-slot tier-${slot.tier}${i === 0 ? ' army-slot-leader' : ''}${u ? '' : ' empty'}${noSynergy ? ' no-synergy' : ''}`;
  // (a mini the game data doesn't list yet is in its slot all the same, and stays when the army is saved)
  const unknown = !!s.slug && !m;
  // (without a leader, only the leader's slot says what to do: the others wait for it)
  const empty = unknown ? `A mini that ${NOT_IN_DATA}` : i === 0 ? 'Drop or pick a leader'
    : leader ? 'Drop or pick a mini'
    : '';
  // (what a screen reader and voice control have of the slot: where it is, its type and tier, then what it does)
  const place = i === 0 ? 'Leader' : `Slot ${i + 1}`;
  const typeWord = typeLabel === 'Type not set' ? 'type not set' : typeLabel;
  const where = [place, ...(i > 0 && typeLabel ? [typeWord] : []),
    ...(slot.tier > 0 ? [`tier ${slot.tier}`] : [])].join(', ');
  const emptyTip = !leader && i > 0 ? `${place}: pick a leader first`
    : `${place}${i > 0 && typeLabel ? ` (${typeWord})` : ''}: drop ${i === 0 ? 'a leader' : 'a mini'} here, or pick one from the list`;
  const level = u && lv.level != null
    ? `<b>${lv.level}</b>${lv.xpMax ? '<span class="max" title="At the top XP level">MAX</span>' : ''}${lv.boosted
      ? `<span class="max boost" title="Boost slot: plays at XP level ${RULES.maxXpLevel}">BOOST</span>` : ''}`
    : u ? '<span class="muted">-</span>' : '';
  const talentButton = u && talent
    ? `<button class="army-talent${effectivePicks(u).includes(ti) ? '' : ' locked'}" data-army-talent="${i}"
      title="Talent: ${esc(talent.name)}${effectivePicks(u).includes(ti) ? '' : ' (not ticked as owned)'} · click to pick another"
      >${iconImage(talent.icon,
      talent.name, 'talent-icon')}</button>`
    : '';
  return `<div class="${cls}" data-army-drop-slot="${i}" style="--rarity-color:${u ? rarityColor(u.rarity) : 'var(--line)'}">
    <div class="army-slot-head${typeIcon ? ' has-icon' : ''}" title="${typeLabel ? `${esc(typeLabel)} · ${tier.name}${tier.bonus
      ? `: +${plural(tier.bonus, 'level')} for a matching mini` : ''}${slot.boost ? ' · Boost' : ''}` : 'Pick a leader first'}">
      ${typeIcon ? `<span class="medal">${iconImage(typeIcon, typeLabel)}</span>` : ''}<span
        class="army-slot-label">${esc(typeLabel)}</span>${slot.boost ? '<span class="boost-mark">⚡</span>' : ''}
    </div>
    <button class="army-slot-body" data-army-slot="${i}" ${m && i > 0 ? 'draggable="true"' : ''}
      aria-label="${esc(where)}${m ? `: Remove ${m.name}` : unknown ? `: Remove the mini that ${NOT_IN_DATA}` : ', empty'}"
      title="${m ? `Click to remove it${u ? ', right-click (or Shift+F10) for details' : ''}` : unknown
      ? `${NOT_IN_DATA_LABEL} · stays in the army; click to remove it` : esc(emptyTip)}">
      ${m ? familyFlag(m) : ''}
      ${m ? `<img ${LAZY} class="portrait" src="/static/${i === 0 ? m.art : smallArt(m)}" alt="">`
      : `<span class="add">${unknown ? '?' : '+'}</span>`}
      ${m ? `<span class="cost" title="Gold cost">${m.cost}</span>` : ''}
      ${lv.match && lv.bonus ? `<span class="slot-bonus" title="Slot bonus +${lv.bonus}">▲${lv.bonus}</span>` : ''}
      ${m ? `<span class="army-slot-name">${esc(m.name)}</span>` : `<span class="army-slot-name muted">${empty}</span>`}
    </button>
    <div class="army-slot-foot">${level}${talentButton}</div>
    ${builder.talentPop === i && u && talent ? talentPopup(i, u) : ''}
  </div>`;
}

/**
 * Hints beside the board: missing slot setup, the minis that miss their slot's bonus (one short list), and minis the
 * account doesn't own or the game data doesn't list.
 */
function armyNotes(stats, leader) {
  const notes = [];
  if (leader && !leader.army && !leader.unowned) {
    notes.push(`${esc(miniOf(leader).name)}'s army slots aren't set yet. Set their types and tiers in the leader's `
      + 'details (click it in the Collection).');
  }
  // (a mini whose type isn't the slot's: "Defias Bandits · Cenarion slot, +4")
  const missed = !leader ? [] : stats.slots.flatMap((s, i) => {
    const slot = armyOf(leader)[i];
    if (i === 0 || !s.u || s.u.synthetic || s.lv.match || !(slot.tier > 0)) return [];
    return [`<li>${esc(s.m.name)} · ${esc(slot.type || 'its')} slot, +${RULES.armySlots.tiers[slot.tier].bonus}</li>`];
  });
  if (stats.missing.length) notes.push(`Not owned on this account: ${stats.missing.map(esc).join(', ')}.`);
  if (stats.unknown) notes.push(unknownNote(stats.unknown));
  return `${missed.length ? `<div class="army-missed"><b title="Each of these isn't of its slot's type">No slot bonus</b>
    <ul>${missed.join('')}</ul></div>` : ''}${notes.length ? `<ul class="army-notes">${notes.map((n) => `<li>${n}</li>`)
    .join('')}</ul>` : ''}`;
}

export function renderArmy() {
  if (!state) return;
  armyDraft.use(state.account, state.draft); // (another account's last change is saved first)
  const d = builder.draft;
  const leader = draftLeader();
  const stats = armyStats(d);
  const page = $('#tab-army');
  // the tab is drawn anew: the lists stay where they were scrolled to, and the focus on the button it was on
  redraw(page, () => {
    page.innerHTML = `${armyToolbar(d)}
      <div class="army-wrap panel board-${leader ? String(factionsOf(miniOf(leader))[0]).toLowerCase() : 'neutral'}">
        <div class="army-head">
          <div class="army-stat" title="Average level"><span class="hex">⬢</span>${stats.avgLevel}</div>
          <h2 class="army-title">${leader ? `${esc(miniOf(leader).name)}'s army` : 'New army'}</h2>
          <div class="army-head-right">
            <div class="army-stat" title="Average gold cost"><span class="gold">●</span>${stats.avgCost}</div>
            <button class="chip danger" data-army-action="clear" title="Remove the leader and all minis">Clear army</button>
          </div>
        </div>
        <div class="army-body">
          <div class="army-board">${stats.slots.map((s, i) => armySlot(i, s, leader)).join('')}</div>
          <div class="army-help">${armyNotes(stats, leader)}
            <div class="small muted">Drag or click cards to add them, drag between slots to swap, or drag back down to
            remove. A mini's level in a slot is its XP level + rarity + talents, plus the slot's tier bonus if it matches
            the slot type (Wildcard matches all). A Boost slot counts as XP level ${RULES.maxXpLevel}.</div></div>
        </div>
      </div>
      <div class="army-pools" data-army-drop-remove>
        <section class="panel pool" id="pool-leaders"></section>
        <section class="panel pool" id="pool-units"></section>
      </div>`;
    POOLS.forEach((kind) => renderPool(kind));
  });
  drag?.tidy(); // (a drag whose card was drawn away is over)
}

const POOLS = ['leaders', 'units'];

// Placing minis: click and drag both make a move on the board (lib/army.js), which says whether it may be made and
// what the board becomes; the army being edited takes the new board (army-draft.js).
const board = () => ({ leader: builder.draft.leader, minis: builder.draft.minis });
function move(m) {
  const refused = moveRefused(board(), m);
  if (refused) builder.codeMsg = { ok: false, text: refused };
  else armyDraft.set({ ...builder.draft, ...boardAfter(board(), m) });
  renderArmy();
}
const placeLeader = (slug) => move({ setLeader: slug });

/** Adds a pool card. A leader replaces the leader; a mini takes the best empty slot, or comes off the board. */
function addFromPool(slug, kind) {
  if (kind === 'leaders') return placeLeader(slug);
  // Matching slot first, then Wildcard, then any empty slot (lib/army.js).
  const m = miniOf(ownedUnit(slug));
  return move({ fromPool: slug, fits: matchingSlots(m), wild: matchingSlots(m, true) });
}

const removeSlot = (i) => move({ takeOff: i });

// Talent pop-up
function talentPopup(i, u) {
  const m = miniOf(u);
  const owned = new Set(effectivePicks(u));
  const current = equippedTalent(u);
  return `<div class="talent-popup" role="dialog" aria-label="Pick a talent for ${esc(m.name)}">
    <div class="talent-popup-title">${esc(m.name)}: talent</div>
    ${m.talents.map((t, k) => `<button class="talent-option${k === current ? ' on' : ''}${owned.has(k) ? '' : ' locked'}"
      data-army-talent-pick="${k}">
      <img ${LAZY} src="/static/${t.icon}" alt="">
      <span><b>${esc(t.name)}</b>${owned.has(k) ? '' : ' <small class="muted">(not ticked as owned)</small>'}<span
        class="small description">${esc(t.description)}</span></span>
    </button>`).join('')}
  </div>`;
}

// Saving
/** Replaces the draft, saves it and redraws the board. */
function setDraft(draft) {
  armyDraft.set(draft);
  renderArmy();
}

/** Empties the board but keeps the name and the saved army. */
function clearBoard() {
  builder.talentPop = null;
  setDraft({ ...builder.draft, leader: null, minis: [null, null, null, null, null, null], talents: {} });
}

async function importCode() {
  const text = ($('#armyCode')?.value || '').trim();
  builder.codeText = text;
  let decoded;
  try {
    decoded = await decodeArmyCode(text);
  } catch (err) {
    builder.codeMsg = { ok: false, text: err.message || 'Could not read that code.' };
    renderArmy();
    return;
  }
  // (a code that can be read replaces the army on the board: asked first when that has unsaved changes)
  if (!(await mayReplaceDraft())) return;
  const { army, note } = decoded;
  builder.codeMsg = { ok: true, text: `Army imported.${note ? ` ${note}` : ''}` };
  // (the box empties once the army is in; a failed import keeps the text, set above, for correction)
  builder.codeText = '';
  armyDraft.replace({ ...emptyDraft(), name: 'Imported army', ...army });
  renderArmy();
}

async function exportCode() {
  try {
    const { code, note } = await encodeArmyCode(builder.draft);
    builder.codeText = code;
    const said = (await copyText(code)) ? 'Code copied.' : 'Code ready. Copy it from the box.';
    builder.codeMsg = { ok: !note, text: note ? `${said} ${note}` : said };
  } catch (err) {
    builder.codeMsg = { ok: false, text: err.message };
  }
  renderArmy();
}

async function deleteSaved() {
  if (builder.draft.id && await deleteSavedArmy(builder.draft)) renderArmy();
}

/**
 * Saves the draft as a saved army: over the one it edits, or (`asNew`) as another. `typed`: the name and tag in the
 * fields. Over a saved army, it sends the revision the army was opened at: when it was changed in another window
 * since, the player is asked first (`over`: saved over it whatever it is now). The answer is put on the draft as it is
 * when it comes, so what was placed meanwhile stays; another army taken up meanwhile is left as it is.
 */
async function saveArmy(asNew, typed, { over = false } = {}) {
  const d = builder.draft;
  const list = [...(state.savedArmies || [])];
  const replace = !asNew && d.id;
  const id = replace ? d.id : newId();
  // the typed name, else the saved name, else a generated one (lib/army.js)
  const name = nameToSave({ typed: typed.name, replacing: replace, draftName: d.name,
    leaderName: d.leader ? BY_SLUG.get(d.leader)?.name : null, saved: list.length });
  // a tag typed but not confirmed with Enter is kept too
  const tags = withTag(d.tags || [], typed.tag || '', tagsInUse()) || d.tags || [];
  const taken = armyDraft.taken;
  let kept;
  try {
    kept = await persistArmy({ id, name, leader: d.leader, minis: d.minis, talents: d.talents, description: d.description || '',
      tags }, replace && !over ? d.rev || 1 : undefined); // (an army with no revision kept yet counts as 1)
  } catch (err) {
    if (err.code !== 'changed') throw err;
    const choice = await showDialog({ title: 'Changed in another window',
      message: `"${d.name}" was changed in another window since you opened it.`,
      buttons: [{ label: 'Cancel', value: null }, { label: 'Save as a copy', value: 'copy' },
        { label: 'Save over it', value: 'over', primary: true }] });
    if (choice === 'copy') return saveArmy(true, typed);
    if (choice === 'over') return saveArmy(false, typed, { over: true });
    return undefined;
  }
  builder.nameText = '';
  builder.codeMsg = { ok: true, text: `Saved "${name}".` };
  if (armyDraft.taken === taken && builder.draft) {
    setDraft({ ...builder.draft, id, name, tags, ...(kept?.rev ? { rev: kept.rev } : {}) });
  } else renderArmy();
  return undefined;
}

async function runArmyAction(name) {
  try {
    await ARMY_ACTIONS[name]?.();
  } catch (err) {
    alertDialog(err.message, { title: 'Not saved' });
  }
}

/** What is typed in the name and tag fields now. */
const typedInFields = () => ({ name: $('#armyName')?.value, tag: $('#armyTagInput')?.value });

// what the toolbar's buttons do (data-army-action)
const ARMY_ACTIONS = {
  new: async () => {
    if (!(await mayReplaceDraft())) return;
    builder.nameText = '';
    armyDraft.replace(emptyDraft());
    renderArmy();
  },
  retry: () => armyDraft.retry(),
  clear: clearBoard,
  import: importCode,
  export: exportCode,
  delete: deleteSaved,
  save: () => saveArmy(false, typedInFields()),
  saveas: () => saveArmy(true, typedInFields()),
};

/** A pick in the Saved armies list: that army is opened (asked first when the board has unsaved changes). */
async function pickSaved(list) {
  const saved = (state.savedArmies || []).find((x) => x.id === list.value);
  if (saved && !(await mayReplaceDraft())) {
    list.value = builder.draft?.id || ''; // (the list shows the army on the board again)
    return;
  }
  if (saved) armyDraft.open(state.account, saved);
  else armyDraft.set({ ...builder.draft, id: null });
  builder.nameText = '';
  renderArmy();
}

function closePopups() {
  if (builder.talentPop == null) return;
  builder.talentPop = null;
  renderArmy();
}

/** Clicks on the board: slots, talents, tags and the action buttons. */
function boardClick(t) {
  if (t.dataset.armyTagRemove != null) {
    builder.draft.tags = (builder.draft.tags || []).filter((x) => x !== t.dataset.armyTagRemove);
    saveDraftLocal();
    renderArmy();
  } else if (t.dataset.armyTalentPick != null) {
    builder.draft.talents[draftUnit(builder.talentPop).slug] = Number(t.dataset.armyTalentPick);
    builder.talentPop = null;
    saveDraftLocal();
    renderArmy();
  } else if (t.dataset.armyTalent != null) {
    const i = Number(t.dataset.armyTalent);
    builder.talentPop = builder.talentPop === i ? null : i;
    renderArmy();
  } else if (t.dataset.armySlot != null) {
    // Clicking a filled slot empties it.
    const i = Number(t.dataset.armySlot);
    if (!draftSlug(i)) return;
    if (i > 0) return removeSlot(i);
    move({ takeOffLeader: true });
  } else if (t.dataset.armyAction) {
    runArmyAction(t.dataset.armyAction);
  }
}

/** Typing in the tag box (tagKey in lib/limits.js), the description and the pool searches. */
function bindTyping(page) {
  page.addEventListener('keydown', (e) => {
    if (e.target.id !== 'armyTagInput') return;
    const next = tagKey(e, builder.draft.tags || [], tagsInUse());
    if (!next) return;
    builder.draft.tags = next;
    saveDraftLocal();
    renderArmy(); // (the tag box keeps the focus)
  });
  page.addEventListener('input', (e) => {
    if (e.target.id === 'armyDesc') {
      builder.draft.description = e.target.value;
      saveDraftLocal(); // saved without a redraw, so typing isn't interrupted
      return;
    }
    const kind = e.target.dataset?.poolSearch;
    if (!kind) return;
    const p = pools()[kind];
    p.q = e.target.value;
    // Only the tiles are redrawn while typing, so Clear filters is updated here.
    renderPoolGrid(kind);
    const clear = $(`#pool-${kind} [data-pool-clear]`);
    if (clear) {
      clear.disabled = !poolFiltered(kind);
      clear.title = clear.disabled ? 'No filters are on' : 'Show every card again';
    }
  });
}

// What a click on the Army tab can act on: the board, the talent pop-up, the pools and the tags.
const CLICKABLE = [
  'data-army-slot', 'data-army-talent', 'data-army-talent-pick', 'data-army-action', 'data-pool-slug', 'data-pool-family', 'data-pool-type',
  'data-pool-clear', 'data-army-tag-remove',
].map((a) => `[${a}]`).join(',');

// The drag under way on the tab (army-drop.js)
let drag = null;

export function bindArmy() {
  const page = $('#tab-army');
  saveAsPageCloses();
  bindTyping(page);
  drag = bindDragAndDrop(page, { board, move, removeSlot });
  // The draft's save says how it goes; and at each refresh another window's newer draft, or a restore, is taken up.
  onDraftStatus(() => { if (state && ui.tab === 'army') renderArmy(); });
  onState((what) => {
    if ((what !== 'new' && what !== 'live') || !state) return;
    if (armyDraft.adopt(state.account, state.draft, state.restores) && ui.tab === 'army') requestRedraw();
  });
  for (const kind of ['leaders', 'units']) {
    // Opening one pool's picker closes the other's.
    const show = (open) => {
      builder.poolTraitOpen = open ? kind : null;
      builder.poolTraitQ[kind] = '';
      renderPool('leaders');
      renderPool('units');
    };
    bindTraitPicker(page, kind, {
      isOpen: () => builder.poolTraitOpen === kind,
      toggle: () => show(builder.poolTraitOpen !== kind),
      close: () => show(false),
      mode: (mode) => updatePool(kind, (p) => { p.traitMode = mode; }),
      clear: () => updatePool(kind, (p) => { p.traits = []; }),
      tick: (name) => updatePool(kind, (p) => toggleIn(p.traits, name)),
      search: (text) => { builder.poolTraitQ[kind] = text; },
    });
  }
  // right-click opens the mini's details
  page.addEventListener('contextmenu', (e) => {
    const card = e.target.closest('[data-pool-slug]');
    const slot = e.target.closest('[data-army-slot]');
    const u = card ? ownedUnit(card.dataset.poolSlug) : slot ? draftUnit(Number(slot.dataset.armySlot)) : null;
    if (!u) return;
    e.preventDefault();
    openDrawer({ kind: 'unit', id: u.id });
  });
  page.addEventListener('click', (e) => {
    // A click outside an open pop-up closes it.
    if (!e.target.closest('.talent-popup,[data-army-talent]')) closePopups();
    const t = e.target.closest(CLICKABLE);
    if (t && !poolClick(t, addFromPool)) boardClick(t);
  });
  page.addEventListener('change', (e) => {
    const d = e.target.dataset || {};
    if (d.poolSort) {
      pools()[d.poolSort].sort = e.target.value;
      savePools();
      renderPoolGrid(d.poolSort);
    } else if (e.target.id === 'armySaved') {
      pickSaved(e.target);
    } else if (e.target.id === 'armyName') {
      builder.nameText = e.target.value; // cleared on save
    }
  });
  // (not an Esc the side panel took: that one closes the panel alone)
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !e.defaultPrevented) closePopups(); });
}

