// Display formatting shared by the page and the server. Numbers are always shown in en-US. Times and dates follow the
// PC's own locale (the browser's on the page, the system's in a toast), so a 24 hour PC shows 24 hours everywhere.
import { SECOND, MINUTE, HOUR, DAY, MB } from './constants.js';
import { DAILY_RESET_WORDS, resetToday } from './game-rules.js';

const LOCALE = 'en-US';
let timeLocale; // undefined: the PC's own
/** Sets the locale times are written in, for tests; undefined is the PC's own again. */
export const setTimeLocale = (locale) => { timeLocale = locale; };

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g,
  (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// (a number that is no real number, from data that is damaged or a sum that went wrong, is a dash: never "NaN")
export const fmt = (n) => (typeof n === 'number' ? (Number.isFinite(n) ? n.toLocaleString(LOCALE) : '-') : n);
// What is said of a mini the game data has no entry for yet: the one phrase, in the forms it is said in.
const IN_DATA = 'in the tracker\'s game data yet';
/** After a mini's name ("Some mini isn't in ..."). */
export const NOT_IN_DATA = `isn't ${IN_DATA}`;
/** After several minis ("Some minis aren't in ..."). */
export const ARENT_IN_DATA = `aren't ${IN_DATA}`;
/** As a label or a tip, and (lower case) after a count ("2 not in ..."). */
export const NOT_IN_DATA_LABEL = `Not ${IN_DATA}`;
/** "1 win", "3 wins". `many` defaults to `one` with an s. */
export const plural = (n, one, many = `${one}s`) => `${fmt(n)} ${n === 1 ? one : many}`;
export const megabytes = (bytes) => (bytes / MB).toFixed(1);

const dateFormat = (options) => (t) => new Date(t).toLocaleString(timeLocale, options);
/** "Thu, Nov 19, 7:00 PM" */
export const when = dateFormat({ weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
/** "Nov 19, 7:00 PM" */
export const dateTime = dateFormat({ month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
/** "Nov 19" */
export const dayOnly = dateFormat({ month: 'short', day: 'numeric' });
/** "Nov 19, 2026" */
export const dayWithYear = dateFormat({ month: 'short', day: 'numeric', year: 'numeric' });
/** "Thursday, November 19" */
export const longDay = dateFormat({ weekday: 'long', month: 'long', day: 'numeric' });
/** "Thu, Nov 19" */
export const shortDay = dateFormat({ weekday: 'short', month: 'short', day: 'numeric' });
/** "Thu 7:00 PM" */
export const weekdayTime = dateFormat({ weekday: 'short', hour: 'numeric', minute: '2-digit' });
/** "7:00 PM" */
export const timeOnly = dateFormat({ hour: 'numeric', minute: '2-digit' });

/** When the daily reset is, worked out for the day `now` falls on: "8:00 PM your time today (18:00 UTC)". */
export const dailyResetLine = (now) => `${timeOnly(resetToday(now))} your time today (${DAILY_RESET_WORDS})`;

/** The local calendar day of a time as YYYY-MM-DD. A key for daily records, not for display. */
export function localDay(t = Date.now()) {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const FURTHEST_ZONES = 26 * HOUR; // the time between the two time zones that are furthest apart
/**
 * The day a daily record made now belongs to, when there are records of `days`: today, or the last of them when the PC
 * was set to a time zone further west and that day has yet to begin again there. A day further ahead than any time zone
 * is from a clock that was wrong once, and doesn't count.
 */
export function recordDay(days, now = Date.now()) {
  const today = localDay(now), furthest = localDay(Number(now) + FURTHEST_ZONES);
  return days.reduce((last, day) => (day > last && day <= furthest ? day : last), today);
}

/** A countdown in short form: "2d 3h", "4h 12m", "35m". Rounded up; under a minute is "under 1 min", never "0m". */
export function span(ms) {
  if (ms < MINUTE) return 'under 1 min';
  const m = Math.ceil(ms / MINUTE);
  const perDay = DAY / MINUTE, perHour = HOUR / MINUTE;
  const d = Math.floor(m / perDay), h = Math.floor((m % perDay) / perHour), min = m % perHour;
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${min}m`;
  return `${min}m`;
}

/** A duration for a sentence: "2 days", "5 hours", "20 minutes". */
export function spanWords(ms) {
  if (ms >= 2 * DAY) return plural(Math.round(ms / DAY), 'day');
  if (ms >= HOUR) return plural(Math.round(ms / HOUR), 'hour');
  return plural(Math.max(1, Math.round(ms / MINUTE)), 'minute');
}

/**
 * How long ago a time was, at `now`: "12 seconds ago", "5 minutes ago", "3 hours ago", "1 day ago", then the date. The
 * amount is rounded first and the unit chosen after, so 59.6 seconds is "1 minute ago", not "60 seconds ago".
 */
export function ago(t, now = Date.now()) {
  if (!t) return 'never';
  const ms = Math.max(0, now - new Date(t));
  if (ms < SECOND / 2) return 'just now';
  const seconds = Math.round(ms / SECOND), minutes = Math.round(ms / MINUTE), hours = Math.round(ms / HOUR);
  if (seconds < 60) return `${plural(seconds, 'second')} ago`;
  if (minutes < 60) return `${plural(minutes, 'minute')} ago`;
  if (hours < 24) return `${plural(hours, 'hour')} ago`;
  if (hours === 24) return '1 day ago';
  return dateTime(t);
}

/** Game text in capitals ("MAJOR TOME") in title case ("Major Tome"); other text unchanged. */
export const titleCase = (s) => (s && s === s.toUpperCase()
  ? s.toLowerCase().replace(/(^|[\s.'-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()).replace(/'S\b/g, "'s")
  : s);
