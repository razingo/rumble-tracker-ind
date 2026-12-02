// The parts every chart shares (web/scripts/chart.js): the dates under a chart are written one way, "Nov 19", and the
// time scale, the line and the y label the Progress and PvP charts draw with.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chartFrame, linePath, timeScale, yLabel } from '../web/scripts/chart.js';
import { dayOnly } from '../web/scripts/lib/format.js';

test('a chart writes its first and last date as every chart does', () => {
  const from = new Date(2026, 10, 19, 12).getTime(), to = new Date(2026, 11, 1, 12).getTime();
  const svg = chartFrame({ W: 100, H: 50, pad: 10, label: 'Coins per day', from, to }, '');
  assert.ok(svg.includes(`>${dayOnly(from)}</text>`) && svg.includes(`>${dayOnly(to)}</text>`));
  assert.doesNotMatch(svg, /11-19|2026-11/);
});


