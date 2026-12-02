// Progress tab: daily income from the lifetime totals, level growth, and when every owned mini could be Legendary.
// The history comes from the server (progress.json).
import { chartFrame, yLabel, linePath } from './chart.js';
import { $, RULES, state } from './core.js';
import { DAY } from './lib/constants.js';
import { esc, fmt, dateTime, dayWithYear } from './lib/format.js';
import { progressPoints as pointsOf, enoughHistory, lifetimeOf as lifetimeAt, rateOf as rateOver, dailyDeltas as deltasOf,
  slowestRow } from './lib/planning.js';
import { currencyName, legendaryOutlook } from './units.js';

// The history's points, the rates and the days' changes are worked out in lib/planning.js, from the state's history.
const progressPoints = () => pointsOf(state?.progress);
const lifetimeOf = (pt, role) => lifetimeAt(pt, RULES.currencyIds[role]);
const rateOf = (get, days) => rateOver(progressPoints(), get, days);
const dailyDeltas = (get) => deltasOf(state?.progress, get);

const TOO_SHORT = '<p class="muted small">Needs at least two days of history.</p>';
// a day of the history (its local day key, "2026-11-19") as a time, for writing it as every chart does
const dayTime = (day) => new Date(`${day}T12:00`).getTime();
// a day's chart frame: the first and last day under the ends
/**
 * What a bar chart says in one sentence, for a screen reader: the total and the best day (tips are for hovering). The
 * total counts days the tracker did not run on (what came in over them); the best day and the average are of the days
 * it did.
 */
export function barSummary(data, unit) {
  const tracked = data.filter((d) => !d.gap);
  const gaps = [...new Set(data.filter((d) => d.gap).map((d) => d.gap))];
  const total = tracked.reduce((sum, d) => sum + d.value, 0) + gaps.reduce((sum, g) => sum + g.value, 0);
  const best = tracked.length ? tracked.reduce((a, d) => (d.value > a.value ? d : a), tracked[0]) : null;
  return `${unit} per day: ${fmt(Math.round(total))} in ${data.length} days${best ? `, the most on ${
    dayWithYear(dayTime(best.day))} (${fmt(Math.round(best.value))}), about ${fmt(Math.round(
    tracked.reduce((sum, d) => sum + d.value, 0) / tracked.length))} a day on the days tracked` : ''}`;
}
/** The tooltip of a stretch of days the tracker did not run on. */
const gapTitle = (gap) => `Not tracked: ${gap.value >= 0 ? '+' : ''}${fmt(Math.round(gap.value))} over these ${gap.days} days`;
/** What a line chart says in one sentence: where it began, where it is now, and its lowest and highest. */
export function lineSummary(data, unit) {
  const vals = data.map((d) => d.value);
  return `${unit} over time: ${fmt(vals[0])} on ${dayWithYear(dayTime(data[0].day))}, ${fmt(vals.at(-1))} on ${
    dayWithYear(dayTime(data.at(-1).day))}, between ${fmt(Math.min(...vals))} and ${fmt(Math.max(...vals))}`;
}
const dayFrame = (data, size, label) => ({ ...size, label, from: dayTime(data[0].day), to: dayTime(data[data.length - 1].day) });

function barChart(data, color, unit) {
  if (data.length < 2) return TOO_SHORT;
  // (nothing earned: said in words, not drawn as an empty chart)
  if (data.every((d) => !d.value && !d.gap?.value)) {
    return `<p class="muted small chart-empty">No ${esc(unit)} earned in these ${data.length} days.</p>`;
  }
  const size = { W: 560, H: 160, pad: 50 }; // (room for its labels at the size the tab draws them)
  const { W, H, pad } = size;
  const step = (W - pad) / data.length;
  const bw = Math.max(4, step - 3);
  const max = Math.max(1, ...data.filter((d) => !d.gap).map((d) => d.value));
  // (days not tracked: no bar, a faint band over the stretch, with what came in over it)
  const bands = [...new Set(data.filter((d) => d.gap).map((d) => d.gap))].map((gap) => {
    const first = data.findIndex((d) => d.gap === gap), last = data.findLastIndex((d) => d.gap === gap);
    return `<rect class="progress-gap" x="${pad + first * step}" y="0" width="${(last - first + 1) * step - 3}" height="${H}"
      rx="3"><title>${esc(gapTitle(gap))}</title></rect>`;
  }).join('');
  const bars = bands + data.map((d, i) => {
    if (d.gap) return '';
    const h = Math.max(1, (d.value / max) * (H - 24));
    const x = pad + i * step;
    return `<g class="progress-bar"><rect x="${x}" y="${H - h}" width="${bw}" height="${h}" rx="3" fill="${color}"/>
      <rect x="${x - 1}" y="0" width="${bw + 2}" height="${H}" fill="transparent"><title>${esc(dayWithYear(dayTime(d.day)))}:
        ${fmt(Math.round(d.value))} ${unit}</title></rect></g>`;
  }).join('');
  return chartFrame(dayFrame(data, size, barSummary(data, unit)),
    `${yLabel(pad, 12, fmt(Math.round(max)))}${yLabel(pad, H, '0')}${bars}`);
}

function lineChart(data, color, unit) {
  if (data.length < 2) return TOO_SHORT;
  if (data.every((d) => !d.value)) return `<p class="muted small chart-empty">No ${esc(unit)} yet.</p>`;
  const size = { W: 560, H: 160, pad: 56 };
  const { W, H, pad } = size;
  const vals = data.map((d) => d.value);
  const lo = Math.min(...vals), hi = Math.max(...vals), range = Math.max(1, hi - lo);
  const x = (i) => pad + (i / (data.length - 1)) * (W - pad - 6);
  // (a flat line, nothing changed: drawn across the middle, with its one value)
  const y = (v) => (hi === lo ? H / 2 : 8 + (1 - (v - lo) / range) * (H - 16));
  const dots = data.map((d, i) => `<circle cx="${x(i)}" cy="${y(d.value)}" r="4" fill="${color}" stroke="var(--panel)"
    stroke-width="2"><title>${esc(dayWithYear(dayTime(d.day)))}: ${fmt(d.value)} ${unit}</title></circle>`).join('');
  const labels = hi === lo ? yLabel(pad, H / 2 + 4, fmt(hi)) : `${yLabel(pad, 12, fmt(hi))}${yLabel(pad, H, fmt(lo))}`;
  return chartFrame(dayFrame(data, size, lineSummary(data, unit)), `${labels}
    ${linePath(data.map((d, i) => [x(i), y(d.value)]), color)}${dots}`);
}

/** When every owned mini could be Legendary (lib/planning.js), each row with the name of what it counts. */
function legendaryProjection() {
  return legendaryOutlook()
    .map((r) => ({ ...r, label: r.key === 'stars' ? 'Stars' : currencyName(r.key) }));
}
// (an income under 1 a day still gives a date, so it isn't written as 0)
const perDayText = (rate) => (rate > 0 && rate < 1 ? '<1' : fmt(Math.round(rate)));
const whenText = (days) => (days === 0 ? 'done' : days == null ? 'not known yet' : !isFinite(days) ? 'no income yet'
  : days > 3650 ? '10+ years'
  : dayWithYear(Date.now() + days * DAY));

/** Why there is no date: what still needed came in over the last 7 days, said as that row is had. */
function noIncome(slowest, dated) {
  if (!dated) return 'Nothing that is still needed came in over the last 7 days.';
  return slowest.key === 'stars' ? 'No stars were put into minis in the last 7 days.'
    : `No ${esc(slowest.label)} was earned in the last 7 days.`;
}

export function renderProgress() {
  const page = $('#tab-progress');
  if (!page || !state) return;
  const pts = progressPoints();
  const since = pts[0] ? new Date(pts[0].t) : null;
  const enough = enoughHistory(pts);
  const tile = (label, v, sub) => `<div class="stat-card"><div class="stat-label">${esc(label)}</div>
    <div class="stat-value">${v == null ? '-' : esc(v)}</div><div class="small">${esc(sub)}</div></div>`;
  const perDay = (v) => (v == null ? null : `${v >= 0 ? '+' : ''}${fmt(Math.round(v))}`);
  const proj = legendaryProjection();
  const slowest = slowestRow(proj);
  // (which is slowest only means something when some row has a date to compare with)
  const dated = proj.some((r) => r.left > 0 && r.days != null && isFinite(r.days));
  const levelsWeek = rateOf((p) => p.lv);
  const row = (r) => `<tr${dated && r === slowest ? ' class="slowest"' : ''}><td>${esc(r.label)}</td>
    <td class="num">${fmt(Math.round(r.left))}</td><td class="num">${r.rate == null ? '-' : perDayText(r.rate)}</td>
    <td>${enough || r.left === 0 ? esc(whenText(r.days)) : '-'}</td></tr>`;
  const earned = (key, color) => barChart(dailyDeltas((p) => lifetimeOf(p, key)), color, currencyName(key));
  const levels = (state.progress?.days || []).slice(-60).map((d) => ({ day: d.day, value: d.lv }));
  page.innerHTML = `
    <section class="panel progress-head">
      <h2>Progress</h2>
      <span class="muted small">${since
        ? `History since ${esc(dateTime(since))}, from the game's lifetime totals: days without the tracker count too.`
        : 'History starts once the tracker next reads your game.'}
        ${enough ? '' : ' Rates appear after 12 hours, charts after two days.'}</span>
    </section>
    <div class="summary">
      ${tile(`${currencyName('coins')} per day`, perDay(rateOf((p) => lifetimeOf(p, 'coins'))), 'earned, last 7 days')}
      ${tile(`${currencyName('arcEnergy')} per day`, perDay(rateOf((p) => lifetimeOf(p, 'arcEnergy'))), 'earned, last 7 days')}
      ${tile('Stars per day', perDay(rateOf((p) => p.stars)), 'put into minis, last 7 days')}
      ${tile('Levels per week', levelsWeek == null ? null : `+${(levelsWeek * 7).toFixed(1)}`, 'all minis together, last 7 days')}
    </div>
    <section class="panel">
      <h2>All minis Legendary</h2>
      ${slowest ? `<p class="progress-hero">${!enough || slowest.days == null ? '<b>Not enough history yet</b> for a date'
        : isFinite(slowest.days) ? `About <b>${esc(whenText(slowest.days))}</b> at the current pace`
          : `<b>No date yet.</b> ${noIncome(slowest, dated)}`}
        ${dated ? `<span class="muted small">· slowest: ${esc(slowest.label)}</span>` : ''}</p>` : '<p class="progress-hero"><b>Done.</b> '
          + 'Every owned mini is Legendary.</p>'}
      <table class="progress-table"><thead>
        <tr><th>Still needed</th><th class="num">Amount</th><th class="num">Income per day</th><th>Done by</th></tr></thead><tbody>
        ${proj.map(row).join('')}
      </tbody></table>
      <p class="muted small">For owned minis: what reaching Legendary still needs, minus what you have, divided by your income over the
        last 7 days. Cores bought with coins aren't counted.</p>
    </section>
    <div class="progress-charts">
      <section class="panel"><h2>${esc(currencyName('coins'))} earned per day</h2>${earned('coins', 'var(--gold-2)')}</section>
      <section class="panel"><h2>${esc(currencyName('arcEnergy'))} earned per day</h2>${earned('arcEnergy', 'var(--gem-1)')}</section>
      <section class="panel"><h2>Total level, all minis</h2>${lineChart(levels, 'var(--good)', 'levels')}</section>
    </div>`;
}
