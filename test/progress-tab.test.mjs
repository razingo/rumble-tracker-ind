// The Progress tab (web/scripts/progress.js), drawn in a page: its charts from the history in the state.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakePage, RULES } from './helpers.mjs';

const window = await fakePage('<!doctype html><body><div id="tab-progress"></div></body>');
const { setTables, setState } = await import('../web/scripts/core.js');
const { renderProgress, barSummary, lineSummary } = await import('../web/scripts/progress.js');
setTables({ ...RULES, currencyIds: { ...RULES.currencyIds, coins: 'c1' } }, { minis: [] });

test('a total level that did not change is one line across the middle of its chart, with its one value', () => {
  const days = ['2026-11-01', '2026-11-02', '2026-11-03'].map((day) => ({ day, lv: 120 }));
  setState({ units: [], currencies: [], progress: { days } });
  renderProgress();
  const chart = window.document.querySelector('svg[aria-label^="levels over time"]');
  assert.ok(chart, 'the chart is drawn');
  const H = 160; // (the chart's height, progress.js)
  // (the y labels: chart.js sets them by their middle, and the dates under the chart by their baseline)
  const labels = [...chart.querySelectorAll('text[dominant-baseline="middle"]')];
  assert.deepEqual(labels.map((t) => [t.textContent, Number(t.getAttribute('y'))]), [['120', H / 2]],
    'one label, at the height of the line, not the same value at the top and the bottom');
  const ys = [...chart.querySelectorAll('circle[r="4"]')].map((c) => Number(c.getAttribute('cy')));
  assert.deepEqual(ys, [H / 2, H / 2, H / 2]);
  assert.match(chart.querySelector('path').getAttribute('d'), new RegExp(`^M[\\d.]+,${H / 2}\\.0( L[\\d.]+,${H / 2}\\.0){2}$`));
});

test('a chart with nothing in it says so in words, and no row is "slowest" when none has a date', () => {
  const days = ['2026-11-01', '2026-11-02', '2026-11-03'].map((day) => ({ day, lv: 0 }));
  setState({ units: [], currencies: [], progress: { days } });
  renderProgress();
  const doc = window.document;
  assert.equal(doc.querySelector('svg[aria-label="levels over time"]'), null);
  assert.ok([...doc.querySelectorAll('.chart-empty')].some((p) => p.textContent === 'No levels yet.'));
  assert.equal(doc.querySelector('.progress-table .slowest'), null);
  assert.doesNotMatch(doc.querySelector('.progress-hero').textContent, /slowest/);
});

test('a chart has its numbers in its label in one sentence, as the tips on the bars are for the pointer only', () => {
  const days = [{ day: '2026-11-01', value: 100 }, { day: '2026-11-02', value: 250.4 }, { day: '2026-11-03', value: 50 }];
  const bars = barSummary(days, 'coins');
  assert.match(bars, /^coins per day: 400 in 3 days, the most on .*2.* \(250\), about 133 a day on the days tracked$/);
  // days not tracked count in the total, not in the best day or the average
  const gap = { days: 2, value: 1000 };
  const gapped = [days[0], { day: '2026-11-02', value: 0, gap }, { day: '2026-11-03', value: 0, gap }, { day: '2026-11-04', value: 40 }];
  assert.match(barSummary(gapped, 'coins'), /^coins per day: 1,140 in 4 days, the most on .*1.* \(100\), about 70 a day/);
  const line = lineSummary(days, 'levels');
  assert.match(line, /^levels over time: 100 on .*, 50 on .*, between 50 and 250\.4$/);
  setState({ units: [], currencies: [], progress: { days: days.map((d) => ({ day: d.day, lv: d.value })) } });
  renderProgress();
  assert.match(window.document.querySelector('svg[aria-label^="levels over time"]').getAttribute('aria-label'), /between 50 and 250/);
});

// a history of lifetime totals of coins, one point a day from 1 Nov 2026
const coinDays = (totals, start = 1) => totals.map((n, i) => ({ day: `2026-11-${String(start + i).padStart(2, '0')}`,
  t: Date.UTC(2026, 10, start + i, 12), lv: 100, cur: { c1: [0, n] } }));
const bars = (svg) => [...svg.querySelectorAll('g.progress-bar')];
const solid = (g) => [...g.querySelectorAll('rect:not([fill="transparent"])')];

test('a day of nothing has no bar, and a day of loss hangs below the base line in its own colour', () => {
  setState({ units: [], currencies: [], progress: { days: coinDays([0, 1000, 1000, 900]) } });
  renderProgress();
  const svg = window.document.querySelector('svg[aria-label^="coins per day"]');
  assert.deepEqual(bars(svg).map((g) => solid(g).length), [1, 0, 1], 'the day of nothing has nothing to see');
  const base = Number(svg.querySelector('line.axis').getAttribute('y1'));
  const [gain, , loss] = bars(svg).map((g) => solid(g)[0]);
  assert.equal(Number(gain.getAttribute('y')) + Number(gain.getAttribute('height')), base, 'a gain stands on the base line');
  assert.equal(Number(loss.getAttribute('y')), base, 'a loss hangs from it');
  assert.notEqual(loss.getAttribute('fill'), gain.getAttribute('fill'));
  assert.ok(base < 160, 'the base line is lifted to leave room for the loss');
});

test('a big number keeps its margin, and the tip of a bar is one line with the unit name escaped', () => {
  setState({ units: [], currencies: [], currencyNames: { c1: '<i>Coins' }, progress: { days: coinDays([0, 123456, 123456]) } });
  renderProgress();
  const svg = window.document.querySelector('svg[aria-label^="<i>Coins per day"]');
  assert.ok(svg, 'drawn');
  assert.equal(svg.querySelector('i'), null, 'the name is text, not markup');
  const label = [...svg.querySelectorAll('text[dominant-baseline="middle"]')].find((t) => t.textContent === '123,456');
  assert.ok(label, 'the top number is written in full');
  // seven characters of 15 px type are at least 7 * 7.5 wide, and the label ends at its x
  assert.ok(Number(label.getAttribute('x')) >= 7 * 7.5);
  const tip = svg.querySelector('g.progress-bar title').textContent;
  assert.match(tip, /^[^\n]+: 123,456 <i>Coins$/);
});

test('the days of the levels chart are where their dates are: two weeks without the tracker is a gap', () => {
  const days = [['2026-11-01', 100], ['2026-11-02', 110], ['2026-11-16', 150]].map(([day, lv]) => ({ day, lv }));
  setState({ units: [], currencies: [], progress: { days } });
  renderProgress();
  const svg = window.document.querySelector('svg[aria-label^="levels over time"]');
  const [a, b, c] = [...svg.querySelectorAll('circle[r="4"]')].map((d) => Number(d.getAttribute('cx')));
  assert.ok(Math.abs((c - b) - 14 * (b - a)) < 0.5, 'the second step is fourteen times the first');
  const labels = [...svg.querySelectorAll('text[dominant-baseline="middle"]')].map((t) => t.textContent);
  assert.deepEqual(labels, ['150', '125', '100'], 'top, middle and bottom');
});

test('every dot has a wide area to point at with its tip', () => {
  const days = [['2026-11-01', 100], ['2026-11-02', 110], ['2026-11-03', 150]].map(([day, lv]) => ({ day, lv }));
  setState({ units: [], currencies: [], progress: { days } });
  renderProgress();
  const svg = window.document.querySelector('svg[aria-label^="levels over time"]');
  const hits = [...svg.querySelectorAll('circle[fill="transparent"]')];
  assert.equal(hits.length, 3);
  assert.ok(hits.every((h) => Number(h.getAttribute('r')) >= 10 && h.querySelector('title')?.textContent.includes('levels')));
});
