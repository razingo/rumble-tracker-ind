// The Progress tab (web/scripts/progress.js), drawn in a page: its charts from the history in the state.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { fakePage, RULES } from './helpers.mjs';

const window = await fakePage('<!doctype html><body><div id="tab-progress"></div></body>');
const { setTables, setState } = await import('../web/scripts/core.js');
const { renderProgress } = await import('../web/scripts/progress.js');
setTables(RULES, { minis: [] });

test('a total level that did not change is one line across the middle of its chart, with its one value', () => {
  const days = ['2026-11-01', '2026-11-02', '2026-11-03'].map((day) => ({ day, lv: 120 }));
  setState({ units: [], currencies: [], progress: { days } });
  renderProgress();
  const chart = window.document.querySelector('svg[aria-label="levels over time"]');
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

// the page this file made is closed with it, so no timers or listeners outlive it
after(() => window.close());
