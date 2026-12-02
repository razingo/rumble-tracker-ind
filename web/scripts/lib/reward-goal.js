// A reward goal: "notify me when I have enough tickets" for rewards picked in an event's reward tree. A goal belongs to
// one run of its event, the one it was set in (or the next, when it was set before the event began), and is over once
// that run ends: events such as the Darkmoon Faire come back under the same name. The Calendar, the notifications and
// the server, which drops goals that are over, all ask this.
import { occurrences } from './schedule.js';
import { DAY } from './constants.js';

const LOOK_AHEAD = 400 * DAY; // (an event comes back within a year)

/**
 * The run of `ev` a goal belongs to: { start, end }, or null when the event has none left. A goal saved before goals
 * named their run (no `set`) belongs to the run going on now, or the next.
 */
export function goalRun(goal, ev, now) {
  const from = Date.parse(goal?.set || '') || now;
  return occurrences(ev, from, from + LOOK_AHEAD)[0] || null;
}

/**
 * Whether a goal's run is over. A goal of an event the game data doesn't list (`ev` missing) is over when the game
 * data's events are read and list some (`events`, events.json's list): the event is gone. Without them it is kept, as
 * nothing says it ended.
 */
export const goalOver = (goal, ev, now, events = null) => (ev ? (goalRun(goal, ev, now)?.end ?? -Infinity) <= now
  : Array.isArray(events) && events.length > 0);

/**
 * Whether `goal` is the goal for `plan`, the rewards picked now (rewardPlan in calendar.js): the same picks, in any
 * order. A goal saved before goals kept their picks is matched by what it costs.
 */
export function goalFor(goal, plan) {
  if (!goal || !plan) return false;
  if (!Array.isArray(goal.picks)) return goal.cost === plan.cost;
  return goal.picks.length === plan.picked.size && goal.picks.every((k) => plan.picked.has(k));
}

/**
 * The rewards a reward tree opens with: those of the goal set for the event (`goal`, one still running), so a goal is
 * seen and can be removed when the tree is opened again; else none. `keys` are the tree's rewards' keys: a pick the
 * tree no longer has (game data read again) is left out. An older goal, saved without its picks, opens with none.
 */
export const openingPicks = (goal, keys) => (Array.isArray(goal?.picks) ? goal.picks.filter((k) => keys.includes(k)) : []);

/** An account's goals ({ [eventId]: goal }) without those that are over. `events` is events.json's list. */
export function liveGoals(goals, events, now) {
  const byId = new Map((events || []).map((e) => [e.id, e]));
  return Object.fromEntries(Object.entries(goals || {}).filter(([id, goal]) => !goalOver(goal, byId.get(id), now, events)));
}
