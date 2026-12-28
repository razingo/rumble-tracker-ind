// The Army tab's two pools, Leaders and Units & Spells: their filters, sorting and cards.
import { builder, draftLeader } from './army-draft.js';
import { allTraits, toggleIn, iconImage, filterChip } from './page-parts.js';
import { $, store, TAG_ICONS, FAMILIES, state, LAZY, smallArt } from './core.js';
import { esc } from './lib/format.js';
import { passesFilter, shownChoices } from './lib/mini-filter.js';
import { redraw } from './redraw.js';
import { traitPicker } from './trait-picker.js';
import { rarityColor, miniOf, armyOf, totalLevel } from './units.js';
import { slotMatches } from './lib/army-slots.js';
import { factionsOf } from './lib/mini-filter.js';
import { isLeaderMini } from './lib/game-rules.js';

const POOL_DEFAULT = { leaders: { q: '', fam: [], traits: [], traitMode: 'all', sort: 'level' },
  units: { q: '', fam: [], type: [], traits: [], traitMode: 'all', sort: 'level' } };

export function pools() {
  if (!builder.pools) {
    const s = store.get('armyPools', {});
    builder.pools = { leaders: { ...POOL_DEFAULT.leaders, ...s.leaders, q: '' }, units: { ...POOL_DEFAULT.units, ...s.units, q: '' } };
  }
  return builder.pools;
}

const clearTitle = (active) => (active ? 'Show every card again' : 'No filters are on');
export const savePools = () => store.set('armyPools', builder.pools);

/** The current leader's slots (1-6) this mini matches, Wildcard slots only when asked for. */
export function matchingSlots(m, includeWildcard = false) {
  const L = draftLeader();
  if (!L || !m) return [];
  return armyOf(L).map((s, i) => (i > 0 && (includeWildcard || s.type !== 'Wildcard') && slotMatches(s.type, m)
    ? i : null)).filter((x) => x != null);
}

const inPool = (kind) => (m) => (kind === 'leaders') === isLeaderMini(m);
/** The factions of a pool's minis, which get a filter button (the minis every player has are not in the pools). */
function poolFactions(kind) {
  const here = new Set(state.units.filter((u) => !u.synthetic).map(miniOf).filter((m) => m && inPool(kind)(m)).flatMap(factionsOf));
  return FAMILIES.filter((f) => here.has(f));
}
/** The factions a pool is filtered by: the chosen ones that have a button. */
const chosenFactions = (kind) => shownChoices(pools()[kind].fam, poolFactions(kind));
function poolItems(kind) {
  const p = pools()[kind];
  const d = builder.draft;
  const used = new Set([d.leader, ...d.minis].filter(Boolean));
  const offered = poolFactions(kind);
  const items = state.units
    .map((u) => ({ u, m: miniOf(u) }))
    .filter(({ u, m }) => m && !u.synthetic && inPool(kind)(m))
    // (the same filter as the Collection's: lib/mini-filter.js; the Leaders pool has no type buttons)
    .filter(({ m }) => passesFilter(m, { types: kind === 'leaders' ? [] : p.type, factions: p.fam, traits: p.traits,
      traitMode: p.traitMode, name: p.q }, { offered }))
    .map((x) => ({ ...x, used: used.has(x.u.slug), level: totalLevel(x.u),
      slots: kind === 'units' ? matchingSlots(x.m) : [] }));
  const by = {
    level: (a, b) => b.level - a.level || a.m.name.localeCompare(b.m.name),
    name: (a, b) => a.m.name.localeCompare(b.m.name),
    cost: (a, b) => a.m.cost - b.m.cost || a.m.name.localeCompare(b.m.name),
    match: (a, b) => b.slots.length - a.slots.length || b.level - a.level,
  }[p.sort] || ((a, b) => b.level - a.level);
  return items.sort(by);
}

function poolCard(x, kind) {
  const { u, m } = x;
  const L = draftLeader();
  const tip = kind === 'units' && L ? (x.slots.length ? `Matches slot ${x.slots.join(', ')}` : 'No matching slot') : '';
  return `<button class="pool-card${x.used ? ' used' : ''}${x.slots.length ? ' fits' : ''}" draggable="true"
    data-pool-slug="${u.slug}" data-pool-kind="${kind}" style="--rarity-color:${rarityColor(u.rarity)}"
    aria-label="${esc(m.name)}, cost ${m.cost}, level ${x.level}"
    title="${esc(m.name)} · level ${x.level} · costs ${m.cost} gold${tip ? ` · ${tip}` : ''}${x.used ? ' · in this army' : ''}">
    <img ${LAZY} src="/static/${smallArt(m)}" alt="">
    <span class="pool-cost">${m.cost}</span>
    <span class="pool-name">${esc(m.name)}</span>
    <span class="pool-level">${x.level}</span>
  </button>`;
}

/** Whether a pool is searched or filtered, for its Clear filters button. */
export function poolFiltered(kind) {
  const p = pools()[kind];
  return !!(p.q || chosenFactions(kind).length || p.type?.length || p.traits.length);
}
/** Draws a pool. Its list starts from the top, unless the whole tab is being drawn again (renderArmy). */
export function renderPool(kind) {
  const el = $(`#pool-${kind}`);
  if (!el) return;
  const p = pools()[kind];
  const inKind = inPool(kind);
  const famChips = poolFactions(kind).map((f) => filterChip({ label: iconImage(TAG_ICONS[f], f), on: p.fam.includes(f),
    attrs: { 'data-pool-family': f, 'data-pool': kind }, title: f, small: true }));
  const typeChips = kind === 'units' ? [['Unit', 'Units'], ['Spell', 'Spells']].map(([k, label]) => filterChip({ label,
    on: p.type.includes(k), attrs: { 'data-pool-type': k, 'data-pool': kind }, small: true })).join('') : '';
  const sorts = [['level', 'Level'], ['name', 'Name'], ['cost', 'Cost'], ...(kind === 'units' ? [['match', 'Fits slots']] : [])];
  // traits present in this pool
  const inPane = new Set(state.units.map(miniOf).filter((m) => m && inKind(m)).flatMap((m) => m.traits.map((t) => t.name)));
  const traits = allTraits().filter((t) => inPane.has(t.name));
  const picker = traitPicker({
    scope: kind, traits, filter: p, open: builder.poolTraitOpen === kind, query: builder.poolTraitQ[kind] || '',
    label: `Traits${p.traits.length ? ` (${p.traits.length})` : ''}`, buttonClass: 'chip small-chip',
  });
  // (a filter that was clicked keeps the focus)
  redraw(el, () => {
    // (the sort sits by the search in both pools, so the filters below can wrap as they need)
    el.innerHTML = `<div class="pool-head">
        <h2>${kind === 'leaders' ? 'Leaders' : 'Units & Spells'}</h2>
        <div class="pool-head-tools">
          <input class="pool-search" type="search" data-pool-search="${kind}" placeholder="Search…"
            aria-label="Search ${kind === 'leaders' ? 'leaders' : 'units and spells'}" title="Search by name"
            value="${esc(p.q)}">
          <select data-pool-sort="${kind}" aria-label="Sort" title="Sort the cards">${sorts.map(([k, l]) =>
            `<option value="${k}" ${p.sort === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
        </div>
      </div>
      ${(() => {
        const active = poolFiltered(kind);
        const clearBtn = `<button class="chip small-chip clear-filters" data-pool-clear="${kind}"
          ${active ? '' : 'disabled'} title="${clearTitle(active)}"><span aria-hidden="true">✕</span> Clear filters</button>`;
        if (kind !== 'leaders') return `<div class="pool-filters">${typeChips}${famChips.join('')}${picker}${clearBtn}</div>`;
        // The Leaders pool is narrow: its factions on one row, the traits and Clear filters on the next.
        return `<div class="pool-filters pool-filters-rows">
          <div class="pool-filter-row">${famChips.join('')}</div>
          <div class="pool-filter-row">${picker}${clearBtn}</div>
        </div>`;
      })()}
      <div class="pool-well"><div class="pool-grid" id="pool-grid-${kind}"></div></div>`;
    renderPoolGrid(kind);
  });
  $(`#pool-grid-${kind}`).scrollTop = 0;
}

export function renderPoolGrid(kind) {
  const grid = $(`#pool-grid-${kind}`);
  if (!grid) return;
  const items = poolItems(kind);
  grid.innerHTML = items.map((x) => poolCard(x, kind)).join('')
    || '<p class="muted small">No minis match. Clear the filters to see them all.</p>';
  if (!grid.dataset.fadeBound) {
    grid.dataset.fadeBound = '1';
    grid.addEventListener('scroll', () => poolFade(grid), { passive: true });
    // Also on first display and on resize.
    if (window.ResizeObserver) new ResizeObserver(() => poolFade(grid)).observe(grid);
  }
  poolFade(grid);
}

/** Marks the pool edges that have more beyond them, which CSS fades. */
function poolFade(grid) {
  const up = grid.scrollTop > 2;
  const down = grid.scrollTop + grid.clientHeight < grid.scrollHeight - 2;
  const more = up && down ? 'both' : up ? 'top' : down ? 'bottom' : '';
  if (grid.dataset.more !== more) grid.dataset.more = more;
}

/** Changes a pool's filters, remembers them and redraws the pool. */
export function updatePool(kind, change) {
  change(pools()[kind]);
  savePools();
  renderPool(kind);
}

/**
 * Clicks on a pool's filters and tiles: `add(slug, kind)` takes a tile's mini. Returns false when the click wasn't one
 * of them.
 */
export function poolClick(t, add) {
  const kind = t.dataset.pool;
  if (t.dataset.poolSlug) add(t.dataset.poolSlug, t.dataset.poolKind);
  else if (t.dataset.poolFamily) updatePool(kind, (p) => toggleIn(p.fam, t.dataset.poolFamily));
  else if (t.dataset.poolType) updatePool(kind, (p) => toggleIn(p.type, t.dataset.poolType));
  // Clear filters keeps the sort and the trait match mode.
  else if (t.dataset.poolClear) updatePool(t.dataset.poolClear,
    (p) => Object.assign(p, { q: '', fam: [], traits: [], ...(p.type ? { type: [] } : {}) }));
  else return false;
  return true;
}
