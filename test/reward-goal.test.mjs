// A reward goal belongs to one run of its event (web/scripts/lib/reward-goal.js), and "Goal set" means the rewards
// picked now.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { goalRun, goalOver, goalFor, liveGoals, openingPicks } from '../web/scripts/lib/reward-goal.js';
import { cleanPlan } from '../server/rules.mjs';
import { dueNotifications, defaultSettings } from '../server/notifications/notify.mjs';
import { testContext, iso } from './helpers.mjs';

// a fair every month from the 1st, for a week, at 16:00 UTC
const fair = { id: 'Fair', name: 'The Fair', currency: 'ticket', schedule: { kind: 'date', every: 'month', fromYear: 2026, month: 1,
  day: 1, hourUtc: 16, days: 7 } };
const at = (m, d, h = 12) => Date.UTC(2026, m - 1, d, h);

test('a goal belongs to the run it was set in, or the next when set between runs', () => {
  assert.deepEqual(goalRun({ set: iso(at(11, 3)) }, fair, at(11, 4)), { start: at(11, 1, 16), end: at(11, 8, 16) });
  assert.deepEqual(goalRun({ set: iso(at(11, 20)) }, fair, at(11, 21)).start, at(12, 1, 16), 'set before the next run began');
  assert.deepEqual(goalRun({}, fair, at(11, 4)).start, at(11, 1, 16), 'an older goal without a date: the run going on now');
});

test('a goal is over once its run ends, even though the event comes back under the same name', () => {
  const goal = { cost: 30, set: iso(at(11, 3)) };
  assert.equal(goalOver(goal, fair, at(11, 7)), false);
  assert.equal(goalOver(goal, fair, at(11, 9)), true);
  assert.equal(goalOver(goal, fair, at(12, 3)), true, 'next month\'s run is not this goal\'s');
  assert.equal(goalOver(goal, undefined, at(12, 3)), false, 'no events read: kept, as nothing says it ended');
  assert.equal(goalOver(goal, undefined, at(12, 3), []), false);
  assert.equal(goalOver(goal, undefined, at(12, 3), [fair]), true, 'an event the events read no longer list: over');
  assert.equal(goalOver(goal, { schedule: { kind: 'once', start: '2026-11-01', end: '2026-11-05' } }, at(12, 3)), true);
  assert.deepEqual(Object.keys(liveGoals({ Fair: goal, Gone: goal }, [fair], at(11, 4))), ['Fair']);
  assert.deepEqual(Object.keys(liveGoals({ Gone: goal }, null, at(11, 4))), ['Gone'], 'no events read: kept');
});

test('"Goal set" shows for the rewards picked, not for others that cost the same', () => {
  const plan = (keys, cost = 30) => ({ cost, picked: new Set(keys) });
  const goal = { cost: 30, picks: ['1-2', '3-1'] };
  assert.equal(goalFor(goal, plan(['3-1', '1-2'])), true, 'in any order');
  assert.equal(goalFor(goal, plan(['1-2', '3-3'])), false, 'the same cost, other rewards');
  assert.equal(goalFor(goal, plan(['1-2'])), false);
  assert.equal(goalFor({ cost: 30 }, plan(['4-4'])), true, 'an older goal without picks: by its cost');
  assert.equal(goalFor({ cost: 30 }, plan(['4-4'], 40)), false);
  assert.equal(goalFor(null, plan(['1-2'])), false);
});

test('a saved goal keeps the picks it names, cleaned', () => {
  assert.deepEqual(cleanPlan({ cost: 30, label: 'x', picks: ['1-2', '1-2', 'x', 7, '<b>'] }), { cost: 30, label: 'x', picks: ['1-2'] });
  assert.deepEqual(cleanPlan({ cost: 30, label: 'x' }), { cost: 30, label: 'x' }, 'none sent, none kept');
});

test('no "Enough tickets" for last month\'s goal while this month\'s run goes on', () => {
  const settings = defaultSettings();
  for (const id of Object.keys(settings.types)) settings.types[id].on = id === 'planAffordable';
  const account = { id: 'acc', label: 'Main', currencies: [{ id: 'tix', balance: 99 }], units: [], activeEvents: [] };
  const events = { events: [fair], currencies: { ticket: 'tix' } };
  const due = (goal) => dueNotifications({ now: at(12, 3), accounts: [account], events, rules: {},
    plans: { acc: { Fair: goal } }, settings, multi: false }).map((n) => n.type);
  assert.deepEqual(due({ cost: 30, label: 'the hat', set: iso(at(12, 2)) }), ['planAffordable']);
  assert.deepEqual(due({ cost: 30, label: 'the hat', set: iso(at(11, 2)) }), []);
});

test('the tracker drops the goals that are over, and keeps the rest', async (t) => {
  const { ctx, cleanup } = await testContext();
  t.after(cleanup); // (also when the test fails)
  await ctx.user.setPlan('acc', 'Fair', { cost: 30, label: 'the hat', set: iso(at(11, 2)) });
  await ctx.user.setPlan('acc', 'Other', { cost: 10, label: 'the cape', set: iso(at(11, 2)) });
  await ctx.user.dropPlans((id) => id === 'Fair');
  assert.deepEqual(Object.keys(ctx.user.plans.acc), ['Other']);
  assert.equal(ctx.user.dropPlans(() => false), null, 'nothing dropped, nothing saved');
});

test('a reward tree opens on its goal\'s rewards, so the goal is seen and can be removed', () => {
  const keys = ['0-0', '1-2', '3-1'];
  assert.deepEqual(openingPicks({ cost: 30, picks: ['1-2', '3-1'] }, keys), ['1-2', '3-1']);
  assert.deepEqual(openingPicks({ cost: 30, picks: ['1-2', '9-9'] }, keys), ['1-2'], 'a reward the tree no longer has: left out');
  assert.deepEqual(openingPicks({ cost: 30 }, keys), [], 'an older goal without its picks');
  assert.deepEqual(openingPicks(undefined, keys), [], 'no goal');
});
