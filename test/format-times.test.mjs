// Times shown the way the PC is set (web/scripts/lib/format.js) and the daily reset worded for today's date.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { timeOnly, when, setTimeLocale, dailyResetLine, span, ago } from '../web/scripts/lib/format.js';

/** Runs `fn` with the process in time zone `zone`, then puts the old one back. */
function inZone(zone, fn) {
  const old = process.env.TZ;
  process.env.TZ = zone;
  try {
    return fn();
  } finally {
    if (old === undefined) delete process.env.TZ;
    else process.env.TZ = old;
  }
}

test('times follow the locale of the PC: a 24 hour PC shows 24 hours, and the date words follow too', () => {
  const t = new Date(2026, 10, 19, 19, 0).getTime();
  try {
    setTimeLocale('en-GB');
    assert.equal(timeOnly(t), '19:00');
    assert.match(when(t), /^Thu,? 19 Nov,? 19:00$/);
    setTimeLocale('en-US');
    assert.equal(timeOnly(t), '7:00 PM');
  } finally {
    setTimeLocale(undefined);
  }
});

test('the reset line is worked out for the date it is read on, so it is true in summer and in winter', () => {
  setTimeLocale('en-US');
  try {
    const summer = Date.UTC(2026, 6, 1, 12), winter = Date.UTC(2026, 0, 15, 12);
    assert.equal(inZone('America/New_York', () => dailyResetLine(summer)), '2:00 PM your time today (18:00 UTC)');
    assert.equal(inZone('America/New_York', () => dailyResetLine(winter)), '1:00 PM your time today (18:00 UTC)');
    assert.equal(inZone('Asia/Singapore', () => dailyResetLine(summer)), '2:00 AM your time today (18:00 UTC)');
  } finally {
    setTimeLocale(undefined);
  }
});

test('"ago" rounds first and then picks the unit, so no time reads as 60 seconds or 24 hours', () => {
  const now = Date.UTC(2026, 10, 19, 12);
  setTimeLocale('en-US');
  try {
    assert.equal(ago(now - 59_400, now), '59 seconds ago');
    assert.equal(ago(now - 59_600, now), '1 minute ago');
    assert.equal(ago(now - 59.4 * 60_000, now), '59 minutes ago');
    assert.equal(ago(now - 59.6 * 60_000, now), '1 hour ago');
    assert.equal(ago(now - 23.4 * 3_600_000, now), '23 hours ago');
    assert.equal(ago(now - 23.6 * 3_600_000, now), '1 day ago');
    assert.doesNotMatch(ago(now - 30 * 3_600_000, now), /ago/, 'a day and a half back is a date');
  } finally {
    setTimeLocale(undefined);
  }
});

test('a countdown rounds up and never reads 0m while the thing still runs', () => {
  assert.equal(span(1), 'under 1 min');
  assert.equal(span(29_000), 'under 1 min');
  assert.equal(span(59_999), 'under 1 min');
  assert.equal(span(0), 'under 1 min');
  assert.equal(span(-5), 'under 1 min');
  assert.equal(span(60_000), '1m');
  assert.equal(span(60_001), '2m');
  assert.equal(span(4 * 3_600_000 + 12 * 60_000 + 1), '4h 13m');
  assert.equal(span(3_600_000 - 1), '1h 0m');
  assert.equal(span(2 * 86_400_000 + 3 * 3_600_000 + 1), '2d 3h');
});
