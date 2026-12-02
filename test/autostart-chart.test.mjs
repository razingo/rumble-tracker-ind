// Two small things the pages and the launcher rely on: the command Start with Windows registers (the launcher must
// know its flag), and the parts the Progress and PvP charts draw with.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { autostartCommand } from '../server/platform/windows/autostart.mjs';

test('Start with Windows runs the exe in quotes with the flag the launcher starts without a window for', () => {
  const cmd = autostartCommand('C:\\Users\\Some One\\Rumble Tracker\\RumbleTracker.exe');
  assert.equal(cmd, '"C:\\Users\\Some One\\Rumble Tracker\\RumbleTracker.exe" --background');
  const flag = cmd.split(' ').pop();
  assert.match(readFileSync('desktop/launcher.cjs', 'utf8'), new RegExp(`args\\.has\\('${flag}'\\)`), 'the launcher reads the flag');
});

const { linePath, timeScale, yLabel } = await import('../web/scripts/chart.js');

test('the chart\'s time scale puts the first time at the left padding and the last 8 short of the edge', () => {
  const x = timeScale({ W: 600, pad: 40 }, 1000, 3000);
  assert.equal(x(1000), 40);
  assert.equal(x(3000), 600 - 8);
  assert.equal(x(2000), 40 + (600 - 48) / 2);
  assert.equal(timeScale({ W: 600, pad: 40 }, 5, 5)(5), 40, 'a single moment does not divide by zero');
});

test('a line goes through its points in one path, and a y label sits right-aligned against the plot', () => {
  const path = linePath([[0, 10], [5.55, 20.04], [10, 5]], '#abc');
  assert.match(path, /d="M0.0,10.0 L5.5,20.0 L10.0,5.0"/);
  assert.match(path, /stroke="#abc"/);
  const label = yLabel(40, 12, 'a < b');
  assert.match(label, /x="34" y="12"/);
  assert.match(label, /a &lt; b/, 'the text is escaped');
});
