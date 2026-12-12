// What is true of an account's game (web/scripts/lib/game-rules.js): whose tickets a balance is, a currency's name,
// a mini ready to upgrade, the upgrade curve, the free gift and the daily reset. And that the notifications say what
// these say, as the page does.
import { test } from 'node:test';
import { existsSync } from 'node:fs';
import assert from 'node:assert/strict';
import { slotEvent, ticketsFor, currencyInfo, upgradeStep, balanceByRole, newMiniName, isFreeGift, lastDailyReset,
  DAILY_RESET_HOUR, xpBefore, xpToMax, starsBefore, rarityNumbers,
  remainingToTop, resetToday, payableUpgrades, talentsOf, talentSlotsAt } from '../web/scripts/lib/game-rules.js';
import { DAY, HOUR } from '../web/scripts/lib/constants.js';
import { dueNotifications, defaultSettings } from '../server/notifications/notify.mjs';
import { setTables, setState } from '../web/scripts/core.js';
import { nextUpgrade } from '../web/scripts/units.js';

const now = Date.UTC(2026, 4, 10, 12);
const once = (from, to) => ({ kind: 'once', start: new Date(now + from).toISOString(), end: new Date(now + to).toISOString() });
const A = 'a'.repeat(32), C = 'c'.repeat(32), ARC = '1'.repeat(32), CORE = '2'.repeat(32);
// Slot A: Arthas runs now, Onyxia ran last month. Slot C: nothing runs, the Faire ended.
const events = {
  currencies: { A, C },
  events: [
    { id: 'Arthas', saveId: 'e1', name: 'Arthas Reforged', currency: 'A', schedule: once(-DAY, 2 * HOUR) },
    { id: 'Onyxia', saveId: 'e0', name: 'Onyxia\'s Lair', currency: 'A', schedule: once(-30 * DAY, -20 * DAY) },
    { id: 'DMF05', saveId: 'e3', name: 'Darkmoon Faire', currency: 'C', schedule: once(-30 * DAY, -20 * DAY) },
    { id: 'Free', saveId: 'e9', name: 'No tickets', schedule: once(-DAY, DAY) },
  ],
};
const byId = (id) => events.events.find((ev) => ev.id === id);
const rules = { currencyIds: { arcEnergy: ARC, rareCore: CORE }, rarities: [{ name: 'Common' }, { name: 'Uncommon' }, { name: 'Rare' }],
  rarityUpgrade: [{ stars: 3, arcEnergy: 100 }, { stars: 10, arcEnergy: 500, core: 'rareCore' }] };

test('a ticket balance belongs to the event that uses its slot now, and to no other', () => {
  const at = { events, now };
  const have = [{ id: A, balance: 40 }, { id: C, balance: 7 }];
  assert.equal(slotEvent('A', at).id, 'Arthas');
  assert.equal(slotEvent('C', at), null);
  assert.equal(ticketsFor(byId('Arthas'), have, at), 40);
  assert.equal(ticketsFor(byId('Onyxia'), have, at), null, 'another event has the slot now');
  assert.equal(ticketsFor(byId('DMF05'), have, at), null, 'what is left in a slot nobody uses is no event\'s');
  assert.equal(ticketsFor(byId('Free'), have, at), null, 'an event without tickets');
  assert.equal(ticketsFor(byId('Arthas'), [], at), 0, 'its slot, and nothing in it yet');
  assert.equal(ticketsFor(byId('Arthas'), undefined, at), 0);
  // an event the game runs outside its schedule has the slot when the save lists it
  assert.equal(ticketsFor(byId('DMF05'), have, { ...at, activeEvents: ['e3'] }), 7);
  // ... but the schedule decides first: the save may still list one that has ended
  assert.equal(ticketsFor(byId('Onyxia'), have, { ...at, activeEvents: ['e0'] }), null);
  // runs of one event listed apart share its name, and so its tickets
  const again = { ...byId('Arthas'), id: 'Arthas2', saveId: 'e1b', schedule: once(5 * DAY, 9 * DAY) };
  assert.equal(ticketsFor(again, have, { events: { ...events, events: [...events.events, again] }, now }), 40);
});

// A currency's name, with an event table of its own
const named = {
  currencies: { A: 'a'.repeat(32), C: 'c'.repeat(32) },
  currencyNames: { ['1'.repeat(32)]: 'Arc Energy' },
  events: [
    { id: 'Arthas', saveId: 'e1', name: 'Arthas Reforged', currency: 'A',
      schedule: { kind: 'once', start: new Date(now - DAY).toISOString(), end: new Date(now + DAY).toISOString() } },
    { id: 'Login', saveId: 'e2', name: 'Login Calendar', currency: 'C',
      schedule: { kind: 'once', start: new Date(now + 5 * DAY).toISOString(), end: new Date(now + 9 * DAY).toISOString() } },
    { id: 'DMF05', saveId: 'e3', name: 'Darkmoon Faire', currency: 'C',
      schedule: { kind: 'once', start: new Date(now - 30 * DAY).toISOString(), end: new Date(now - 20 * DAY).toISOString() } },
  ],
};
const namedRules = { currencyIds: { valor: '2'.repeat(32) }, currencyDefaultNames: { valor: 'Valor' } };

test('names from the game data', () => {
  assert.deepEqual(currencyInfo('1'.repeat(32), { events: named, rules: namedRules, now }), { name: 'Arc Energy' });
});

test('a currency the game data does not name uses the name in rules.json, or none', () => {
  assert.equal(currencyInfo('2'.repeat(32), { events: named, rules: namedRules, now }).name, 'Valor');
  assert.equal(currencyInfo('3'.repeat(32), { events: named, rules: namedRules, now }).name, null);
});

test('a ticket slot is named after the event running now (schedule)', () => {
  assert.deepEqual(currencyInfo('a'.repeat(32), { events: named, rules: namedRules, now }),
    { name: 'Arthas Reforged tickets', slot: 'A', event: 'Arthas Reforged' });
});

test('the save\'s event list names a slot no scheduled event is using', () => {
  assert.equal(currencyInfo('c'.repeat(32), { events: named, rules: namedRules, now, activeEvents: ['e3'] }).event, 'Darkmoon Faire');
});

test('an ended event still in the save loses to the scheduled one', () => {
  const ended = { id: 'DMF', saveId: 'e4', name: 'Darkmoon Faire', currency: 'A',
    schedule: { kind: 'once', start: new Date(now - 8 * DAY).toISOString(), end: new Date(now - DAY).toISOString() } };
  const e = { ...named, events: [...named.events, ended] };
  assert.equal(currencyInfo('a'.repeat(32), { events: e, rules: namedRules, now, activeEvents: ['e4'] }).event, 'Arthas Reforged');
});

test('when two scheduled events share a slot, the later start wins', () => {
  const later = { id: 'Bling', saveId: 'e5', name: "Blingtron's Bounties", currency: 'A',
    schedule: { kind: 'once', start: new Date(now - DAY / 2).toISOString(), end: new Date(now + DAY).toISOString() } };
  const e = { ...named, events: [...named.events, later] };
  assert.equal(currencyInfo('a'.repeat(32), { events: e, rules: namedRules, now }).event, "Blingtron's Bounties");
});

test('between events a slot has no event', () => {
  assert.deepEqual(currencyInfo('c'.repeat(32), { events: named, rules: namedRules, now }),
    { name: 'Event tickets', slot: 'C', event: null });
});

test('a mini is ready to upgrade with enough stars, Arc Energy and, where one is needed, a core', () => {
  const rich = balanceByRole([{ id: ARC, balance: 500 }, { id: CORE, balance: 1 }], rules);
  const poor = balanceByRole([{ id: ARC, balance: 99 }], rules);
  assert.deepEqual(upgradeStep({ rarity: 0, stars: 3 }, rules, rich), { stars: 3, arcEnergy: 100, starsOk: true, arcOk: true,
    coreOk: true, ready: true });
  assert.deepEqual(upgradeStep({ rarity: 0, stars: 2 }, rules, rich).ready, false);
  assert.deepEqual(upgradeStep({ rarity: 0, stars: 3 }, rules, poor), { stars: 3, arcEnergy: 100, starsOk: true, arcOk: false,
    coreOk: true, ready: false });
  const noCore = balanceByRole([{ id: ARC, balance: 500 }], rules);
  assert.equal(upgradeStep({ rarity: 1, stars: 10 }, rules, noCore).coreOk, false);
  assert.equal(upgradeStep({ rarity: 1, stars: 10 }, rules, rich).ready, true);
  // none for a mini at the highest rarity, or one every player owns (it has no levels in the save)
  assert.equal(upgradeStep({ rarity: 2, stars: 99 }, rules, rich), null);
  assert.equal(upgradeStep({ rarity: 0, stars: 3, synthetic: true }, rules, rich), null);
  assert.equal(upgradeStep({ rarity: 0, stars: 3 }, null, rich), null, 'without the game\'s rules');
  assert.equal(balanceByRole(undefined, rules)('arcEnergy'), 0);
  assert.equal(newMiniName('0123456789abcdef'), 'New mini 01234567');
});

test('the free gift is told by its offer\'s name', () => {
  for (const name of ['FreeGift_TomeStoreOffer', 'FreeGift_GridResetStoreOffer']) assert.equal(isFreeGift(name), true);
  for (const name of ['Daily_Coins', 'FreeGiftish', 'Special_FreeGift_X', '', undefined, null]) assert.equal(isFreeGift(name), false);
});

// The notifications, for one account with a reward goal in each of two events of slot A
function due(account, { types = ['planAffordable', 'eventEnding', 'upgradeReady', 'freeGift', 'dailyReset'], at = now, more = {} } = {}) {
  const settings = defaultSettings();
  for (const id of Object.keys(settings.types)) settings.types[id].on = types.includes(id);
  return dueNotifications({ now: at, accounts: [{ id: 'acc', label: 'Main', units: [], currencies: [], ...account }], events, rules,
    store: { offers: { 1: { name: 'FreeGift_TomeStoreOffer' }, 2: { name: 'Daily_Coins' } } }, pvp: null, settings, multi: false,
    plans: { acc: { Arthas: { cost: 30, label: 'the avatar' }, Onyxia: { cost: 30, label: 'the emote' },
      DMF05: { cost: 5, label: 'a tome' } } },
    ...more });
}

test('the ticket notifications count only the tickets of the event that runs, as the Calendar does', () => {
  const currencies = [{ id: A, balance: 40 }, { id: C, balance: 7 }];
  const told = due({ currencies });
  assert.deepEqual(told.filter((n) => n.type === 'planAffordable').map((n) => n.body),
    ['You have 40 tickets, enough for the avatar in Arthas Reforged (costs 30).'], 'a goal in an event that does not run is not told of');
  assert.match(told.find((n) => n.type === 'eventEnding').body, /^You still have 40 tickets to spend\.$/);
  // every goal the notification tells of is one the page's rule gives the tickets for, and the other way round
  for (const ev of events.events) {
    const page = ticketsFor(ev, currencies, { events, now });
    const notified = told.some((n) => n.key.startsWith(`plan:acc:${ev.id}:`));
    assert.equal(notified, page !== null && page >= 30, ev.id);
  }
  // two events that share a slot and both run: the tickets are the later one's, and the earlier one has none, though
  // it still runs and has a goal
  const earlier = { id: 'Onyxia', saveId: 'e0', name: 'Onyxia\'s Lair', currency: 'A', schedule: once(-5 * DAY, HOUR) };
  const both = { ...events, events: [...events.events.filter((ev) => ev.id !== 'Onyxia'), earlier] };
  const during = due({ currencies }, { more: { events: both } });
  assert.deepEqual(during.filter((n) => n.type === 'planAffordable').map((n) => n.key), ['plan:acc:Arthas:30']);
  assert.deepEqual(during.filter((n) => n.type === 'eventEnding').map((n) => [n.about, /still have 40 tickets/.test(n.body)]),
    [['Onyxia\'s Lair', false], ['Arthas Reforged', true]], 'the one that ends without tickets is told of without any');
});

test('the upgrade notification is for the minis the page counts as ready', async () => {
  const currencies = [{ id: ARC, balance: 500 }, { id: CORE, balance: 1 }];
  const units = [
    { id: 'u1'.padEnd(32, '0'), slug: 'footman', name: 'Footman', rarity: 0, stars: 3 },
    { id: 'u2'.padEnd(32, '0'), slug: 'gryphon', name: 'Gryphon Rider', rarity: 0, stars: 1 },
    { id: 'abcdef0123'.padEnd(32, '0'), slug: null, rarity: 1, stars: 10 }, // (the game data doesn't have it yet)
    { id: 'u4'.padEnd(32, '0'), slug: 'max', name: 'Maxed', rarity: 2, stars: 50 },
  ];
  const told = due({ currencies, units }).filter((n) => n.type === 'upgradeReady');
  assert.deepEqual(told.map((n) => n.body), ['Footman can be upgraded to Uncommon.', 'New mini abcdef01 can be upgraded to Rare.']);
  // the page's own answer for the same account
  setTables(rules, { minis: [] });
  setState({ units, currencies });
  try {
    assert.deepEqual(units.filter((u) => nextUpgrade(u)?.ready).map((u) => u.id), told.map((n) => n.key.split(':')[2]));
  } finally {
    setState(null);
  }
});

test('the free gift and the daily reset are told of by the shared rules', () => {
  const expires = new Date(now - HOUR).toISOString();
  const shop = { offers: [{ offer: 1, expires }, { offer: 2, expires }] };
  assert.deepEqual(due({ shop }).filter((n) => n.type === 'freeGift').map((n) => n.title), ['Free gift ready']);
  const reset = lastDailyReset(now);
  assert.deepEqual(due({}, { at: reset + HOUR }).filter((n) => n.type === 'dailyReset').map((n) => n.key),
    [`daily:${new Date(reset).toISOString().slice(0, 10)}`]);
  assert.deepEqual(due({}, { at: reset + 4 * HOUR }).filter((n) => n.type === 'dailyReset'), [], 'too long ago to announce');
});

test('the upgrade curve: XP from level to level, and stars and costs from rarity to rarity', () => {
  const curve = { xpToNext: { 1: 10, 2: 20, 3: 40 }, maxXpLevel: 4,
    rarities: [{}, {}, {}], rarityUpgrade: [{ stars: 5, arcEnergy: 100 }, { stars: 10, arcEnergy: 300, core: 'epicCore' }] };
  assert.deepEqual([1, 2, 3, 4].map((l) => xpBefore(curve, l)), [0, 10, 30, 70]);
  assert.equal(xpToMax({ xpLevel: 1, xp: 4, xpNeeded: 10 }, curve), 6 + 20 + 40);
  assert.equal(xpToMax({ xpLevel: 4, xp: 0, xpNeeded: 0 }, curve), 0);
  assert.deepEqual([0, 1, 2].map((r) => starsBefore(curve, r)), [0, 5, 15]);
  assert.deepEqual(rarityNumbers(curve), [0, 1, 2]);
  assert.deepEqual(rarityNumbers({}), [0, 1, 2, 3, 4], 'five when the rules name none');
  assert.deepEqual(remainingToTop({ rarity: 0, stars: 3 }, curve), { arcEnergy: 400, stars: 12, cores: { epicCore: 1 } });
  assert.deepEqual(remainingToTop({ rarity: 2, stars: 0 }, curve), { arcEnergy: 0, stars: 0, cores: {} });
  assert.deepEqual(remainingToTop({ rarity: 0, stars: 0, synthetic: true }, curve), { arcEnergy: 0, stars: 0, cores: {} });
});

test('the daily reset: the last one before now, and today\'s, written in the player\'s time right all year', () => {
  const at = (h, m = 0) => Date.UTC(2026, 4, 10, h, m);
  assert.equal(lastDailyReset(at(DAILY_RESET_HOUR)), at(DAILY_RESET_HOUR), 'at the hour itself');
  assert.equal(lastDailyReset(at(DAILY_RESET_HOUR, 1)), at(DAILY_RESET_HOUR));
  assert.equal(lastDailyReset(at(DAILY_RESET_HOUR) - 1), at(DAILY_RESET_HOUR) - DAY, 'the day before\'s, until the hour comes');
  // (summer: daylight saving moves the local hour, which a fixed January date would get wrong)
  assert.equal(resetToday(Date.UTC(2026, 6, 1, 3)), Date.UTC(2026, 6, 1, DAILY_RESET_HOUR));
  assert.equal(resetToday(Date.UTC(2026, 0, 15, 23)), Date.UTC(2026, 0, 15, DAILY_RESET_HOUR));
  const local = (t) => new Date(t).toLocaleTimeString('en-US', { timeZone: 'Europe/London', hour: 'numeric' });
  assert.deepEqual([local(resetToday(Date.UTC(2026, 6, 1))), local(resetToday(Date.UTC(2026, 0, 15)))], ['7 PM', '6 PM'],
    'in the UK the reset is 7 PM in summer and 6 PM in winter');
});

test('how many of the minis ready to upgrade the account can pay for together, not each alone', () => {
  // 400 Arc Energy and one core: three minis each need 300 Arc Energy and a core; each is ready, one is payable
  const steps = [{ arcEnergy: 300, core: 'rareCore' }, { arcEnergy: 300, core: 'rareCore' }, { arcEnergy: 300, core: 'rareCore' }];
  const have = (arc, cores) => balanceByRole([{ id: ARC, balance: arc }, { id: CORE, balance: cores }], rules);
  assert.equal(payableUpgrades(steps, have(400, 1)), 1);
  assert.equal(payableUpgrades(steps, have(400, 3)), 1, 'the cores are enough, the Arc Energy is not');
  assert.equal(payableUpgrades(steps, have(900, 2)), 2, 'the cores are short');
  assert.equal(payableUpgrades(steps, have(900, 3)), 3);
  // the cheaper ones first, so as many as possible are paid for
  assert.equal(payableUpgrades([{ arcEnergy: 500 }, { arcEnergy: 100 }, { arcEnergy: 100 }], have(250, 0)), 2);
  assert.equal(payableUpgrades([], have(250, 0)), 0);
});

test('a mini\'s talent slots are the rarity\'s, but never more than the talents the mini has', () => {
  const r = { talentSlotsByRarity: [0, 1, 2, 3] };
  const unit = { rarity: 3, talents: 0 };
  assert.equal(talentsOf(unit, { talents: [1, 2, 3] }, r).slots, 3);
  assert.equal(talentsOf(unit, { talents: [1, 2] }, r).slots, 2, 'a mini with two talents has two slots to fill');
  assert.equal(talentsOf(unit, { talents: [] }, r).slots, 0);
  assert.equal(talentsOf(unit, null, r).slots, 3, 'a mini the game data lacks: as most minis have');
});

test('the slots a rarity unlocks are counted for the mini\'s own talents, also for the rarity it upgrades to', () => {
  const r = { talentSlotsByRarity: [0, 1, 2, 3] };
  assert.equal(talentSlotsAt(3, { talents: [1, 2] }, r), 2);
  assert.equal(talentSlotsAt(3, { talents: [1, 2, 3] }, r), 3);
  assert.equal(talentSlotsAt(9, { talents: [1, 2, 3] }, r), 3, 'a rarity the rules do not know has the most they give');
  assert.equal(talentSlotsAt(9, { talents: [1, 2, 3] }, {}), 0, 'with no table at all there are none');
  assert.equal(talentSlotsAt(2, null, r), 2);
});

// (the shipped tables are built from the game, so they are not in a fresh checkout or on CI)
const haveGameData = existsSync(new URL('../gamedata/rules.json', import.meta.url));
test('the upgrade and talent rules in the real game data agree with each other and with the minis', { skip: !haveGameData }, async () => {
  const { readFileSync } = await import('node:fs');
  const read = (name) => JSON.parse(readFileSync(new URL(`../gamedata/${name}`, import.meta.url), 'utf8'));
  const real = read('rules.json'), { minis } = read('minis.json');
  // each rarity step names a core the rules have a currency for, and the steps lead from one rarity to the next
  real.rarityUpgrade.forEach((step, i) => {
    assert.equal(step.to, i + 1);
    if (step.core) assert.ok(real.currencyIds[step.core], `${step.core} is a currency`);
  });
  assert.equal(real.talentSlotsByRarity.length, real.rarities.length, 'a slot count for every rarity');
  // no rarity unlocks more slots than the most talents a mini has, so the mini's own count only ever lowers it
  assert.ok(Math.max(...real.talentSlotsByRarity) <= Math.max(...minis.map((m) => m.talents.length)));
  assert.ok(real.armySlots.diamondValorCost > 0);
});
