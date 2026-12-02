// The Progress tab (web/scripts/progress.js), drawn in a page: its charts from the history in the state.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakePage, RULES } from './helpers.mjs';

const window = await fakePage('<!doctype html><body><div id="tab-progress"></div></body>');
const { setTables, setState } = await import('../web/scripts/core.js');
const { renderProgress, barSummary, lineSummary } = await import('../web/scripts/progress.js');
setTables(RULES, { minis: [] });

test('a total level that did not change is one line across the middle of its chart, with its one value', () => {
  const days = ['2026-11-01', '2026-11-02', '2026-11-03'].map((day) => ({ day, lv: 120 }));
  setState({ units: [], currencies: [], progress: { days } });
  renderProgress();
  const chart = window.document.querySelector('svg[aria-label^="levels over time"]');
  assert.ok(chart, 'the chart is drawn');
  const H = 160; // (the chart's height, progress.js)
  // (the y labels: chart.js sets them by their middle, and the dates under the chart by their baseline)
  const labels = [...chart.querySelectorAll('text[dominant-baseline="middle"]')];
  assert.deepEqual(labels.map((t) => [t.textContent, Number(t.getAttribute('y'))]), [['120', H / 2 + 4]],
    'one label, beside the line, not the same value at the top and the bottom');
  const ys = [...chart.querySelectorAll('circle')].map((c) => Number(c.getAttribute('cy')));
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
