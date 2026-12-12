// The page's half-minute tick: the words of countdowns and "ago" times are written again in place, so the tab is not
// drawn anew for them (which would make every picture again). A countdown that has run out is reported, so the tab is
// drawn once to move what it ended (a running event, a G.R.I.D. that refreshed).
import { span, ago } from './lib/format.js';

/** A countdown to time `until` as the page writes it: a span the tick keeps true. */
export const countdown = (until, now = Date.now()) => `<span data-until="${until}">${span(until - now)}</span>`;

/** A time as "5 minutes ago", in a span the tick keeps true. `t` is a time or its ISO text. */
export const agoSpan = (t, now = Date.now()) => `<span data-ago="${new Date(t).toISOString()}">${ago(t, now)}</span>`;

/**
 * Writes the countdowns and "ago" times in `root` for the time `now`. Gives true when a countdown has run out, so
 * that what it was counting to is drawn anew.
 */
export function tickPage(root, now = Date.now()) {
  let ended = false;
  for (const el of root.querySelectorAll('[data-until]')) {
    const until = Number(el.dataset.until);
    if (until <= now) ended = true;
    const words = span(until - now);
    if (el.textContent !== words) el.textContent = words;
  }
  for (const el of root.querySelectorAll('[data-ago]')) {
    const words = ago(el.dataset.ago, now);
    if (el.textContent !== words) el.textContent = words;
  }
  return ended;
}
