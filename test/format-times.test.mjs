// Times shown the way the PC is set (web/scripts/lib/format.js) and the daily reset worded for today's date.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { timeOnly, when, setTimeLocale, dailyResetLine } from '../web/scripts/lib/format.js';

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
