// The parts every chart shares (web/scripts/chart.js): the dates under a chart are written one way, "Nov 19", and the
// time scale, the line and the y label the Progress and PvP charts draw with.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chartFrame, linePath, timeScale, yLabel, padFor, labelRows, rangeAxis, barLayout, lineLayout,
  chartDot } from '../web/scripts/chart.js';
import { dayOnly } from '../web/scripts/lib/format.js';
import { fakePage, mockFetch, iso } from './helpers.mjs';

test('a chart writes its first and last date as every chart does', () => {
  const from = new Date(2026, 10, 19, 12).getTime(), to = new Date(2026, 11, 1, 12).getTime();
  const svg = chartFrame({ W: 100, H: 50, pad: 10, label: 'Coins per day', from, to }, '');
  assert.ok(svg.includes(`>${dayOnly(from)}</text>`) && svg.includes(`>${dayOnly(to)}</text>`));
  assert.doesNotMatch(svg, /11-19|2026-11/);
});

test('the left margin is sized from the widest label, so a big number is never cut off', () => {
  // a digit is at least half its font size wide; seven characters of 15 px type need over 52 px before the plot starts
  assert.ok(padFor(['123,456', '0'], 15) >= 7 * 7.5 + 6);
  assert.ok(padFor(['1,234,567,890'], 15) > padFor(['123,456'], 15));
  assert.ok(padFor(['5'], 15) >= 20, 'a small number still gets a margin');
  assert.equal(padFor([], 15) > 0, true);
});

test('labels that would print over each other are merged, the top and bottom kept before the middle', () => {
  const rows = [{ value: 100, y: 10 }, { value: 100, y: 10 }, { value: 50, y: 12 }];
  assert.deepEqual(labelRows(rows, 14), [{ value: 100, y: 10 }]);
  const spread = [{ value: 100, y: 10 }, { value: 0, y: 150 }, { value: 50, y: 80 }];
  assert.deepEqual(labelRows(spread, 14).map((r) => r.value), [100, 50, 0]);
  // the middle one goes first when it is too near both ends
  const close = [{ value: 10, y: 10 }, { value: 8, y: 30 }, { value: 9, y: 20 }];
  assert.deepEqual(labelRows(close, 14).map((r) => r.value), [10, 8]);
});

test('a flat range gets one label and the label sits exactly at the height of its value', () => {
  const axis = rangeAxis({ lo: 5000, hi: 5000, H: 170, minRange: 200, gap: 14 });
  // a range of 200 around the value, 10 percent of room each side: the value sits in the middle of 8 .. 162
  assert.equal(axis.y(5000), 85);
  assert.deepEqual(axis.labels, [{ value: 5000, y: 85 }]);
});

test('a range that is wide gets its top, middle and bottom, each at the height of its own value', () => {
  const axis = rangeAxis({ lo: 1000, hi: 3000, H: 170, minRange: 200, gap: 14 });
  assert.deepEqual(axis.labels.map((l) => l.value), [3000, 2000, 1000]);
  for (const l of axis.labels) assert.equal(l.y, axis.y(l.value));
  assert.ok(axis.y(3000) < axis.y(2000) && axis.y(2000) < axis.y(1000));
});

test('a tiny range keeps its labels apart, and a huge one still fits', () => {
  const tiny = rangeAxis({ lo: 5000, hi: 5003, H: 170, minRange: 200, gap: 14 });
  assert.equal(tiny.labels.length, 1, 'three apart on a 200 range are a pixel apart, so they are merged');
  const huge = rangeAxis({ lo: 0, hi: 123456789, H: 170, minRange: 200, gap: 14 });
  assert.deepEqual(huge.labels.map((l) => l.value), [123456789, 61728395, 0]);
  assert.ok(huge.labels.every((l) => l.y >= 0 && l.y <= 170));
});

test('bars: a day of nothing has no bar, a day of loss hangs below the base line', () => {
  const data = [{ value: 0 }, { value: 50 }, { value: -50 }];
  const lay = barLayout(data, { W: 560, H: 160, pad: 50 });
  // the plot is 136 high (24 .. 160) over a span of 100, so the base line is half way, 92
  assert.equal(lay.zeroY, 92);
  assert.equal(lay.bars[0].h, 0);
  assert.deepEqual([lay.bars[1].y, lay.bars[1].h, lay.bars[1].loss], [24, 68, false]);
  assert.deepEqual([lay.bars[2].y, lay.bars[2].h, lay.bars[2].loss], [92, 68, true]);
  assert.deepEqual(lay.ticks.map((t) => t.value), [50, 0, -50]);
  assert.deepEqual(lay.ticks.map((t) => t.y), [24, 92, 160]);
});

test('bars: with no loss the base line is the bottom, and days not tracked have no bar', () => {
  const gap = { days: 2, value: 10 };
  const lay = barLayout([{ value: 40 }, { value: 0, gap }, { value: 0, gap }, { value: 20 }], { W: 560, H: 160, pad: 50 });
  assert.equal(lay.zeroY, 160);
  assert.equal(lay.bars[1], null);
  assert.equal(lay.bars[0].h, 136);
  assert.equal(lay.bars[3].h, 68);
  assert.deepEqual(lay.ticks.map((t) => t.value), [40, 20, 0]);
});

test('a line over days keeps the days where they are: a gap of two weeks is a gap, not a steep slope', () => {
  const day = 86400000, t0 = Date.UTC(2026, 10, 1, 12);
  const pts = [0, 1, 15].map((n) => ({ t: t0 + n * day, value: 100 + n * 10 }));
  const lay = lineLayout(pts, { W: 560, H: 160, pad: 56 });
  const [a, b, c] = lay.points;
  assert.equal(a.x, 56);
  assert.ok(Math.abs((b.x - a.x) - (c.x - b.x) / 14) < 1e-9, 'one day is one fourteenth of the next fourteen');
  assert.equal(lay.points[0].y > lay.points[2].y, true, 'a higher value is higher up');
  assert.deepEqual(lay.ticks.map((t) => t.value), [250, 175, 100]);
});

test('every dot has a wide invisible area to point at, and a tip', () => {
  const dot = chartDot({ cx: 10, cy: 20, r: 3.5, cls: 'win', title: 'Nov 19: 5 <b>' });
  assert.match(dot, /<circle cx="10" cy="20" r="1[0-9](\.\d)?" fill="transparent"/);
  assert.match(dot, /<circle cx="10" cy="20" r="3.5" class="win"/);
  assert.equal(dot.match(/<title>/g).length, 1);
  assert.ok(dot.includes('Nov 19: 5 &lt;b&gt;'), 'the tip is escaped');
});

// the PvP charts, drawn in a page: this season, three losses at a rank floor (honor 5,000 each time, so a flat line)
const window = await fakePage('<!doctype html><body><div id="tab-pvp"></div></body>');
const DAY = 86400000, start = Date.UTC(2026, 10, 1, 12);
const PVP = { seasons: [{ id: 's', saveId: 's', name: 'Season S', start: iso(start), end: iso(start + 40 * DAY),
  rotation: { start: iso(start), periodDays: 60, sets: [['fog']] }, victoryRoad: [], endRewards: [], maps: [] }],
  modifiers: { fog: { name: 'Fog' } }, ranks: [{ name: 'Bronze', from: 0 }], victoryPoints: null };
mockFetch((url) => (url.startsWith('/static/pvp.json') ? PVP : { log: [] }));
const core = await import('../web/scripts/core.js');
core.ui.tab = 'pvp';
const entry = (i, honor, losses = 1) => ({ id: `m${i}`, t: iso(start + (i + 1) * DAY), season: 's', honor, vp: 0, dh: 0, dv: 0, losses });
const { renderPvp } = await import('../web/scripts/pvp.js');
/** The height of a square dot's middle. */
const centre = (rect) => Number(rect.getAttribute('y')) + Number(rect.getAttribute('height')) / 2;
async function charts(log) {
  core.setState({ account: 'acc', pvp: { season: 's', honor: log.at(-1).honor, vp: 0 }, pvpLog: log, pvpSeasons: [] });
  await renderPvp();
  return [...window.document.querySelectorAll('svg.pvp-chart')];
}

test('a PvP honor chart of a flat honor has one label, at the height of its line', async () => {
  const [honor] = await charts([entry(0, 5000), entry(1, 5000), entry(2, 5000)]);
  const labels = [...honor.querySelectorAll('text[dominant-baseline="middle"]')];
  assert.deepEqual(labels.map((l) => l.textContent), ['5,000']);
  const dots = [...honor.querySelectorAll('rect.loss')].map(centre);
  assert.equal(dots.length, 3);
  assert.equal(Number(labels[0].getAttribute('y')), dots[0]);
});

test('a PvP honor chart over a range has its top, middle and bottom, each level with its value', async () => {
  const [honor] = await charts([entry(0, 5000), entry(1, 5400), entry(2, 5800)]);
  const labels = [...honor.querySelectorAll('text[dominant-baseline="middle"]')];
  assert.deepEqual(labels.map((l) => l.textContent), ['5,800', '5,400', '5,000']);
  const dots = [...honor.querySelectorAll('rect.loss')].map(centre).reverse();
  assert.deepEqual(labels.map((l) => Number(l.getAttribute('y'))), dots, 'the labels are at the same heights as the dots');
});

test('every dot of the PvP charts can be pointed at, and the win rate chart tells every point', async () => {
  const log = [entry(0, 5000, 0), entry(1, 5000), entry(2, 5000, 0), entry(3, 5000)]
    .map((e, i) => (i % 2 ? e : { ...e, wins: 1, losses: 0 }));
  const [honor, rate] = await charts(log);
  for (const svg of [honor, rate]) {
    const hits = [...svg.querySelectorAll('circle[fill="transparent"]')];
    assert.equal(hits.length, 4, svg.getAttribute('aria-label'));
    assert.ok(hits.every((h) => Number(h.getAttribute('r')) >= 10 && h.querySelector('title')?.textContent.trim()));
  }
  assert.match(rate.querySelectorAll('circle[fill="transparent"] title')[0].textContent, /: 100% after 1 match$/);
});

// (below the page set up above: Node 22 starts a test as soon as it is written, before the top level awaits are done)
test('a loss is a square and a win a circle, so that colour is not the only difference', async () => {
  const square = chartDot({ cx: 10, cy: 20, r: 4, cls: 'loss', square: true, title: 'Nov 19: lost' });
  assert.match(square, /<rect x="6" y="16" width="8" height="8" [^>]*class="loss"/);
  assert.doesNotMatch(square.replace(/<circle[^>]*transparent[^>]*>/, ''), /<circle/, 'no round dot for it');
  assert.match(chartDot({ cx: 10, cy: 20, r: 4, cls: 'win', title: 'x' }), /<circle cx="10" cy="20" r="4" class="win"/);
  const log = [entry(0, 5000, 0), entry(1, 5000), entry(2, 5000, 0)].map((e, i) => (i % 2 ? e : { ...e, wins: 1, losses: 0 }));
  const [honor] = await charts(log);
  assert.equal(honor.querySelectorAll('rect.loss').length, 1);
  assert.equal(honor.querySelectorAll('circle.win').length, 2);
  assert.equal(honor.querySelectorAll('circle.loss').length, 0);
});
