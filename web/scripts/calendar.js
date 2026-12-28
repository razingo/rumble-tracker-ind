// Calendar tab: the event schedules from gamedata/events.json and the events the save reports as running.
import { $, imageUrl, cachedTable, RULES, BY_SLUG, TAG_ICONS, state, ui, store, LAZY, smallArt } from './core.js';
import { save } from './data.js';
import { alertDialog } from './dialogs.js';
import { STORE, loadStore } from './shop-table.js';
import { DAY } from './lib/constants.js';
import { MONTH_NAMES, runsBetween as allRuns, eventsNow, ticketSlots as slotsShown, dailiesLeft, coinBonusPercent,
  rewardLook as lookFor, treeTotals as totalsOf, rewardPlan, nextPicks, timelineWindow, TIMELINE_DAYS, eventRows, monthSpans, barEdges,
  ruleText, repeatGroups, ordinal, runView, holdsSwitch, barBox } from './lib/calendar.js';
import { ticketsFor, eventName, isFreeGift } from './lib/game-rules.js';
import { offerTome, tomePicture, offerTitle, timedOffers, offerGroups, offerTimerWords, priceIcon,
  offerKnown } from './lib/shop.js';
import { esc, fmt, plural, when, dayOnly, dayWithYear, longDay, dailyResetLine, span } from './lib/format.js';
import { countdown, agoSpan } from './tick.js';
import { rewardKey, rewardPlanner } from './lib/reward-tree.js';
import { rewardLine, underPicture } from './lib/reward-text.js';
import { goalFor, openingPicks, goalState } from './lib/reward-goal.js';
import { rotationAt, rotationName, usableEvents } from './lib/schedule.js';
import { redraw } from './redraw.js';

let EVENTS = null; // { currencies: { A|B|C: saveId }, rotations: [...], events: [...] }
// (an event or rotation this version can't run is left out: usableEvents)
const loadEvents = cachedTable('/static/events.json', 'the event schedule', { parse: (t) => usableEvents(t).table,
  keep: (t) => { EVENTS = t; } });
// The event's ticket icon in events/, named by events.json
const eventIcon = (ev) => `/static/events/${ev.icon || 'generic'}.webp`;
const TIMELINE_RANGE = 120; // slider range in days, each way
const LANE = 30; // the height of a lane of bars on the timeline, in pixels (the track's own is in style.css)
// How far the timeline is shifted (in days), the event whose reward tree is open, and the rewards picked in it.
const view = storedView(store.get('calendarView', null));
const todayTitle = (offset) => (offset ? 'Back to today in the middle' : 'Already on today');

/**
 * The view as it was kept: how far the timeline is shifted, the event whose tree is open and its picks, and the account
 * they belong to. Anything that doesn't fit (a damaged value, one from another version) is left out.
 */
function storedView(kept) {
  const k = kept && typeof kept === 'object' ? kept : {};
  const text = (v) => (typeof v === 'string' && v ? v : null);
  const offset = Number.isInteger(k.offset) && Math.abs(k.offset) <= TIMELINE_RANGE ? k.offset : 0;
  const picks = Array.isArray(k.picks) ? k.picks.filter((p) => typeof p === 'string').slice(0, 200) : [];
  return { offset, tree: text(k.tree), picks: text(k.tree) ? picks : [], account: text(k.account) };
}
/** Keeps the view, for the next time the page loads. */
const keepView = () => store.set('calendarView', { offset: view.offset, tree: view.tree, picks: view.picks, account: view.account });

// What the tab shows is worked out in lib/calendar.js and lib/shop.js, from the tables, the state and the time: the
// code here draws it.
const runsBetween = (from, to) => allRuns(EVENTS, from, to);

// Events and their tickets
const isLive = (ev) => (state?.activeEvents || []).includes(ev.saveId);
const nameOfMini = (slug) => BY_SLUG.get(slug)?.name;
// Tickets reset between events, so a balance belongs to the event that uses its slot now (lib/game-rules.js, which
// the notifications ask too).
const ticketBalance = (ev) => ticketsFor(ev, state?.currencies, { events: EVENTS, activeEvents: state?.activeEvents,
  now: Date.now() });

// Dungeon and raid rotations
const rotationColor = (rot, item) =>
  (rot.id === 'dungeonFamily' ? `var(--family-${String(item).toLowerCase()}, var(--event-default))` : rot.id === 'raid'
  ? (item.type === 'Siege' ? 'var(--event-siege)' : 'var(--event-raid)') : 'var(--event-dungeon)');
const rotationIcon = (rot, item) => (rot.id === 'dungeonFamily' && TAG_ICONS?.[item]
  ? `<img ${LAZY} class="rotation-icon" src="/static/${TAG_ICONS[item]}" alt="">` : '');

/** The account's Ankh, which continues a failed dungeon, for the Dungeon card. */
function ankhLine() {
  const c = state?.currencies?.find((x) => x.id === RULES.ankhId);
  const icon = RULES.currencyIcons?.[RULES.ankhId];
  const img = icon ? `<img ${LAZY} class="currency-icon" src="/static/${icon}" alt="">` : '';
  return `<div class="rotation-ankh" title="Used to continue failed dungeons">${img}${esc(c?.name || 'Ankh')}
    <b>${fmt(c?.balance ?? 0)}</b> <small class="muted">continues a failed dungeon</small></div>`;
}

function renderRotations(now) {
  const card = (rot) => {
    const cur = rotationAt(rot, now);
    const next = [1, 2, 3].map((k) => rotationAt(rot, cur.end + (k - 1) * rot.periodDays * DAY));
    return `<article class="rotation-card" style="--event-color:${rotationColor(rot, cur.item)}">
      <div class="card-label">${esc(rot.label)} <span class="muted">· every
        ${rot.periodDays === 7 ? 'week' : rot.periodDays % 7 ? `${rot.periodDays} days` : `${rot.periodDays / 7} weeks`}</span></div>
      <div class="rotation-now">${rotationIcon(rot, cur.item)}<b>${esc(rotationName(cur.item))}</b></div>
      <div class="time-highlight">Changes in ${countdown(cur.end, now)}</div>
      ${rot.id === 'dungeon' ? ankhLine() : ''}
      <div class="rotation-next">${next.map((x) => `<span title="${esc(when(x.start))}">${rotationIcon(rot, x.item)}${
        esc(rotationName(x.item))} <small>${esc(dayOnly(x.start))}</small></span>`).join('')}</div>
    </article>`;
  };
  return `<section class="panel">
    <div class="section-head"><h2>Dungeons, raids &amp;
    sieges</h2><span class="muted small">Rotations from the game files</span></div>
    <div class="cal-cards">${(EVENTS?.rotations || []).map(card).join('')}</div>
  </section>`;
}

// Shop offers
// a tome's icon (static/rewards)
function tomeIcon(name) {
  const picture = tomePicture(name);
  return picture ? `/static/rewards/${picture}.webp` : null;
}
// The save's timed store slots and limited offers, with titles and prices from static/store.json. Permanent packs
// have no timer and aren't listed.
function renderShopOffers(now) {
  const shop = state?.shop;
  if (!shop || !STORE) return '';
  const timed = timedOffers(shop, now);
  if (!timed.length) return '';
  const card = (o) => {
    const info = STORE.offers[o.offer] || {};
    const isFree = isFreeGift(info.name);
    const icon = info.cost && priceIcon(info.cost, EVENTS?.currencyNames, RULES.currencyIcons);
    const price = isFree ? 'Free' : info.cost ? `${fmt(info.cost.amount)}
      ${info.cost.coins ? '<span class="gold">●</span>' : `${icon ? `<img ${LAZY} class="currency-icon" src="/static/${esc(icon)}" alt="">`
        : ''}${
        esc(info.cost.currency || '')}`}` : info.realMoney ? 'Real money' : '';
    const minis = (o.slugs || []).map((s) => s && BY_SLUG.get(s)).filter(Boolean);
    // The offered minis' art, else the tome, else the offer's own picture.
    const tIcon = o.tome ? tomeIcon(offerTome(o, STORE)) : null;
    const art = minis.length ? minis.slice(0, 2).map((m) => `<img ${LAZY} src="/static/${smallArt(m)}" alt="">`).join('')
      : tIcon ? `<img ${LAZY} class="tome" src="${tIcon}" alt="">`
        : info.icon ? `<img ${LAZY} class="tome" src="${imageUrl('store', info.icon)}" alt="">`
          : `<span>${isFree ? '🎁' : '◆'}</span>`;
    // (an offer newer than the store table: its name, price and what its timer means are not known, so none is shown)
    const known = offerKnown(o, STORE);
    return `<article class="shop-card">
      <div class="shop-art">${art}</div>
      <div class="shop-body">
        <div class="cal-name">${esc(offerTitle(o, STORE, nameOfMini))}</div>
        ${known ? `<div class="time-highlight">${offerTimerWords(info.name)} ${countdown(Date.parse(o.expires), now)}</div>
        <div class="cal-dates">${esc(when(Date.parse(o.expires)))}${price ? ` · ${price}` : ''}</div>`
    : '<div class="cal-dates muted">Newer than the game data</div>'}
      </div>
    </article>`;
  };
  const groups = offerGroups(timed, STORE);
  return `<section class="panel">
    <div class="section-head"><h2>Shop offers</h2><span class="muted small">From your save · daily offers reset at ${
      esc(dailyResetLine(Date.now()))}</span></div>
    ${groups.map(([title, list]) => `${groups.length > 1 ? `<h3 class="shop-group">${title}</h3>` : ''}<div
      class="cal-cards">${list.map(card).join('')}</div>`).join('')}
  </section>`;
}

// Event currencies
function renderTickets(now) {
  const chips = slotsShown(EVENTS, state?.currencies, now).map(({ id, name, idle, balance, next, lead }) => {
    // Icon of the current or next event using these tickets.
    const icon = RULES.currencyIcons?.[id] ? `/static/${RULES.currencyIcons[id]}` : lead ? eventIcon(lead.ev) : null;
    // Between events the slot is idle; its old balance resets when the next event starts.
    // (an idle slot shows a dash where the balance goes, and fades)
    return `<div class="currency${idle ? ' idle' : ''}" title="${esc(name)}${idle ? ' · no event is using these tickets now' : ''}">
      ${icon ? `<img ${LAZY} class="currency-icon" src="${icon}" alt="">` : ''}<span>${esc(name)}</span><b>${idle ? '-' : fmt(balance)}</b>
      ${next.length ? `<small class="muted">next: ${esc(next.join(', '))}</small>` : ''}</div>`;
  }).join('');
  return `<div class="currencies cal-tickets">${chips}</div>`;
}

// Reward tree
function rewardImg(r, ev) {
  const mini = r.mini && BY_SLUG.get(r.mini);
  const art = mini && smallArt(mini);
  const src = art ? `/static/${art}` : r.icon ? imageUrl('rewards', r.icon) : eventIcon(ev);
  return `<img ${LAZY} class="${art ? 'mini-art' : ''}" src="${esc(src)}" alt="" data-image-fallback="${esc(eventIcon(ev))}">`;
}
/** The event's challenges, which pay its tickets, collapsed at first. */
function renderChallenges(ev) {
  const groups = ev.challenges || [];
  if (!groups.length) return '';
  const count = groups.reduce((s, g) => s + g.challenges.length, 0);
  const steps = (c) => (c.steps.length > 1
    ? `<span class="challenge-steps">${c.steps.map((x) => `<span title="${esc(x.title)}">${fmt(x.target)} →
      ${fmt(x.tickets)}</span>`).join('')}</span>`
    : c.steps[0] && c.steps[0].target > 1 ? `<span class="challenge-steps"><span>${fmt(c.steps[0].target)} →
      ${fmt(c.steps[0].tickets)}</span></span>` : '');
  const item = (c) => `<li><span>${esc(c.title)}</span>${steps(c)}<b>${fmt(c.total)}</b></li>`;
  const head = (g) => {
    if (g.kind === 'daily') return `Daily challenges · ${g.active} a day from ${g.poolSize}, about ${fmt(g.perDay)} tickets a day`;
    if (g.kind === 'weekly') return g.challenges.length > 1 ? 'Weekly challenges' : 'Weekly challenge';
    return `Event challenges · ${g.challenges.length}`;
  };
  return `<details class="tree-challenges">
    <summary>Challenges <span class="muted small">${count} · ${fmt(ev.challengeTickets || 0)} tickets in total</span></summary>
    ${groups.map((g) => `<h4>${head(g)}</h4><ul class="challenge-list${g.kind === 'daily'
      ? ' pool' : ''}">${g.challenges.map(item).join('')}</ul>`).join('')}
  </details>`;
}

/** How a reward is shown to this account (lib/calendar.js), with the amount as the tree writes it. */
function rewardLook() {
  const look = lookFor({ bonus: coinBonusPercent(state?.incomeBonuses, EVENTS), ownedAvatars: state?.ownedAvatars });
  return {
    ...look,
    // (how many, under the picture, as every tab writes it: lib/reward-text.js; coins with the account's bonus)
    amountText: (r) => esc(underPicture(r, r.amount ? look.coins(r) : r.amount)),
  };
}

function treeTotals(ev, rewards) {
  const { total, tickets, enough } = totalsOf(ev, rewards);
  return `<div class="tree-totals">
    <span><small>Collectable tickets</small><b>${tickets != null ? fmt(tickets) : '-'}</b></span>
    <span><small>Total rewards cost</small><b>${fmt(total)}</b></span>
    <span><small>Rewards</small><b>${rewards.length}</b></span>
    ${tickets != null ? `<span class="${enough ? 'text-good' : 'text-warn'}"><small>${enough
      ? 'Enough for everything' : 'Short of tickets for everything'}</small><b>${enough ? '✓' : fmt(total - tickets)}</b></span>` : ''}
  </div>`;
}

/** The event's reward goal, shown whatever is picked, with a way to remove it; nothing when it has none. */
function goalLine(ev) {
  const goal = state?.plans?.[ev.id];
  if (!goal) return '';
  // (the price from the game data now, which a game update may have changed since the goal was set)
  const now = goalState(goal, ev);
  const words = now.gone ? ', no longer in the game' : `, ${fmt(now.cost)} tickets${now.changed
    ? ` (the price changed from ${fmt(goal.cost)})` : ''}`;
  return `<p class="tree-goal-line"><span aria-hidden="true">🔔</span> Goal: <b>${esc(goal.label)}</b>${words}
    <button class="chip small-chip" data-tree-goal="clear" title="Stop the notification for this goal">Remove</button></p>`;
}

/** The goal button: a notification once the ticket balance reaches the path's cost. */
function goalButton(ev, plan) {
  const goal = state?.plans?.[ev.id];
  // (rewards that cost nothing have no tickets to wait for)
  if (!plan.cost) return '<span class="muted small">Free to claim now, so there is no goal to set.</span>';
  const gone = goal && goalState(goal, ev).gone;
  if (goalFor(goal, plan) && !gone) { // (the rewards picked now: reward-goal.js; the goal line above has Remove)
    return `<span class="chip small-chip"
      title="You'll get a notification when you have ${fmt(plan.cost)} tickets"><span aria-hidden="true">🔔</span> Goal set ·
      ${fmt(plan.cost)} tickets</span>`;
  }
  const label = plan.targets.length === 1 ? plan.targets[0].label : `${plan.targets.length} rewards`;
  // (an event has one goal: a goal for other rewards takes its place, which the button says)
  return `<button class="chip small-chip" data-tree-goal="set" data-tree-cost="${plan.cost}"
    data-tree-label="${esc(label)}" title="Get a notification when you have ${fmt(plan.cost)} tickets"><span aria-hidden="true">🔔</span>
      ${goal && !gone ? `Replace goal (was ${esc(goal.label)}) · ${fmt(plan.cost)} tickets`
    : `Notify me when I have ${fmt(plan.cost)} tickets`}</button>`;
}

/** The cheapest path to the picked rewards, with what it costs against the tickets the player has and can collect. */
function treePath(ev, plan, look) {
  const have = ticketBalance(ev);
  const dailies = dailiesLeft(ev, Date.now());
  const notes = [
    `${plural(plan.path.length, 'reward')} to claim`,
    have != null ? `you have ${fmt(have)} (${have >= plan.cost ? 'enough' : `${fmt(plan.cost - have)} short`})` : null,
    ev.challengeTickets != null
      ? `${plan.cost <= ev.challengeTickets ? 'fits within' : 'more than'} the ${fmt(ev.challengeTickets)} collectable` : null,
    dailies?.days ? `daily challenges still pay about ${fmt(dailies.tickets)} (${plural(dailies.days, 'daily reset')} left)`
      : null,
  ].filter(Boolean);
  const title = plan.targets.length === 1 ? `Cheapest path to ${esc(plan.targets[0].label)}`
    : `Cheapest path to all ${plan.targets.length} picks`;
  const item = (r0) => {
    const r = look.shown(r0);
    const swapped = r.swappedFrom ? ` <small class="muted">(owned ${esc(r.swappedFrom)})</small>` : '';
    return `<li class="${plan.picked.has(rewardKey(r0)) ? 'pick'
      : ''}">${rewardImg(r, ev)}<span>${esc(rewardLine(r, r.amount ? look.coins(r) : undefined))}${swapped}</span><b>${
        fmt(r0.cost || 0)}</b></li>`;
  };
  return `<div class="tree-path">
    <div class="tree-path-head"><b>${title}: ${fmt(plan.cost)} tickets</b>
      <span class="tree-path-actions"><button class="chip small-chip" data-tree-pick=""
        title="Clear the picked rewards">Clear</button>${goalButton(ev, plan)}</span></div>
    <div class="muted small">${notes.join(' · ')}</div>
    <ol>${plan.path.map(item).join('')}</ol>
  </div>`;
}

/** The tree: rewards at their row and column, with lines to the rewards they require. */
function treeGrid(ev, rewards, planner, plan, look) {
  const rows = Math.max(...rewards.map((r) => r.row)) + 1;
  const cols = Math.max(...rewards.map((r) => r.col)) + 1;
  const onPath = plan ? plan.claimed : new Set();
  const picked = plan ? plan.picked : new Set();
  const lines = rewards.flatMap((b) => planner.requirements(b).map((a) => {
    const cls = `${onPath.has(rewardKey(a)) && onPath.has(rewardKey(b)) ? 'on' : ''}${b.requireAll ? ' all' : ''}`;
    return `<line class="${cls}" x1="${a.col}" y1="${a.row + 0.5}" x2="${b.col}" y2="${b.row + 0.5}"/>`;
  })).join('');
  const node = (r0) => {
    const k = rewardKey(r0);
    const r = look.shown(r0);
    const solo = planner.cheapest([k]).cost;
    const title = `${r0.label}${look.swapNote(r0)}${r0.requireAll
      ? ' · needs all linked rewards above' : ''}${solo < Infinity ? ` · cheapest path ${fmt(solo)} tickets` : ''}`;
    const badge = r.swappedFrom ? '<span class="tree-tag owned" title="You own this, so you get its replacement.">Owned</span>'
      : r0.fallback && r0.kind === 'skin' ? '<span class="tree-tag maybe" title="Owned skins aren\'t in the save: if you own '
        + 'it, you get its replacement">?</span>' : '';
    const cls = `tree-node${r0.kind === 'avatar' || r0.kind === 'skin' ? ' cosmetic' : ''}${onPath.has(k)
      ? ' on-path' : ''}${picked.has(k) ? ' target' : ''}`;
    return `<div class="${cls}" data-tree-pick="${k}" role="button" tabindex="0" aria-pressed="${picked.has(k)}" aria-label="${esc(title)}"
      style="left:${(r0.col / cols) * 100}%;top:calc(${r0.row} * var(--tree-row))" title="${esc(title)}">
      <div class="tree-icon">${rewardImg(r, ev)}${badge}</div>
      <div class="tree-amt">${look.amountText(r)}</div>
      ${r0.cost != null ? `<div class="tree-cost">${fmt(r0.cost)}<img ${LAZY} src="${eventIcon(ev)}" alt=""></div>` : ''}
    </div>`;
  };
  return `<div class="tree-wrap${plan ? ' picking' : ''}" style="--rows:${rows}">
    <svg class="tree-lines" viewBox="0 0 ${cols} ${rows}" preserveAspectRatio="none" aria-hidden="true">${lines}</svg>
    <div class="tree-grid">${rewards.map(node).join('')}</div>
  </div>`;
}

function renderRewardTree(ev) {
  const rewards = ev.rewards || [];
  if (!rewards.length) return '';
  const planner = rewardPlanner(rewards);
  const look = rewardLook();
  const plan = rewardPlan(planner, view.picks);
  return `<section class="panel" id="calendarTree" style="--event-color:var(--event-${esc(ev.family)}, var(--event-default))">
    <div class="section-head"><img ${LAZY} class="tree-head-icon" src="${eventIcon(ev)}" alt=""><h2>${esc(ev.name || ev.id)} rewards</h2>
      <button class="chip" data-calendar-tree="">Close</button></div>
    ${goalLine(ev)}
    ${treeTotals(ev, rewards)}
    <p class="muted small">Collectable counts every challenge, with daily and weekly ones at their usual
      number${ev.family === 'darkmoon' ? ', plus tickets from guild mates' : ''}.
      ${look.bonus ? `Coins include your +${look.bonus}% Booster bonus.` : 'Coins are shown without the Booster (+50%).'}
      Click a reward to see the cheapest path to it. Ctrl+click adds more rewards.</p>
    ${renderChallenges(ev)}
    ${plan ? treePath(ev, plan, look) : ''}
    ${treeGrid(ev, rewards, planner, plan, look)}
  </section>`;
}

// Rendering
function eventCard(r, now) {
  const { ev } = r;
  // (running, live in the save, and the words: lib/calendar.js, as the list it is in decides)
  const { running, live, status, dates, lead, until } = runView(r, now, state?.activeEvents, { span, when });
  const tickets = running ? ticketBalance(ev) : null;
  return `<article class="cal-card" style="--event-color:var(--event-${esc(ev.family)}, var(--event-default))">
    <img ${LAZY} src="${eventIcon(ev)}" alt="">
    <div class="cal-name">${esc(ev.name || ev.id)}</div>
    <div class="time-highlight">${until ? `${lead} ${countdown(until, now)}` : status}</div>
    <div class="cal-dates">${dates.split(' to ').map((x, i) => `<span class="nowrap">${i ? 'to ' : ''}${esc(x)}</span>`).join(' ')}</div>
    ${live || tickets != null || ev.rewards ? `<div class="cal-badges">
      ${live ? '<span class="cal-badge" tabindex="0" data-tip="Your game lists this event as running" '
        + 'title="Your game lists this event as running">Running in your game</span>' : ''}
      ${tickets != null ? `<span class="cal-badge tickets" title="As last saved by the game">${fmt(tickets)} tickets</span>` : ''}
      ${ev.rewards ? `<button class="chip small-chip tree-button" data-calendar-tree="${esc(ev.id)}"
        aria-pressed="${view.tree === ev.id}" title="${view.tree === ev.id ? 'Hide' : 'Show'} the event's rewards"
        >Rewards</button>` : ''}
    </div>` : ''}
  </article>`;
}

/** The timeline's date range, e.g. "Nov 2 to Dec 6, 2026". */
function timelineRange(now) {
  const w = timelineWindow(now, view.offset, TIMELINE_DAYS);
  return `${dayOnly(w.dates[0])} to ${dayWithYear(w.dates[w.n - 1])}`;
}

/** The timeline: header, slider and bars. */
function renderCalendarTimeline(now) {
  const off = view.offset || 0;
  return `<section class="panel cal-timeline">
    <div class="section-head">
      <h2 id="calendarRange">${esc(timelineRange(now))}</h2>
      <button class="chip" data-calendar-today title="${todayTitle(off)}" ${off ? '' : 'disabled'}>Today</button>
      <span class="muted small">The gold day holds 18:00 UTC on a Wednesday, when most events start and end.</span>
    </div>
    <div class="cal-slide-row">
      <span class="muted small">◀ Earlier · Later ▶</span>
      <input type="range" class="cal-slider" data-calendar-slider min="${-TIMELINE_RANGE}" max="${TIMELINE_RANGE}"
        step="1" value="${off}" list="calendarTicks" aria-label="Move the timeline (days from today)">
      <datalist id="calendarTicks"><option value="0"></option></datalist>
    </div>
    <div class="cal-body">${renderTimelineBody(now)}</div>
  </section>`;
}

/** Full and short bar labels; CSS container queries show the one that fits. */
const barLabel = (full, short) => `<span class="bar-label bar-label-full">${full}</span><span
  class="bar-label bar-label-short">${short}</span>`;

function dayHeader(w) {
  return w.dates.map((d, i) => {
    const cls = [holdsSwitch(d) ? 'wednesday' : '', d.toDateString() === w.today.toDateString() ? 'today' : '',
      i > 0 && d.getDate() === 1 ? 'month-start' : ''].filter(Boolean).join(' ');
    return `<span class="${cls}" title="${longDay(d)}">${d.getDate()}</span>`;
  }).join('');
}

/** Month labels spanning their days; short names where a month has only a few days showing. */
function monthHeader(w) {
  return monthSpans(w.dates).map((x) => `<span class="${x.start > 1 ? 'month-start' : ''}"
    style="grid-column:${x.start} / span ${x.span}" title="${MONTH_NAMES[x.m]} ${x.y}">${x.span >= 6
    ? `${MONTH_NAMES[x.m]} ${x.y}` : MONTH_NAMES[x.m].slice(0, 3)}</span>`).join('');
}

/**
 * A bar of the timeline. Its words are in the bar when it is wide enough; a short one has them in its tip, which the
 * keyboard reaches too (the bar is a stop, and shows the tip while it has the focus) and a screen reader reads.
 */
const barSpan = ({ cls, style, tip, inner }) => `<span class="${cls}" style="${style}" tabindex="0" role="note"
  title="${esc(tip)}" data-tip="${esc(tip)}" aria-label="${esc(tip)}">${inner}</span>`;

function eventBar(w, r, now) {
  const { left, width } = barBox(w, r.start, r.end);
  const cls = ['cal-bar', ...barEdges(w, r.start, r.end, now), r.start <= now && now < r.end && isLive(r.ev) ? 'live' : '']
    .filter(Boolean).join(' ');
  const label = barLabel(`${esc(dayOnly(r.start))} to ${esc(dayOnly(r.end))}`,
    `${new Date(r.start).getDate()}-${new Date(r.end).getDate()}`);
  // (a run in a lane below the first sits lower in the row)
  const lane = r.lane ? `;top:${r.lane * LANE + 3}px;bottom:auto;height:${LANE - 6}px` : '';
  return barSpan({ cls, style: `left:${left}%;width:${width}%${lane}`,
    tip: `${r.ev.name || r.ev.id}: ${when(r.start)} to ${when(r.end)}`, inner: label });
}

function rotationRow(w, rot, now, nowLine) {
  const segments = [];
  for (let seg = rotationAt(rot, w.from); seg.start < w.to; seg = rotationAt(rot, seg.end)) segments.push(seg);
  const bars = segments.map((seg) => {
    const left = w.pct(seg.start), width = w.pct(seg.end) - left;
    const icon = rotationIcon(rot, seg.item);
    const cls = ['cal-bar', 'rotation-bar', icon ? 'has-icon' : '', ...barEdges(w, seg.start, seg.end, now)].filter(Boolean).join(' ');
    return barSpan({ cls, style: `left:${left}%;width:${width}%;--event-color:${rotationColor(rot, seg.item)}`,
      tip: `${rotationName(seg.item)}: ${when(seg.start)} to ${when(seg.end)}`,
      inner: `${icon}<span class="bar-label bar-label-name">${esc(rotationName(seg.item))}</span>` });
  }).join('');
  return `<div class="cal-row-label rotation-row"><span>${esc(rot.label)}</span></div><div class="cal-track">${bars}${nowLine}</div>`;
}

function renderTimelineBody(now) {
  const w = timelineWindow(now, view.offset, TIMELINE_DAYS);
  const rows = eventRows(runsBetween(w.from, w.to));
  if (!rows.length) return '<p class="muted">No events in the game data for these days. Move the timeline to days with events.</p>';
  const nowLine = now >= w.from && now < w.to ? `<span class="cal-now" style="left:${w.pct(now)}%"></span>` : '';
  return `<div class="cal-grid" style="--days:${w.n}">
      <span></span><div class="cal-months">${monthHeader(w)}</div>
      <span></span><div class="cal-days">${dayHeader(w)}</div>
      ${rows.map((row) => `
        <div class="cal-row-label"><img ${LAZY} src="${eventIcon(row.ev)}" alt=""><span>${esc(row.ev.name || row.ev.id)}</span></div>
        <div class="cal-track" style="--lanes:${row.lanes};--event-color:var(--event-${esc(row.ev.family)}, var(--event-default))">
          ${row.runs.map((r) => eventBar(w, r, now)).join('')}${nowLine}</div>`).join('')}
      ${(EVENTS?.rotations || []).map((rot) => rotationRow(w, rot, now, nowLine)).join('')}
    </div>`;
}

function renderCalendarRules() {
  // One line per event name (some events have one definition per month).
  const line = ({ ev, items, monthly }) => {
    const text = monthly
      ? `${ordinal(monthly.day)} of the month · ${monthly.days} days <span
        class="muted">(${monthly.months.length === 12 ? 'every month'
        : monthly.months.map((m) => MONTH_NAMES[m - 1].slice(0, 3)).join(', ')})</span>`
      : items.map(ruleText).map(esc).join('<br>');
    return `<li><img ${LAZY} src="${eventIcon(ev)}" alt=""><b>${esc(eventName(ev))}</b><span>${text}</span></li>`;
  };
  return `<section class="panel cal-rules">
    <h2>How events repeat</h2>
    <p class="muted small">Events switch at ${esc(dailyResetLine(Date.now()))}. A patch can change this;
      "Running in your game" always matches your game.</p>
    <ul>${repeatGroups(EVENTS).map(line).join('')}</ul>
  </section>`;
}

export async function renderCalendar() {
  const page = $('#tab-calendar');
  if (!page) return;
  try {
    await loadEvents();
    await loadStore();
  } catch (err) {
    page.innerHTML = `<div class="panel muted">${esc(err.message)}</div>`;
    return;
  }
  if (ui.tab !== 'calendar') return;
  // (another account has its own goals: an open tree and its picks belong to the account that opened them)
  if (state && view.account !== state.account) {
    view.account = state.account;
    view.tree = null;
    view.picks = [];
    keepView();
  }
  const now = Date.now();
  const { running, upcoming, moreUpcoming } = eventsNow(EVENTS, state?.activeEvents, now);

  const treeEv = view.tree && EVENTS?.events?.find((e) => e.id === view.tree);
  // (the one goal button keeps the focus, whether it sets the goal or removes it; the challenge list stays open)
  redraw(page, () => {
    page.innerHTML = `
    ${renderTickets(now)}
    <section class="panel">
      <div class="section-head"><h2>Running now</h2>
        ${state?.activeEventsAt && state.lastScan ? `<span class="muted small">Game events last read:
          ${agoSpan(state.lastScan, now)}</span>` : ''}</div>
      ${running.length ? `<div class="cal-cards">${running.map((r) => eventCard(r, now)).join('')}</div>`
        : '<p class="muted">No events are running now. An event is listed here while it runs.</p>'}
    </section>
    ${treeEv ? renderRewardTree(treeEv) : ''}
    ${renderShopOffers(now)}
    ${renderRotations(now)}
    <section class="panel">
      <div class="section-head"><h2>Coming up</h2><span class="muted small">Next 60 days</span></div>
      ${upcoming.length ? `<div class="cal-cards">${upcoming.map((r) => eventCard(r, now)).join('')}</div>${moreUpcoming
        ? `<p class="muted small more-upcoming">+${moreUpcoming} more in the next 60 days</p>` : ''}`
        : '<p class="muted">No events are scheduled in the next 60 days. An event is listed here once it is within 60 days.</p>'}
    </section>
    ${renderCalendarTimeline(now)}
    ${renderCalendarRules()}`;
  }, { loose: ['data-tree-goal'] });
}

/** A click picks one reward and a second click clears it; Ctrl+click adds or removes it from the picks. */
function pickReward(el, multi) {
  view.picks = nextPicks(view.picks, el.dataset.treePick, multi);
  keepView();
  renderCalendar();
}

/** Sets or clears the reward goal of the open tree. */
async function setGoal(button) {
  const plan = button.dataset.treeGoal === 'set'
    ? { cost: Number(button.dataset.treeCost), label: button.dataset.treeLabel, picks: view.picks } : null;
  try {
    await save('/api/plans', { account: state.account, eventId: view.tree, plan });
  } catch (err) {
    alertDialog(err.message, { title: 'Not saved' });
    return;
  }
  renderCalendar();
}

/** Opens an event's reward tree, or closes it when it is already open. */
async function toggleTree(id) {
  view.tree = id && view.tree !== id ? id : null;
  // (a tree with a goal opens on the goal's rewards: lib/reward-goal.js)
  const ev = view.tree && EVENTS?.events?.find((e) => e.id === view.tree);
  view.picks = ev ? openingPicks(state?.plans?.[ev.id], (ev.rewards || []).map(rewardKey)) : [];
  keepView();
  await renderCalendar();
  if (view.tree) $('#calendarTree')?.scrollIntoView({
    behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
}

async function calendarClick(e) {
  const goal = e.target.closest('[data-tree-goal]');
  if (goal) return setGoal(goal);
  const reward = e.target.closest('[data-tree-pick]');
  if (reward) return pickReward(reward, e.ctrlKey || e.metaKey);
  const tree = e.target.closest('[data-calendar-tree]');
  if (tree) return toggleTree(tree.dataset.calendarTree);
  // Today brings the timeline back
  if (e.target.closest('[data-calendar-today]')) {
    view.offset = 0;
    keepView();
    renderCalendar();
  }
}

/** Moving the slider redraws only the timeline, so the slider keeps its grip. */
function slideTimeline(e) {
  if (!e.target.matches('[data-calendar-slider]')) return;
  view.offset = Number(e.target.value);
  const now = Date.now();
  $('.cal-timeline .cal-body').innerHTML = renderTimelineBody(now);
  $('#calendarRange').textContent = timelineRange(now);
  $('.cal-timeline [data-calendar-today]').disabled = !view.offset;
  $('.cal-timeline [data-calendar-today]').title = todayTitle(view.offset);
  keepView();
}

export function bindCalendar() {
  const page = $('#tab-calendar');
  page.addEventListener('click', calendarClick);
  // rewards can be picked with the keyboard too
  page.addEventListener('keydown', (e) => {
    const el = e.target.closest?.('.tree-node[data-tree-pick]');
    if (!el || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    pickReward(el, e.ctrlKey || e.metaKey); // (the redraw gives the focus back to the reward)
  });
  page.addEventListener('input', slideTimeline);
}
