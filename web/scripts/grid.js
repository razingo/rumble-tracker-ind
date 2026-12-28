// G.R.I.D. tab: the current grid, when it refreshes, and which minis are on cooldown. A mini isn't offered again until
// a number of other minis have been (the numbers are store.json's). The cooldowns come from the grids the
// tracker has seen (grid_history.json).
import { currencyChip } from './page-parts.js';
import { $, imageUrl, RULES, MINIS, BY_SLUG, state, ui, LAZY, smallArt } from './core.js';
import { STORE, loadStore } from './shop-table.js';
import { cooldownLimits as limitsOf, specialSlugs as specialsOf, gridCooldowns as cooldownsOf } from './lib/planning.js';
import { SECOND, HOUR, DAY } from './lib/constants.js';
import { esc, fmt, plural, dateTime, dayWithYear, weekdayTime, NOT_IN_DATA, NOT_IN_DATA_LABEL } from './lib/format.js';
import { countdown } from './tick.js';
import { redraw } from './redraw.js';
import { rarityColor, ownedUnit, gridRarityOf, totalLevel } from './units.js';
import { newMiniName, isLeaderMini } from './lib/game-rules.js';


const isLeaderSlug = (slug) => isLeaderMini(BY_SLUG.get(slug));

// Which minis are held back, and for how long, is worked out in lib/planning.js from the grids seen so far.
const cooldownLimits = () => limitsOf(STORE);
const specialSlugs = () => specialsOf(state.gridHistory, STORE);
const gridCooldowns = () => cooldownsOf(state.gridHistory, STORE, isLeaderSlug);

function gridSlot(s) {
  if (s.bought) return '<div class="grid-slot bought"><span>Bought</span></div>';
  if (s.xpBoost) {
    const x = STORE.xpBoosts[s.xpBoost] || {};
    return `<div class="grid-slot xp"><div class="grid-art xp-art">${x.icon
      ? `<img ${LAZY} src="${imageUrl('store', x.icon)}" alt="">` : 'XP'}</div><div
      class="grid-name">${esc((x.name || 'XP boost').replace(/!$/, ''))}</div>
      <div class="grid-price">${x.coins != null ? `${fmt(x.coins)} <span class="gold">●</span>` : ''}</div></div>`;
  }
  const m = BY_SLUG.get(s.slug);
  const own = ownedUnit(s.slug, { alwaysOwned: false });
  const price = STORE.gridRarity[s.rarity]?.coins;
  const rarity = gridRarityOf(STORE.gridRarity[s.rarity]?.name);
  return `<div class="grid-slot${m ? '' : ' unknown'}" style="--rarity-color:${rarityColor(Math.max(0, rarity.index))}">
    <div class="grid-art">${m ? `<img ${LAZY} src="/static/${smallArt(m)}" alt="">` : '?'}</div>
    <div class="grid-name"${m ? '' : ` title="${esc(NOT_IN_DATA_LABEL)}"`}>${esc(m?.name || newMiniName(s.mini || '?'))}</div>
    <div class="grid-meta">${esc(rarity.label)}${own ? ` · <span class="text-good">Level ${totalLevel(own)}</span>` : m
      ? ' · <span class="text-warn">not owned</span>' : ''}</div>
    <div class="grid-price">${price != null ? `${fmt(price)} <span class="gold">●</span>` : ''}</div>
  </div>`;
}

function gridHeader(shop, currencies) {
  const running = state.gameRunning !== false;
  const refresh = shop.grid.refresh;
  // (a save without a refresh time says nothing about when)
  // ("refreshing now" is only true while the game runs: a closed game shows the grid it last saw)
  const timer = !refresh ? '' : Date.parse(refresh) > Date.now() ? `Refreshes in <b>${countdown(Date.parse(refresh))}</b>`
    : running ? 'Refreshing now. <span class="muted small">Open the shop in the game to see the new grid.</span>'
      : 'The game is closed, so this is the grid it last saved. <span class="muted small">Open the game to see the new one.</span>';
  return `<section class="panel grid-head">
    <h2>G.R.I.D.</h2>
    <span class="grid-timer">${timer}</span>
    <span class="muted small">${refresh ? `${esc(weekdayTime(refresh))} · ` : ''}every
      ${plural(Math.round((STORE.rules?.refreshSeconds || DAY / SECOND) * SECOND / HOUR), 'hour')}</span>
    ${currencies.length ? `<div class="currencies grid-currencies">${currencies.map(currencyChip).join('')}</div>` : ''}
  </section>`;
}

/** A mini as a small chip with its picture. `extra` follows the name. */
function miniChip(m, slug, { cls = '', title = m?.name || slug, extra = '' } = {}) {
  const art = m ? `<img ${LAZY} src="/static/${smallArt(m)}" alt="">` : '';
  const owned = ownedUnit(slug, { alwaysOwned: false }) ? '' : ' not-owned';
  return `<span class="cooldown-chip${cls}${owned}" title="${esc(title)}${owned ? ' · not owned' : ''}">${art}<span>${
    esc(m?.name || slug)}</span>${extra}</span>`;
}

function cooldownPanel(cooldowns, history) {
  const limits = cooldownLimits();
  // the special leaders are named once the grids seen so far have shown all of them
  const names = [...specialSlugs()].map((slug) => BY_SLUG.get(slug)?.name).filter(Boolean);
  const specials = names.length && names.length === (STORE.rules?.specialMinis || []).length ? names : [];
  const since = history[0]?.seen;
  // (the page is sent the latest grids only, so the count and date are those of what it was sent)
  const basis = history.length === 1 ? 'the 1 grid' : `the last ${plural(history.length, 'grid')}`;
  const cooling = [...cooldowns.entries()].sort((x, y) => x[1].place - y[1].place);
  const eligible = MINIS.filter((m) => !m.alwaysOwned && !cooldowns.has(m.slug)).sort((x, y) => x.name.localeCompare(y.name));
  const coolingChip = ([slug, c]) => miniChip(BY_SLUG.get(slug), slug, {
    title: `First seen ${dateTime(c.lastSeen)} · back after ${c.limit - c.place} more ${c.leader ? 'leaders' : 'minis'}`,
    extra: `<b>${c.limit - c.place}</b>`,
  });
  return `<section class="panel">
    <div class="section-head"><h2>On cooldown</h2><span class="muted small">${plural(cooling.length, 'mini')}</span></div>
    <p class="muted small">A mini comes back only after ${limits.mini} other minis have been offered (leaders ${limits.leader},
      ${specials.length ? esc(specials.join(', ')) : 'special leaders'} ${limits.special}). The number is how many are still
      to go, at most.${history.length ? ` Based on ${basis}, since ${esc(dayWithYear(since))},
      so the list may be incomplete at first.` : ''}</p>
    <div class="cooldown-list">${cooling.length ? cooling.map(coolingChip).join('')
      : '<span class="muted">No minis are cooling down yet. They are listed here once the tracker has seen a grid.</span>'}</div>
    <details class="cooldown-eligible"><summary>Can be offered: ${plural(eligible.length, 'mini')}</summary>
      <div class="cooldown-list">${eligible.map((m) => miniChip(m, m.slug, { cls: ' small' })).join('')}</div>
    </details>
  </section>`;
}

/** What a grid offered, as pictures: minis (a "?" for one the game data doesn't have yet), or the XP boost's icon. */
function historyItem(x) {
  const m = x.slug && BY_SLUG.get(x.slug);
  // (the ring shows the rarity it was offered at, as on the board)
  const ring = x.rarity == null ? ''
    : ` style="--rarity-color:${rarityColor(Math.max(0, gridRarityOf(STORE.gridRarity[x.rarity]?.name).index))}"`;
  if (m) return `<img ${LAZY} src="/static/${smallArt(m)}" alt="${esc(m.name)}" title="${esc(m.name)}"${ring}>`;
  // (a mini the game data doesn't have yet: as on the board)
  if (x.mini) {
    return `<span class="history-new"${ring} title="${esc(newMiniName(x.mini))} ${NOT_IN_DATA}">?</span>`;
  }
  const boost = STORE.xpBoosts[x.xpBoost];
  return boost?.icon
    ? `<img ${LAZY} class="history-xp-image" src="${imageUrl('store', boost.icon)}" alt="${esc(boost.name)}" title="${esc(boost.name)}">`
    : `<span class="history-xp" title="${esc(boost?.name || 'XP boost')}">XP</span>`;
}

function historyPanel(history) {
  const list = [...history].reverse().slice(0, 30).map((g) => `<li><span class="muted small">${esc(dateTime(g.seen))}</span>
    <span class="history-items">${g.items.map(historyItem).join('')}</span></li>`).join('');
  return `<section class="panel grid-hist">
    <div class="section-head"><h2>Grids seen</h2><span class="muted small">newest first, the last 30</span></div>
    ${history.length ? `<ol>${list}</ol>` : '<p class="muted">No grids seen yet. Each new grid the tracker sees is listed here.</p>'}
  </section>`;
}

export async function renderGridTab() {
  const page = $('#tab-grid');
  if (!page || !state) return;
  try {
    await loadStore();
  } catch (err) {
    page.innerHTML = `<div class="panel muted">${esc(err.message)}</div>`;
    return;
  }
  if (ui.tab !== 'grid') return;
  const shop = state.shop;
  if (!shop) {
    page.innerHTML = '<div class="panel muted">No G.R.I.D. in the saved data for this account yet. Open the shop in the game.</div>';
    return;
  }
  // The G.R.I.D. currencies the account has.
  const currencies = (RULES.gridCurrencyIds || []).map((id) => state.currencies.find((c) => c.id === id && c.name)).filter(Boolean);
  const history = state.gridHistory || [];
  // ("Can be offered" stays open or closed, and keeps the focus when the keyboard opened or closed it)
  redraw(page, () => {
    page.innerHTML = `${gridHeader(shop, currencies)}
      <div class="grid-layout">
        <section class="panel"><div class="grid-board">${shop.grid.rows.map((row) => row.map(gridSlot).join('')).join('')}</div></section>
        ${cooldownPanel(gridCooldowns(), history)}
      </div>
      ${historyPanel(history)}`;
  });
}

