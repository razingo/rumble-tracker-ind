// What the Calendar tab shows, worked out from the event table (events.json), the account's state and the time: the
// events that run and come up, the tickets, what is left of the dailies, how a reward looks to this account, the path
// to the rewards picked, and the days and rows of the timeline. Nothing here reads the page or the clock, so the
// tests hand it a save and a date (the tab, web/scripts/calendar.js, draws what these give).
import { DAY } from './constants.js';
import { fmt } from './format.js';
import { eventName, resetToday, DAILY_RESET_HOUR } from './game-rules.js';
import { rewardKey } from './reward-tree.js';
import { occurrences } from './schedule.js';
import { LIMITS } from './limits.js';

export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October',
  'November', 'December'];
const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const ordinal = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th'}`;

// Events

/** Every run of every event between two times: [{ ev, start, end }]. */
export const runsBetween = (events, from, to) =>
  (events?.events || []).flatMap((ev) => occurrences(ev, from, to).map((o) => ({ ev, ...o })));

/**
 * The events to show: { running, upcoming }. Running are the runs that hold `now`, the one that ends first leading,
 * and after them the events the game runs now though their schedule has no run now (`activeEvents`, the save's list;
 * each as { ev, start: now, end: now, unknown: true }). Upcoming are the next runs to start, soonest first, up to
 * `upcoming` of them; `moreUpcoming` is how many more there are in the days looked at.
 */
export function eventsNow(events, activeEvents, now, { days = 60, upcoming = 8 } = {}) {
  const soon = runsBetween(events, now - days * DAY, now + days * DAY);
  const running = soon.filter((r) => r.start <= now && now < r.end).sort((a, b) => a.end - b.end);
  for (const id of activeEvents || []) {
    if (running.some((r) => r.ev.saveId === id)) continue;
    const ev = events?.events?.find((e) => e.saveId === id);
    if (ev) running.push({ ev, start: now, end: now, unknown: true });
  }
  const next = soon.filter((r) => r.start > now).sort((a, b) => a.start - b.start);
  return { running, upcoming: next.slice(0, upcoming), moreUpcoming: Math.max(0, next.length - upcoming) };
}

/**
 * How a card shows run `r` (one of eventsNow's, or an upcoming one): { running, live, status, dates }. A run the
 * game runs outside its dates (`unknown`) is running, its end not known. `live`: the save lists the event as running
 * (it lists only current ones). `lead` and `until` are the words before the countdown and the time it counts to (null
 * for a run with no end known), so the page can keep the countdown true; `status` is both in one text. `span(ms)` and
 * `when(t)` put a time span and a time into words.
 */
export function runView(r, now, activeEvents, { span, when }) {
  const running = !!r.unknown || (r.start <= now && now < r.end);
  const lead = r.unknown ? null : running ? 'Ends in' : 'Starts in';
  return {
    running,
    lead,
    until: r.unknown ? null : running ? r.end : r.start,
    live: running && (activeEvents || []).includes(r.ev.saveId),
    status: r.unknown ? 'Running now' : `${lead} ${span((running ? r.end : r.start) - now)}`,
    dates: r.unknown ? 'Outside its usual dates' : `${when(r.start)} to ${when(r.end)}`,
  };
}

/**
 * The three ticket slots as the tab shows them: [{ slot, id, name, idle, balance, next, lead }]. `currencies` are the
 * state's, each with the event that uses it now (`event`, null between events: the slot is idle then, and what is in
 * it resets when the next event starts). `next` names up to three events that use the slot in the coming days, the
 * running one left out; `lead` is the run whose icon stands for the slot (the current or next one), or null.
 */
export function ticketSlots(events, currencies, now, { days = 60 } = {}) {
  const soon = runsBetween(events, now - DAY, now + days * DAY).sort((a, b) => a.start - b.start);
  return Object.entries(events?.currencies || {}).map(([slot, id]) => {
    const c = (currencies || []).find((x) => x.id === id);
    const runs = soon.filter((r) => r.ev.currency === slot && r.end > now);
    // (the running event is left out before the list is cut to three, so three are still named)
    const users = [...new Set(runs.map((r) => eventName(r.ev)))].filter((u) => u !== c?.event).slice(0, 3);
    return { slot, id, name: c?.name || 'Event tickets', idle: !c?.event, balance: c?.balance ?? 0,
      next: users, lead: runs[0] || null };
  });
}

/**
 * The daily resets still to come for a running event, and the daily-challenge tickets they bring, or null: it does not
 * run, or has no dailies. Only a reset before the event ends brings new dailies: today's are the player's already.
 */
export function dailiesLeft(ev, now) {
  const run = occurrences(ev, now, now + 1)[0];
  const daily = (ev.challenges || []).find((g) => g.kind === 'daily');
  if (!run || !daily) return null;
  let days = 0;
  for (let t = resetToday(now) > now ? resetToday(now) : resetToday(now) + DAY; t < run.end; t += DAY) days++;
  return { days, tickets: days * daily.perDay, perDay: daily.perDay };
}

// Rewards

/** Extra coin percentage from the income bonuses the account owns. */
export const coinBonusPercent = (incomeBonuses, events) =>
  (incomeBonuses || []).reduce((s, id) => s + (events?.incomeBonuses?.[id]?.coinsPercent || 0), 0);

/**
 * How a reward is shown to an account. As in the game, an owned cosmetic is replaced by its fallback. Avatars are
 * checked against the save (`ownedAvatars`). Skins aren't in the save, so their replacement is only mentioned.
 * `bonus` is the account's coin bonus in percent. Gives { bonus, coins(r), shown(r), swapNote(r) }: the coins of a
 * reward with the bonus, the reward as it is shown (its fallback, with `swappedFrom`, when owned), and what to say of
 * a reward's replacement.
 */
export function rewardLook({ bonus = 0, ownedAvatars = [] } = {}) {
  const coins = (r) => (r.coins && bonus ? Math.round(r.amount * (1 + bonus / 100)) : r.amount);
  const owned = (r) => r.kind === 'avatar' && !!r.cosmetic && (ownedAvatars || []).includes(r.cosmetic);
  const fallbackText = (fb) => `${fb.amount ? `${fmt(fb.coins ? coins(fb) : fb.amount)} ` : ''}${fb.label}`;
  return {
    bonus,
    coins,
    shown: (r) => (owned(r) && r.fallback
      ? { ...r, label: r.fallback.label, amount: r.fallback.amount, coins: r.fallback.coins, icon: r.fallback.icon,
        kind: 'currency', mini: null, swappedFrom: r.label }
      : r),
    swapNote: (r) => {
      if (!r.fallback) return '';
      if (owned(r)) return ` · you own ${r.label}, so you get ${fallbackText(r.fallback)} instead`;
      if (r.kind === 'skin') return ` · if you already own this skin, you get ${fallbackText(r.fallback)} instead`;
      return ` · you would get ${fallbackText(r.fallback)} instead if you owned it`;
    },
  };
}

/** What a tree's rewards cost together against the tickets its challenges pay: { total, tickets, enough, short }. */
export function treeTotals(ev, rewards) {
  const total = rewards.reduce((sum, r) => sum + (r.cost || 0), 0);
  const tickets = ev.challengeTickets;
  const enough = tickets != null && tickets >= total;
  return { total, tickets, enough, short: tickets != null && !enough ? total - tickets : 0 };
}

/**
 * The cheapest way to the rewards picked (their keys), from a tree's planner (reward-tree.js): { cost, targets,
 * claimed, picked, path }, or null when nothing is picked or no path leads there. `path` is what to claim, in the
 * tree's order.
 */
export function rewardPlan(planner, picks) {
  const targets = (picks || []).map((k) => planner.byKey.get(k)).filter(Boolean);
  const best = targets.length ? planner.cheapest(targets.map(rewardKey)) : null;
  if (!best || !(best.cost < Infinity)) return null;
  return { cost: best.cost, targets, claimed: new Set(best.take), picked: new Set(targets.map(rewardKey)),
    path: planner.order.filter((r) => best.take.includes(rewardKey(r))) };
}

/** The picks after a click on a reward: one click picks it, a second clears it; with `multi` it is added or removed. */
export function nextPicks(picks, key, multi) {
  const now = picks || [];
  if (!key) return [];
  // (a goal keeps at most LIMITS.goalPicks rewards: one more is not added)
  if (multi) return now.includes(key) ? now.filter((x) => x !== key) : now.length >= LIMITS.goalPicks ? now : [...now, key];
  return now.length === 1 && now[0] === key ? [] : [key];
}

// The timeline

/** How many days the timeline shows (the guide says so once: test/doc-numbers.test.mjs holds it to this). */
export const TIMELINE_DAYS = 35;

/**
 * The days the timeline shows: `days` of them centered on today, shifted by `offset` days. Gives { n, today, dates,
 * from, to, pct }: the first moment of each day, the times the timeline starts and ends at, and a time's position
 * across it in percent.
 */
export function timelineWindow(now, offset = 0, days = TIMELINE_DAYS) {
  const n = days;
  const today = new Date(now);
  const base = new Date(today.getFullYear(), today.getMonth(), today.getDate() - Math.floor(n / 2) + (offset || 0));
  const dates = Array.from({ length: n + 1 }, (_, i) => new Date(base.getFullYear(), base.getMonth(), base.getDate() + i));
  const from = dates[0].getTime();
  const to = dates.pop().getTime();
  const pct = (t) => ((Math.min(Math.max(t, from), to) - from) / (to - from)) * 100;
  return { n, today, dates, from, to, pct };
}

/**
 * Whether a local day (a Date at its midnight) holds the time events switch on a Wednesday (18:00 UTC), so the
 * timeline's gold column is where the bars start and end, in any time zone.
 */
export function holdsSwitch(day) {
  const from = day.getTime(), to = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime();
  const [y, m, d] = [day.getFullYear(), day.getMonth(), day.getDate()];
  return [-1, 0, 1].some((k) => {
    const t = Date.UTC(y, m, d + k, DAILY_RESET_HOUR);
    return new Date(t).getUTCDay() === 3 && t >= from && t < to;
  });
}

/**
 * One row per event, in alphabetical order so rows keep their place while the timeline moves. Definitions with the
 * same name and family are one event (the game has one per month, or one per season, under one name); another family
 * with the same name is another event and keeps its own row, icon and colour. Runs that overlap are put in lanes, so
 * none hides another: each run has its `lane` (from 0) and the row says how many `lanes` it needs.
 */
export function eventRows(runs) {
  const byEvent = new Map();
  for (const r of [...runs].sort((x, y) => x.start - y.start)) {
    const key = `${eventName(r.ev)}\u0000${r.ev.family ?? ''}`;
    if (!byEvent.has(key)) byEvent.set(key, { ev: r.ev, runs: [], lanes: 0, ends: [] });
    const row = byEvent.get(key);
    let lane = row.ends.findIndex((end) => end <= r.start);
    if (lane < 0) lane = row.ends.length;
    row.ends[lane] = r.end ?? r.start;
    row.runs.push({ ...r, lane });
  }
  return [...byEvent].sort(([x], [y]) => x.localeCompare(y))
    .map(([, { ev, runs: list, ends }]) => ({ ev, runs: list, lanes: ends.length }));
}

/** Where a bar goes on the timeline, in percent of the track: { left, width }, inside it and not too thin to see. */
export function barBox(w, start, end) {
  const width = Math.max(w.pct(end) - w.pct(start), 0.8);
  return { left: Math.min(w.pct(start), 100 - width), width };
}

/** The months the timeline's days fall in: [{ m, y, start, span }], `start` the first day's place from 1. */
export function monthSpans(dates) {
  const months = [];
  dates.forEach((d, i) => {
    const last = months[months.length - 1];
    if (last && last.m === d.getMonth()) last.span++;
    else months.push({ m: d.getMonth(), y: d.getFullYear(), start: i + 1, span: 1 });
  });
  return months;
}

/** What a bar is for being over or cut off by either edge of the timeline: 'past', 'cut-l', 'cut-r' (or ''). */
export const barEdges = (w, start, end, now) => [end <= now ? 'past' : '', start < w.from ? 'cut-l' : '', end > w.to ? 'cut-r' : ''];

// How events repeat

/** "2nd Wednesday of every month · 7 days", or null for an event that runs once. */
export function ruleText(s) {
  if (s.kind === 'once') return null;
  const rule = s.kind === 'nthWeekday'
    ? `${ordinal(s.nth)} ${WEEKDAY_NAMES[s.weekday]} of ${s.every === 'month' ? 'every month' : MONTH_NAMES[s.month - 1]}`
    : `${s.every === 'month' ? 'Every month on the' : MONTH_NAMES[s.month - 1]} ${ordinal(s.day)}`;
  return `${rule} · ${s.days} days`;
}

/**
 * The events that repeat, one per name (some have one definition per month), by name: [{ ev, items, monthly }].
 * `items` are the schedules; `monthly` is { day, days, months } when they are the same day of several months (the
 * months as numbers from 1, in order), else null.
 */
export function repeatGroups(events) {
  const groups = new Map();
  for (const ev of events?.events || []) {
    if (ev.schedule.kind === 'once') continue;
    const key = eventName(ev);
    if (!groups.has(key)) groups.set(key, { ev, items: [] });
    groups.get(key).items.push(ev.schedule);
  }
  return [...groups.values()].sort((a, b) => (a.ev.name || '').localeCompare(b.ev.name || '')).map(({ ev, items }) => {
    const same = items.length > 1 && items.every((s) => s.kind === 'dayOfMonth' && s.day === items[0].day && s.days === items[0].days);
    return { ev, items, monthly: same ? { day: items[0].day, days: items[0].days, months: items.map((s) => s.month).sort((a, b) => a - b) }
      : null };
  });
}
