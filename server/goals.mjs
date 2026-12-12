// Ending reward goals: a goal ends with the run of its event it was set in (the rule is
// web/scripts/lib/reward-goal.js). The server's start puts this on an hourly timer (main.mjs).
import { goalOver } from '../web/scripts/lib/reward-goal.js';

/**
 * Drops the reward goals that are over at `now` from the player's plans (and saves them when there were any). The
 * events are the game data's (ctx.tables.events): when they are not read, nothing says a goal ended, and all are kept.
 * Resolves once the plans are saved, to null when nothing was dropped.
 */
export function endGoals(ctx, now = Date.now()) {
  const events = ctx.tables.events?.events;
  return ctx.user.dropPlans((id, goal) => goalOver(goal, events?.find?.((e) => e.id === id), now, events));
}
