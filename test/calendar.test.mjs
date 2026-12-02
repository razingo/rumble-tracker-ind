// What the Calendar tab shows (web/scripts/lib/calendar.js and shop.js), worked out from an event table, a state and
// a time handed in: no page, no clock.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runsBetween, eventsNow, runView, ticketSlots, dailiesLeft, coinBonusPercent, rewardLook, treeTotals, rewardPlan, nextPicks,
  timelineWindow, eventRows, monthSpans, barEdges, ruleText, repeatGroups, ordinal } from '../web/scripts/lib/calendar.js';
import { rewardPlanner, rewardKey } from '../web/scripts/lib/reward-tree.js';
import { offerTome, tomePicture, offerTitle, timedOffers, offerGroups, offerTimerWords } from '../web/scripts/lib/shop.js';
import { DAY, HOUR, MINUTE } from '../web/scripts/lib/constants.js';
import { iso } from './helpers.mjs';
const now = Date.UTC(2026, 4, 10, 12);
const once = (from, to) => ({ kind: 'once', start: iso(now + from), end: iso(now + to) });
const A = 'a'.repeat(32), C = 'c'.repeat(32);
const events = {
  currencies: { A, C },
  incomeBonuses: { booster: { coinsPercent: 50 }, pass: { coinsPercent: 10 }, other: {} },
  events: [
    { id: 'Arthas', saveId: 'e1', name: 'Arthas Reforged', currency: 'A', schedule: once(-DAY, 2 * DAY + HOUR),
      challenges: [{ kind: 'daily', perDay: 30, challenges: [] }, { kind: 'weekly', challenges: [] }] },
    { id: 'Short', saveId: 'e2', name: 'Short one', currency: 'C', schedule: once(-2 * DAY, HOUR) },
    { id: 'Soon', saveId: 'e3', name: 'Soon', currency: 'C', schedule: once(3 * DAY, 5 * DAY) },
    { id: 'Later', saveId: 'e4', name: 'Later', currency: 'A', schedule: once(9 * DAY, 12 * DAY) },
    { id: 'Gone', saveId: 'e5', name: 'Gone', currency: 'A', schedule: once(-30 * DAY, -20 * DAY) },
    { id: 'Far', saveId: 'e6', name: 'Far off', schedule: once(200 * DAY, 201 * DAY) },
    { id: 'Faire05', saveId: 'f5', name: 'Darkmoon Faire', schedule: { kind: 'dayOfMonth', every: 'year', month: 5, day: 1, days: 7 } },
    { id: 'Faire03', saveId: 'f3', name: 'Darkmoon Faire', schedule: { kind: 'dayOfMonth', every: 'year', month: 3, day: 1, days: 7 } },
    { id: 'Weekly', saveId: 'w1', name: 'Arclight', schedule: { kind: 'nthWeekday', every: 'month', nth: 2, weekday: 3, days: 7 } },
  ],
};
const ev = (id) => events.events.find((e) => e.id === id);

test('the events that run are listed by which ends first, with those the game runs outside their dates', () => {
  const plain = eventsNow(events, [], now);
  assert.deepEqual(plain.running.map((r) => r.ev.id), ['Short', 'Arthas']);
  assert.deepEqual(plain.upcoming.map((r) => r.ev.id).slice(0, 2), ['Soon', 'Later'], 'the soonest first');
  assert.ok(!plain.upcoming.some((r) => r.ev.id === 'Far'), 'only the next 60 days');
  // the save lists one that runs by its dates too, one that has no run now, and one the table doesn't have
  const told = eventsNow(events, ['e1', 'e5', 'nobody'], now);
  assert.deepEqual(told.running.map((r) => [r.ev.id, !!r.unknown]), [['Short', false], ['Arthas', false], ['Gone', true]]);
  assert.deepEqual([told.running[2].start, told.running[2].end], [now, now]);
  assert.equal(eventsNow(events, undefined, now, { upcoming: 1 }).upcoming.length, 1);
  assert.equal(runsBetween(events, now - DAY, now + DAY).length >= 2, true);
  assert.deepEqual(runsBetween(null, 0, 1), []);
});

test('a ticket slot shows its balance while an event uses it, and who uses it next', () => {
  const currencies = [{ id: A, name: 'Arthas Reforged tickets', event: 'Arthas Reforged', balance: 40 },
    { id: C, name: 'Event tickets', event: null, balance: 7 }];
  const [a, c] = ticketSlots(events, currencies, now);
  assert.deepEqual({ ...a, lead: a.lead.ev.id }, { slot: 'A', id: A, name: 'Arthas Reforged tickets', idle: false, balance: 40,
    next: ['Later'], lead: 'Arthas' });
  assert.deepEqual({ ...c, lead: c.lead.ev.id }, { slot: 'C', id: C, name: 'Event tickets', idle: true, balance: 7,
    next: ['Short one', 'Soon'], lead: 'Short' });
  // a slot the save has nothing of yet
  const [bare] = ticketSlots(events, [], now);
  assert.deepEqual([bare.name, bare.idle, bare.balance], ['Event tickets', true, 0]);
  assert.deepEqual(ticketSlots({ events: [] }, currencies, now), []);
});

test('the dailies left are counted in days that have begun', () => {
  // (the dailies reset at 18:00 UTC: two resets come before the event ends two days and an hour from noon)
  assert.deepEqual(dailiesLeft(ev('Arthas'), now), { days: 2, tickets: 60, perDay: 30 }, 'only resets still to come');
  assert.deepEqual(dailiesLeft(ev('Arthas'), now + 2 * DAY + HOUR - MINUTE), { days: 0, tickets: 0, perDay: 30 },
    'no reset left before it ends: no more tickets, however much of the day is left');
  assert.equal(dailiesLeft(ev('Arthas'), now + 3 * DAY), null, 'it has ended');
  assert.equal(dailiesLeft(ev('Short'), now), null, 'no daily challenges');
  assert.equal(dailiesLeft(ev('Soon'), now), null, 'it has not started');
});

test('a reward is shown as the account gets it: coins with the bonus, an owned avatar as its replacement', () => {
  assert.equal(coinBonusPercent(['booster', 'pass', 'other', 'unknown'], events), 60);
  assert.equal(coinBonusPercent(undefined, events), 0);
  const look = rewardLook({ bonus: 50, ownedAvatars: ['av1'] });
  assert.equal(look.coins({ coins: true, amount: 100 }), 150);
  assert.equal(look.coins({ amount: 100 }), 100, 'only coins get the bonus');
  const avatar = { kind: 'avatar', cosmetic: 'av1', label: 'Arthas avatar', fallback: { label: 'Coins', amount: 200, coins: true,
    icon: 'c' } };
  assert.deepEqual(look.shown(avatar), { ...avatar, label: 'Coins', amount: 200, coins: true, icon: 'c', kind: 'currency', mini: null,
    swappedFrom: 'Arthas avatar' });
  assert.equal(look.swapNote(avatar), ' · you own Arthas avatar, so you get 300 Coins instead');
  const other = { ...avatar, cosmetic: 'av2' };
  assert.equal(look.shown(other), other);
  assert.equal(look.swapNote(other), ' · you would get 300 Coins instead if you owned it');
  const skin = { kind: 'skin', label: 'A skin', fallback: { label: 'a tome' } };
  assert.equal(look.shown(skin), skin, 'skins are not in the save');
  assert.equal(look.swapNote(skin), ' · if you already own this skin, you get a tome instead');
  assert.equal(look.swapNote({ kind: 'currency', amount: 5 }), '');
  assert.equal(rewardLook().coins({ coins: true, amount: 100 }), 100, 'no bonus');
});

test('a tree\'s totals, the cheapest way to the rewards picked, and what a click picks', () => {
  // a -> b -> d, a -> c -> d (d needs one of b and c)
  const rewards = [
    { id: 'a', row: 0, col: 0, cost: 10, label: 'A' }, { id: 'b', row: 1, col: 0, cost: 50, label: 'B', requires: ['0-0'] },
    { id: 'c', row: 1, col: 1, cost: 20, label: 'C', requires: ['0-0'] },
    { id: 'd', row: 2, col: 0, cost: 5, label: 'D', requires: ['1-0', '1-1'] },
  ];
  assert.deepEqual(treeTotals({ challengeTickets: 100 }, rewards), { total: 85, tickets: 100, enough: true, short: 0 });
  assert.deepEqual(treeTotals({ challengeTickets: 60 }, rewards), { total: 85, tickets: 60, enough: false, short: 25 });
  assert.deepEqual(treeTotals({}, rewards), { total: 85, tickets: undefined, enough: false, short: 0 });
  const planner = rewardPlanner(rewards);
  const keys = rewards.map(rewardKey);
  assert.equal(rewardPlan(planner, []), null);
  assert.equal(rewardPlan(planner, ['no such reward']), null);
  const plan = rewardPlan(planner, [keys[3]]);
  assert.equal(plan.cost, 35, 'by way of the cheaper of the two');
  assert.deepEqual(plan.path.map((r) => r.id), ['a', 'c', 'd'], 'in the tree\'s order');
  assert.deepEqual([...plan.picked], [keys[3]]);
  assert.deepEqual([...plan.claimed].sort(), [keys[0], keys[2], keys[3]].sort());
  assert.equal(rewardPlan(planner, [keys[1], keys[3]]).cost, 65, 'two picks share what leads to both');
  // one click picks, a second clears; Ctrl adds and takes away; no key clears
  assert.deepEqual(nextPicks([], 'x', false), ['x']);
  assert.deepEqual(nextPicks(['x'], 'x', false), []);
  const full = Array.from({ length: 50 }, (_, i) => `${i}-0`);
  assert.equal(nextPicks(full, 'more', true).length, 50, 'a goal keeps at most 50 rewards');
  assert.equal(nextPicks(full, '0-0', true).length, 49);
  assert.deepEqual(nextPicks(['x', 'y'], 'x', false), ['x']);
  assert.deepEqual(nextPicks(['x'], 'y', true), ['x', 'y']);
  assert.deepEqual(nextPicks(['x', 'y'], 'x', true), ['y']);
  assert.deepEqual(nextPicks(['x', 'y'], '', false), []);
  assert.deepEqual(nextPicks(undefined, 'x', true), ['x']);
});

test('a reward that needs all its requirements pays each of them, and once when two picks share them', () => {
  //   row 0:  A(10)        B(5)
  //   row 1:  C(20, needs A or B)   D(30, needs A and B)
  //   row 2:  E(1, needs C)
  const tree = [
    { row: 0, col: 0, cost: 10 }, { row: 0, col: 1, cost: 5 },
    { row: 1, col: 0, cost: 20, requires: ['0-0', '0-1'] }, { row: 1, col: 1, cost: 30, requires: ['0-0', '0-1'], requireAll: true },
    { row: 2, col: 0, cost: 1, requires: ['1-0'] },
  ];
  const p = rewardPlanner(tree);
  assert.equal(p.cheapest(['1-1']).cost, 45); // needs both A and B
  assert.equal(p.cheapest(['2-0', '1-1']).cost, 66); // A and B paid once
});

test('the timeline shows whole days around today, and moves by days', () => {
  const noon = new Date(2026, 4, 10, 12).getTime();
  const w = timelineWindow(noon, 0, 35);
  assert.equal(w.dates.length, 35);
  assert.equal(w.dates[17].toDateString(), new Date(noon).toDateString(), 'today in the middle');
  assert.equal(w.from, new Date(2026, 3, 23).getTime());
  assert.equal(w.to, new Date(2026, 4, 28).getTime(), 'the end of the last day');
  assert.equal(w.pct(w.from), 0);
  assert.equal(w.pct(w.to + DAY), 100, 'a time past the end is at the end');
  assert.equal(w.pct(w.from - DAY), 0);
  assert.ok(Math.abs(w.pct(noon) - 50) < 1.5);
  const moved = timelineWindow(noon, -40, 35);
  assert.equal(moved.dates[17].toDateString(), new Date(2026, 2, 31).toDateString());
  assert.deepEqual(monthSpans(w.dates), [{ m: 3, y: 2026, start: 1, span: 8 }, { m: 4, y: 2026, start: 9, span: 27 }]);
  assert.deepEqual(barEdges(w, w.from - 1, noon - 1, noon), ['past', 'cut-l', '']);
  assert.deepEqual(barEdges(w, noon, w.to + 1, noon), ['', '', 'cut-r']);
  // one row per event name, by name, each with its runs in order
  const runs = [{ ev: ev('Faire05'), start: 5 }, { ev: ev('Arthas'), start: 9 }, { ev: ev('Faire03'), start: 2 }];
  const rows = eventRows(runs);
  assert.deepEqual(rows.map((r) => [r.ev.name, r.runs.map((x) => x.start)]), [['Arthas Reforged', [9]], ['Darkmoon Faire', [2, 5]]]);
  assert.deepEqual(runs.map((r) => r.start), [5, 9, 2], 'the list handed in is left as it was');
});

test('how an event repeats is said in words, one line per event name', () => {
  assert.equal(ordinal(1), '1st'); assert.equal(ordinal(2), '2nd'); assert.equal(ordinal(3), '3rd');
  assert.equal(ordinal(11), '11th'); assert.equal(ordinal(12), '12th'); assert.equal(ordinal(13), '13th');
  assert.equal(ordinal(21), '21st'); assert.equal(ordinal(112), '112th');
  assert.equal(ruleText(ev('Weekly').schedule), '2nd Wednesday of every month · 7 days');
  assert.equal(ruleText(ev('Faire05').schedule), 'May 1st · 7 days');
  assert.equal(ruleText({ kind: 'dayOfMonth', every: 'month', day: 22, days: 3 }), 'Every month on the 22nd · 3 days');
  assert.equal(ruleText({ kind: 'nthWeekday', every: 'year', month: 12, nth: 1, weekday: 0, days: 14 }),
    '1st Sunday of December · 14 days');
  assert.equal(ruleText(ev('Arthas').schedule), null);
  const groups = repeatGroups(events);
  assert.deepEqual(groups.map((g) => [g.ev.name, g.items.length, g.monthly]), [
    ['Arclight', 1, null], ['Darkmoon Faire', 2, { day: 1, days: 7, months: [3, 5] }]], 'events that run once are left out');
  assert.deepEqual(repeatGroups(null), []);
});

test('the shop\'s timed offers: which are listed, in what groups, and what each is called', () => {
  const store = { tomes: { t1: 'Major Horde Tome' }, offers: {
    1: { name: 'FreeGift_TomeStoreOffer', title: 'FREE GIFT' }, 2: { name: 'Daily_MiniStoreOffer', title: '{mini} DEAL' },
    3: { name: 'Special_TomeMega_Alliance_StoreOffer', title: '{tome} OFFER' }, 4: { name: 'Siege_ChainOffer', title: 'SIEGE PACK' },
    5: { name: 'Daily_TomeModest_Generic_StoreOffer', title: '{tome}' }, 6: { name: 'Daily_Coins' } } };
  const at = (ms) => iso(now + ms);
  const shop = {
    offers: [{ offer: 2, expires: at(5 * HOUR), slugs: ['footman', 'nobody'] }, { offer: 1, expires: at(6 * HOUR) },
      { offer: 5, expires: at(HOUR) }, { offer: 6, expires: at(-2 * MINUTE) }, { offer: 6 }],
    limited: [{ offer: 3, expires: at(2 * DAY), tome: 't9' }, { offer: 4, expires: at(-30000) }, { offer: 9, expires: at(DAY) }],
  };
  const timed = timedOffers(shop, now);
  assert.deepEqual(timed.map((o) => o.offer), [4, 5, 2, 1, 9, 3], 'the one that runs out first leading; one a minute over is still shown');
  assert.deepEqual(timedOffers(null, now), []);
  assert.deepEqual(offerGroups(timed, store).map(([title, list]) => [title, list.map((o) => o.offer)]), [
    ['Daily offers', [1, 5, 2]], ['Special offers', [3]], ['Other offers', [4, 9]]], 'the free gift leads the daily offers');
  assert.deepEqual(offerGroups([shop.offers[0]], store).map(([title]) => title), ['Daily offers'], 'empty groups are left out');
  const miniName = (slug) => ({ footman: 'Footman' })[slug];
  assert.equal(offerTitle(shop.offers[0], store, miniName), 'Footman Deal');
  assert.equal(offerTitle({ offer: 2 }, store, miniName), 'Mini Deal');
  assert.equal(offerTitle(shop.limited[0], store, miniName), 'Mega Alliance Tome Offer');
  assert.equal(offerTitle({ offer: 5 }, store, miniName), 'Modest Tome', 'a tome of no faction');
  assert.equal(offerTitle({ offer: 9 }, store, miniName), 'Offer', 'one the store table does not have');
  assert.equal(offerTome({ offer: 6, tome: 't1' }, store), 'Major Horde Tome', 'the save names the tome');
  assert.equal(offerTome({ offer: 6 }, store), null);
  assert.equal(tomePicture('Major Horde Tome'), 'Shared_Tex_TomeMajor_Horde');
  assert.equal(tomePicture('Mega Tome'), 'Shared_Tex_TomeMega_Generic');
  assert.equal(tomePicture('Modest Tome'), 'Shared_Tex_TomeModest_Star');
  assert.equal(tomePicture('A book'), null);
  assert.deepEqual([1, 4, 2].map((id) => offerTimerWords(store.offers[id].name)), ['Next free gift in', 'Ends in', 'Resets in']);
});

test('a card shows a run as the list decided it: one the game runs outside its dates is running, with its tickets', () => {
  const words = { span: (ms) => `${ms / DAY}d`, when: (t) => `@${t}` };
  const { running } = eventsNow(events, ['e5'], now);
  const off = running.find((r) => r.unknown);
  assert.deepEqual(runView(off, now, ['e5'], words), { running: true, live: true, status: 'Running now',
    dates: 'Outside its usual dates' });
  const on = running.find((r) => !r.unknown);
  const v = runView(on, now, [], words);
  assert.deepEqual([v.running, v.live, v.status.startsWith('Ends in')], [true, false, true]);
  const later = eventsNow(events, [], now).upcoming[0];
  assert.deepEqual([runView(later, now, [later.ev.saveId], words).running, runView(later, now, [later.ev.saveId], words).live],
    [false, false], 'not running yet: not live, whatever the save lists');
});

test('without the events table, nothing runs and nothing throws', () => {
  assert.deepEqual(eventsNow(null, ['abc'], Date.now()), { running: [], upcoming: [] });
  assert.deepEqual(ticketSlots(null, [], Date.now()), []);
});
