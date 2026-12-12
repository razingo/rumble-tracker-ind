// The side panel for one mini: its stats and talents, which mini a new unit is, and a leader's army slots.
import { unitNameForm, keepUnitChoices, iconImage } from './page-parts.js';
import { $, RULES, BY_SLUG, TAG_ICONS, state, LAZY } from './core.js';
import { save } from './data.js';
import { alertDialog } from './dialogs.js';
import { esc, fmt, plural, NOT_IN_DATA_LABEL } from './lib/format.js';
import { slotChoices } from './lib/army-slots.js';
import { talentTickable, talentSlotsAt } from './lib/game-rules.js';
import { talentNote } from './lib/mini-panel.js';
import { redraw } from './redraw.js';
import { rarityName, rarityColor, miniOf, unitName, balance, currencyName, coreName, nextUpgrade, talentSlots,
  unitTalents, xpToMax, isLeader, armyOf, levelOf, totalLevel, diamondSlots } from './units.js';
import { factionsOf } from './lib/mini-filter.js';

// The item shown in the side panel ({ kind: 'unit', id } or { kind: 'mini', slug }) and the level its stats preview.
export const panel = { open: null, previewLevel: null };
const tag = (name) => `<span class="tag-pill">${iconImage(TAG_ICONS[name], name)}${esc(name)}</span>`;
function statRows(m, level) {
  return Object.entries(m.stats).map(([k, v]) => {
    const val = Array.isArray(v) ? v[Math.min(v.length, level) - 1] : v;
    return `<tr><td>${esc(k)}</td><td>${esc(typeof val === 'number' ? fmt(val) : val)}</td></tr>`;
  }).join('');
}

function armyEditor(u, m) {
  const A = RULES.armySlots;
  const slots = armyOf(u);
  const cells = slots.map((s, i) => {
    const t = A.tiers[s.tier];
    // what this slot may take (lib/army-slots.js)
    const choice = slotChoices(slots, i, m, A);
    const isLeaderSlot = choice.kind === 'leader';
    // (what a screen reader calls it: the slots count from zero, which the page never shows)
    const slotName = isLeaderSlot ? 'Leader slot' : s.type ? `${s.type} slot` : `Slot ${i}`;
    const typeCtl = isLeaderSlot
      ? `<div class="slot-type">${iconImage(TAG_ICONS.Leader, 'Leader')}Leader</div>`
      : choice.kind === 'locked'
        ? `<div class="slot-type" title="Set by this leader">${iconImage(TAG_ICONS[s.type], s.type)}${esc(s.type)} <span
          class="lock" role="img" aria-label="Set by this leader">🔒</span></div>`
        : `<label class="slot-type">${s.type ? iconImage(TAG_ICONS[s.type], s.type) : ''}
          <select data-army-type="${i}" aria-label="${slotName} type">${choice.blank
            ? '<option value="">Type…</option>' : ''}${choice.options.map((o) =>
            `<option ${o === s.type ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
    const tierBtns = A.tiers.map((tt, k) => `<button class="tier-button" style="--type-color:${tt.color}"
      aria-pressed="${k === s.tier}" data-army-tier-slot="${i}" data-army-tier="${k}"
      aria-label="${slotName} tier ${tt.name}"
      title="${tt.name}${tt.bonus ? `: +${plural(tt.bonus, 'level')} for a matching mini` : ''}">${tt.name[0]}</button>`).join('');
    // (a small toggle beside the type, so the Boost slot is as tall as the others)
    const boostCtl = i === A.boostSlot
      ? `<button class="boost-button" aria-pressed="${s.boost}" data-army-boost="${i}" aria-label="Boost"
        title="Boost: the mini here plays at XP level ${RULES.maxXpLevel}">⚡</button>`
      : '';
    return `<div class="slot${isLeaderSlot ? ' leader-slot' : ''}${s.boost ? ' boosted' : ''}" style="--type-color:${t.color}">
      <div class="slot-head">${typeCtl}${boostCtl}</div>
      <div class="slot-tier">${t.name}${t.bonus ? ` · +${plural(t.bonus, 'level')}` : ''}${s.boost
        ? ` · XP level ${RULES.maxXpLevel}` : ''}</div>
      <div class="tier-btns">${tierBtns}</div>
    </div>`;
  }).join('');
  const a = diamondSlots([u]);
  return `<h3>Army slots</h3>
    <div class="army-grid">${cells}</div>
    <div class="small">${m.fixedArmySlots ? 'Top row fixed for this leader (the third can become Wildcard). '
      : 'This leader\'s top row isn\'t known yet, so every slot is editable. '}Copy the tiers from the game's Army
      screen. Bronze to Gold come from Dungeons, Sieges and Raids; Gold to Diamond costs ${a.cost} ${currencyName('valor')}.</div>
    <div class="note">${a.notDiamond === 0
      ? `All ${a.slots} slots are Diamond.`
      : `${a.diamonds}/${a.slots} Diamond · ${plural(a.goldReady, 'Gold slot')} ready ·
        ${fmt(a.notDiamond * a.cost)} ${currencyName('valor')} to make this army all Diamond`}</div>`;
}

async function saveArmy(u, slots) {
  try {
    await save('/api/army', { account: state.account, unitId: u.id, slots });
    if (panel.open) renderDrawer(); // (it may have been closed meanwhile)
  } catch (err) {
    // (a type picked that wasn't kept goes back: the panel is drawn again from what is saved)
    if (panel.open) renderDrawer();
    alertDialog(err.message, { title: 'Not saved' });
  }
}

// Changes to a unit's army slots are saved one at a time, each built on the slots the last change left (the page shows
// what was saved only once a save is done, so two quick clicks would otherwise both start from the old slots).
let armySaving = Promise.resolve();
let armyPending = null; // { id, slots }: the slots of a unit until its last change is saved
function changeArmy(u, change) {
  const slots = armyPending?.id === u.id ? structuredClone(armyPending.slots) : armyOf(u);
  change(slots);
  armyPending = { id: u.id, slots };
  armySaving = armySaving.then(() => saveArmy(u, slots)).finally(() => {
    if (armyPending?.slots === slots) armyPending = null;
  });
  return armySaving;
}

function drawerHead(u, m) {
  return `<button class="close" data-close aria-label="Close" title="Close">✕</button>
  <div class="drawer-head${u ? '' : ' not-owned'}" style="--rarity-color:${u ? rarityColor(u.rarity) : 'var(--line)'}">
    ${m ? `<img ${LAZY} src="/static/${m.art}" alt="">` : '<div class="art unknown">?</div>'}
    <div><h2 id="drawerTitle">${esc(m ? m.name : unitName(u))}</h2>
    <div class="muted">${m ? `${m.category} · ${m.cost} gold` : esc(NOT_IN_DATA_LABEL)}</div>
    ${m ? `<div class="tags">${u ? '' : '<span class="tag-pill not-owned-tag">Not owned</span>'}${
      [...factionsOf(m), ...String(m.role).split(',')].map(tag).join('')}</div>` : ''}
    ${u && !u.synthetic ? `<div class="muted">${rarityName(u.rarity)} · level ${totalLevel(u)}</div>` : ''}</div></div>`;
}

/** Level, XP, stars and talent slots of an owned unit. */
function progressSection(u) {
  const slots = talentSlots(u);
  const up = nextUpgrade(u);
  // (the level's parts: lib/mini-panel.js)
  const lv = levelOf(u);
  const leaderSlot = lv.leaderTier ? ` + ${lv.leaderBonus} Leader slot (${lv.leaderTier})` : '';
  const nextTalent = u.talents < slots
    ? ` · next costs ${fmt(RULES.talentCostCoins)} ${currencyName('coins')} (have ${fmt(balance('coins'))})` : '';
  return `<h3>Progress</h3><dl class="key-values">
    <dt>Level</dt><dd><b>${lv.total}</b> <span class="small muted">= XP level ${lv.xpLevel} + ${lv.rarity} rarity +
      ${plural(lv.talents, 'talent')}${leaderSlot}</span></dd>
    <dt>XP</dt><dd>${u.xpLevel >= RULES.maxXpLevel ? 'Max XP level'
      : `${fmt(u.xp)} / ${fmt(u.xpNeeded)} · ${fmt(xpToMax(u))} XP to level ${RULES.maxXpLevel}`}</dd>
    <dt>Stars</dt><dd>${up ? `${u.stars} / ${up.stars}` : `${u.stars} (max rarity)`}</dd>
    <dt>Talent slots</dt><dd>${u.talents} bought of ${slots} unlocked${nextTalent}</dd>
  </dl>`;
}

/** What the next rarity costs and whether the account has it. */
function upgradeSection(u, up) {
  const have = (ok, text) => `<span class="${ok ? 'text-good' : 'text-warn'}">${text}</span>`;
  const slotsNow = talentSlotsAt(u.rarity, miniOf(u), RULES);
  const slotsNext = talentSlotsAt(up.to, miniOf(u), RULES);
  return `<h3>Next upgrade: ${rarityName(up.to)}</h3><div class="note">
    ${have(up.starsOk, `${up.stars} stars (have ${u.stars})`)} ·
    ${have(up.arcOk, `${fmt(up.arcEnergy)} ${currencyName('arcEnergy')} (have ${fmt(balance('arcEnergy'))})`)}
    ${up.core ? ` · ${have(up.coreOk, `1 ${coreName(up.core)} (have ${fmt(balance(up.core))})`)}` : ''}
    <br><b>${up.ready ? 'Ready to upgrade' : 'Not ready yet'}</b> · +1
    level${slotsNext > slotsNow ? ` and talent slot ${slotsNext}` : ' (no new talent slot)'}</div>`;
}

/** The mini's talents, with the ones the player picked ticked. */
function talentsSection(u, m) {
  // (which count as ticked, and whether some are to be ticked: lib/game-rules.js, as the card and the summary say)
  const mine = u ? unitTalents(u) : null;
  const picks = new Set(mine ? mine.picks : []);
  const owned = mine ? mine.owned : 0;
  // (which note: lib/mini-panel.js)
  const note = {
    // (Not in game data yet is named only while something waits there, as on the Collection's card)
    notOwned: `<div class="note">You don't own this mini${state.units.some((x) => !x.slug)
      ? ', or your copy is still waiting under Not in game data yet' : ''}.</div>`,
    all: '<div class="note">You own every talent for this mini, so they\'re all ticked automatically.</div>',
    noneYet: '<div class="note">No talents bought yet. A slot is open, and talents appear in the G.R.I.D.</div>',
    locked: '<div class="note">No talents bought yet. Upgrade to Uncommon to unlock the first slot.</div>',
    tick: `<div class="note warn">The game says you bought ${plural(owned, 'talent')} for this mini.
      Tick which ${owned === 1 ? 'one' : 'ones'}.</div>`,
    untick: `<div class="note warn">The game says you bought ${plural(owned, 'talent')} for this mini, but more are
      ticked. Untick the ones you didn't pick.</div>`,
  }[talentNote(u, mine, u ? talentSlots(u) : 0)] || '';
  return `<h3>Talents</h3>${note}` + m.talents.map((t, i) => {
    const checked = picks.has(i);
    const disabled = !mine || !talentTickable(mine, i);
    // (all owned: a gold tick, not a greyed-out box that looks broken; a mini not owned has nothing to tick)
    const box = !mine ? '' : mine.all ? '<span class="talent-owned" title="Owned">✓</span>'
      : `<input type="checkbox" data-drawer-talent="${i}" ${checked ? 'checked' : ''} ${disabled ? 'disabled' : ''}>`;
    return `<label class="talent ${checked ? 'picked' : ''}${mine ? '' : ' not-owned'}">
      ${box}
      <img ${LAZY} src="/static/${t.icon}" alt="">
      <div><b>${esc(t.name)}</b><div class="description small">${esc(t.description)}</div></div></label>`;
  }).join('');
}

/** A name and description, as used for traits (with an icon) and the leader ability. */
const traitRow = (name, description, icon = '') => `<div class="trait">${icon}<div><b>${esc(name)}</b>
  <span class="description small">${esc(description)}</span></div></div>`;

function statsSection(m, level) {
  return `<h3>Stats at level <span id="levelOutput">${level}</span></h3>
    <input type="range" min="1" max="${RULES.maxLevel}" value="${level}" data-preview-level aria-label="Level"
      title="Drag to see the stats at another level">
    <table class="stats-table">${statRows(m, level)}</table>`;
}

/** The side panel's sections for a unit (u) or a mini (m), in order. */
function drawerSections(u, m, level) {
  const parts = [drawerHead(u, m)];
  if (u && !m) {
    parts.push(`<h3>Which mini is this?</h3><div class="row">${unitNameForm(u)}</div>`);
  }
  if (m) parts.push(`<p class="description">${esc(m.description)}</p>`);
  if (u?.synthetic) {
    parts.push('<div class="note">Every player has this mini. It isn\'t stored in your save and has no levels, stars or '
      + 'talents to track.</div>');
  }
  if (u && !u.synthetic) {
    parts.push(progressSection(u));
    const up = nextUpgrade(u);
    if (up) parts.push(upgradeSection(u, up));
  }
  if (m?.talents.length) parts.push(talentsSection(u, m));
  if (m?.leaderAbility) parts.push(`<h3>Leader ability</h3>${traitRow(m.leaderAbility.name, m.leaderAbility.description)}`);
  if (u && isLeader(u)) parts.push(armyEditor(u, m));
  else if (m?.armySlotUpgrades?.length) {
    parts.push(`<h3>Army slot types</h3><div class="tags">${m.armySlotUpgrades.map(tag).join('')}</div>`);
  }
  if (m?.traits.length) parts.push('<h3>Traits</h3>' + m.traits.map((t) =>
    traitRow(t.name, t.description, iconImage(t.icon, t.name))).join(''));
  if (m) parts.push(statsSection(m, level));
  return parts.join('');
}

let closings = 0; // how often the panel was closed
let holding = false; // the level slider is held: a refresh would replace it and drop the drag
let drawAfter = false;
export function renderDrawer() {
  if (holding) {
    drawAfter = true;
    return;
  }
  // (a mini shown as not owned that the account has now, by unlocking it or by switching account, is shown as owned)
  if (panel.open?.kind === 'mini') {
    const owned = state.units.find((x) => x.slug === panel.open.slug && !x.synthetic);
    if (owned) panel.open = { kind: 'unit', id: owned.id };
  }
  const drawer = $('#drawer');
  const body = $('.drawer-body', drawer);
  const u = panel.open.kind === 'unit' ? state.units.find((x) => x.id === panel.open.id) : null;
  if (panel.open.kind === 'unit' && !u) return closeDrawer();
  const m = u ? miniOf(u) : BY_SLUG.get(panel.open.slug);
  const level = panel.previewLevel ?? (u && !u.synthetic ? Math.max(1, Math.min(totalLevel(u), RULES.maxLevel)) : 1);
  // The same mini drawn again keeps the scroll position and the focus; another one starts from the top, and so does
  // the same one after the panel was closed.
  redraw(body, () => {
    keepUnitChoices(body, () => { body.innerHTML = drawerSections(u, m, level); });
    body.scrollTop = 0;
  }, { name: `${closings} ${JSON.stringify(panel.open)}` });
  body.style.setProperty('--rarity-color', u ? rarityColor(u.rarity) : 'var(--line)');
  drawer.hidden = false;
}

// What the panel was opened from, so that closing it gives the focus back there: the element that was clicked (or had
// the focus), and, as the cards are drawn anew when the data changes, what names it (its data attributes) and the part
// of the page it is in, as a planner row and a card of the same mini have the same attributes
let opener = null;
const dataOf = (el) => (el?.attributes ? [...el.attributes].filter((a) => a.name.startsWith('data-'))
  .map((a) => `[${a.name}="${CSS.escape(a.value)}"]`).join('') : '');
export function openDrawer(open, from = document.activeElement) {
  if (!panel.open) opener = { el: from, selector: dataOf(from), part: from?.closest?.('[id]')?.id || '' };
  panel.open = open;
  panel.previewLevel = null;
  renderDrawer();
  // The keyboard goes into the panel: its close button first
  const body = $('.drawer-body');
  if (!body.contains(document.activeElement)) (body.querySelector('[data-close]') || body).focus();
}
function closeDrawer() {
  panel.open = null;
  closings++;
  $('#drawer').hidden = true;
  const back = opener?.el?.isConnected ? opener.el
    : opener?.selector && document.querySelector(`${opener.part ? `#${CSS.escape(opener.part)} ` : ''}${opener.selector}`);
  if (back) back.focus();
  opener = null;
}

const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),'
  + '[tabindex]:not([tabindex="-1"])';
/** Tab and Shift+Tab stay inside the panel while it is open, as the page behind it is out of reach. */
function keepFocusInside(e) {
  if (e.key !== 'Tab' || !panel.open || document.querySelector('dialog[open]')) return;
  const body = $('.drawer-body');
  const inside = [...body.querySelectorAll(FOCUSABLE)].filter((el) => !el.closest('[hidden]'));
  if (!inside.length) return;
  const first = inside[0], last = inside.at(-1);
  if (!body.contains(document.activeElement)) {
    e.preventDefault();
    first.focus();
  } else if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

async function saveUnitName(id, select) {
  if (!select.value) return;
  try {
    await save('/api/name', { kind: 'unit', id, value: select.value });
  } catch (e) { alertDialog(e.message, { title: 'Not saved' }); }
}

// The list in the panel that is open, if the player opened one: Esc is for it
let openList = null;

export function bindDrawer() {
  const body = $('.drawer-body');
  const unit = () => state.units.find((x) => x.id === panel.open.id);
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-unit-open],[data-mini-open],[data-unit-save],[data-close]');
    if (!t) return;
    if (t.dataset.unitOpen) openDrawer({ kind: 'unit', id: t.dataset.unitOpen }, t);
    else if (t.dataset.miniOpen) openDrawer({ kind: 'mini', slug: t.dataset.miniOpen }, t);
    else if (t.dataset.unitSave) saveUnitName(t.dataset.unitSave, $(`[data-unit-name="${t.dataset.unitSave}"]`, t.parentElement));
    else closeDrawer();
  });
  // (Save stays off until a mini is picked)
  document.addEventListener('change', (e) => {
    const select = e.target.closest?.('[data-unit-name]');
    const save = select && select.parentElement.querySelector(`[data-unit-save="${select.dataset.unitName}"]`);
    if (save) {
      save.disabled = !select.value;
      save.title = select.value ? 'Save which mini this is' : 'Pick which mini this is first';
    }
  });
  // (on the way down, so the panel takes Esc before anything else that closes with it, whichever was set up first;
  // a window open over the panel closes first)
  document.addEventListener('keydown', keepFocusInside);
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !panel.open || document.querySelector('dialog[open]')) return;
    // (Esc in an open list closes the list: the panel stays until the next one)
    if (e.target === openList) {
      openList = null;
      return;
    }
    e.preventDefault();
    closeDrawer();
  }, true);
  // (a list is open from a click on it until a pick, a click elsewhere or Esc; the keys that open it do too)
  body.addEventListener('mousedown', (e) => { if (e.target.matches('select')) openList = openList === e.target ? null : e.target; });
  body.addEventListener('keydown', (e) => {
    if (e.target.matches('select') && (e.key === 'Enter' || e.key === ' ' || e.key === 'F4' || (e.altKey && e.key === 'ArrowDown'))) {
      openList = e.target;
    }
  });
  body.addEventListener('change', () => { openList = null; });
  body.addEventListener('focusout', () => { openList = null; });
  // The level slider previews the stats at another level; while it is held a refresh waits.
  body.addEventListener('pointerdown', (e) => { if (e.target.matches('[data-preview-level]')) holding = true; });
  const letGo = () => {
    if (!holding) return;
    holding = false;
    if (drawAfter && panel.open) renderDrawer();
    drawAfter = false;
  };
  document.addEventListener('pointerup', letGo);
  document.addEventListener('pointercancel', letGo);
  body.addEventListener('input', (e) => {
    if (!e.target.matches('[data-preview-level]')) return;
    panel.previewLevel = Number(e.target.value);
    $('#levelOutput').textContent = panel.previewLevel;
    const m = panel.open.kind === 'unit' ? miniOf(unit()) : BY_SLUG.get(panel.open.slug);
    $('.stats-table').innerHTML = statRows(m, panel.previewLevel);
  });
  // A leader's army slots: tier and Boost buttons, type selects.
  body.addEventListener('click', (e) => {
    const b = e.target.closest('[data-army-tier-slot],[data-army-boost]');
    if (!b || panel.open?.kind !== 'unit') return;
    changeArmy(unit(), (slots) => {
      if (b.dataset.armyBoost) slots[Number(b.dataset.armyBoost)].boost = !slots[Number(b.dataset.armyBoost)].boost;
      else slots[Number(b.dataset.armyTierSlot)].tier = Number(b.dataset.armyTier);
    });
  });
  body.addEventListener('change', async (e) => {
    if (panel.open?.kind !== 'unit') return;
    if (e.target.matches('[data-army-type]')) {
      changeArmy(unit(), (slots) => { slots[Number(e.target.dataset.armyType)].type = e.target.value; });
    } else if (e.target.matches('[data-drawer-talent]')) {
      const u = unit();
      const picks = [...body.querySelectorAll('[data-drawer-talent]:checked')].map((x) => Number(x.dataset.drawerTalent));
      try {
        await save('/api/talents', { account: state.account, unitId: u.id, picks });
        if (panel.open) renderDrawer();
      } catch (err) {
        // (the tick that wasn't kept goes back: the panel is drawn again from what is saved)
        if (panel.open) renderDrawer();
        alertDialog(err.message, { title: 'Not saved' });
      }
    }
  });
}
