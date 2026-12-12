// Event schedules and dungeon and raid rotations from gamedata/events.json. The Calendar and the server's
// notifications and currency names all use these, so they follow the same rules.
import { DAY } from './constants.js';
import { UNKNOWN } from './unknown.js';

const KINDS = ['once', 'nthWeekday', 'dayOfMonth'];

/** UTC time of the n-th weekday of a month at the given hour, or null when the month has no such weekday. */
function nthWeekdayUtc(y, m0, nth, weekday, hour) {
  const first = new Date(Date.UTC(y, m0, 1)).getUTCDay();
  return inMonth(y, m0, 1 + ((weekday - first + 7) % 7) + (nth - 1) * 7, hour);
}

/** UTC time of a day of a month at the given hour, or null when the month is shorter (no "February 31"). */
function inMonth(y, m0, day, hour) {
  const t = Date.UTC(y, m0, day, hour);
  return new Date(t).getUTCMonth() === m0 ? t : null;
}

/** What is wrong with a schedule so that it can never run, in words, or null when it is fine. */
export function scheduleProblem(s) {
  if (!s) return 'it has no schedule';
  if (!KINDS.includes(s.kind)) return `its kind of schedule, "${s.kind}", is not known to this version`;
  if (s.kind === 'once') {
    const a = Date.parse(s.start), b = Date.parse(s.end);
    if (b === a) return 'it ends when it starts';
    return b < a ? 'it ends before it starts' : null;
  }
  if (s.kind === 'dayOfMonth' && !(Number.isInteger(s.day) && s.day >= 1 && s.day <= 31)) return `day ${s.day} is not a day of the month`;
  return null;
}

/** Every run of an event overlapping [from, to): [{ start, end }] in ms. */
export function occurrences(ev, from, to) {
  const s = ev.schedule;
  const out = [];
  // (a schedule this version can't read has no runs, rather than a date that is not one)
  if (!s || !KINDS.includes(s.kind)) return out;
  if (s.kind === 'once') {
    const a = Date.parse(s.start), b = Date.parse(s.end);
    if (b > a && b > from && a < to) out.push({ start: a, end: b });
    return out;
  }
  const until = s.until ? Date.parse(`${s.until}T23:59:59Z`) : Infinity;
  const y0 = Math.max(s.fromYear, new Date(from).getUTCFullYear() - 1);
  const y1 = new Date(to).getUTCFullYear();
  for (let y = y0; y <= y1; y++) {
    const months = s.every === 'month' ? [...Array(12).keys()].filter((m) => y > s.fromYear || m >= s.month - 1) : [s.month - 1];
    for (const m of months) {
      const a = s.kind === 'nthWeekday' ? nthWeekdayUtc(y, m, s.nth, s.weekday, s.hourUtc) : inMonth(y, m, s.day, s.hourUtc);
      if (a === null) continue; // (a month without that day has no run)
      const b = a + s.days * DAY;
      if (a <= until && b > from && a < to) out.push({ start: a, end: b });
    }
  }
  return out;
}

/** What is wrong with a rotation so that it can never be shown, in words, or null when it is fine. */
export function rotationProblem(rot) {
  if (!Array.isArray(rot?.list) || !rot.list.length) return 'its list is empty';
  if (!(rot.periodDays > 0)) return 'its period is not a number of days';
  return Number.isNaN(Date.parse(rot.start)) ? 'its start is not a date' : null;
}

/** The rotation entry active at time t: { item, start, end } (item null for a rotation with nothing in it). */
export function rotationAt(rot, t) {
  const t0 = Date.parse(rot.start), p = rot.periodDays * DAY;
  const k = Math.floor((t - t0) / p);
  const n = rot.list?.length || 0;
  return { item: n ? rot.list[((k % n) + n) % n] : null, start: t0 + k * p, end: t0 + (k + 1) * p };
}

/**
 * The events table without the events and rotations this version can't run (no schedule, a kind of schedule it does not
 * know, an empty list): { table, skipped: [{ name, problem }] }. The rest of the table is as it was.
 */
export function usableEvents(table) {
  if (!table) return { table, skipped: [] };
  const skipped = [];
  const events = (table.events || []).filter((ev) => {
    const problem = !ev.schedule || !KINDS.includes(ev.schedule.kind) ? scheduleProblem(ev.schedule) : null;
    if (problem) skipped.push({ name: ev.name || ev.id || 'An event', problem });
    return !problem;
  });
  const rotations = (table.rotations || []).filter((rot) => {
    const problem = rotationProblem(rot);
    if (problem) skipped.push({ name: rot.label || rot.id || 'A rotation', problem });
    return !problem;
  });
  return { table: { ...table, events, rotations }, skipped };
}

/** Display name of a rotation entry: a string, or { name, type } ("… Siege"). */
export const rotationName = (item) => (typeof item === 'string' ? item : !item ? UNKNOWN.rotation
  : `${item.name}${item.type === 'Siege' ? ' Siege' : ''}`);
