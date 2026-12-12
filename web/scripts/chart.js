// The parts the Progress and PvP charts share. A chart is W wide; its plot is H high above the baseline, starting `pad`
// from the left, where the y labels go.
import { esc, dayOnly } from './lib/format.js';

/**
 * The SVG with the baseline and the first and last date under it (`from` and `to`, times, written as every chart
 * writes them: "Nov 19"); `body` is drawn in between. The base line is at `base`, the bottom unless a chart has losses.
 */
export const chartFrame = ({ W, H, pad, label, from, to, cls = 'chart', base = H }, body) => `<svg class="${cls}"
    viewBox="0 0 ${W} ${H + 18}" role="img" aria-label="${esc(label)}">
    <line x1="${pad}" y1="${base}" x2="${W}" y2="${base}" class="axis"/>
    ${body}
    <text x="${pad}" y="${H + 14}" class="tick">${esc(dayOnly(from))}</text>
    <text x="${W}" y="${H + 14}" class="tick" text-anchor="end">${esc(dayOnly(to))}</text>
  </svg>`;

/** A y label, right-aligned against the plot. */
export const yLabel = (pad, y, text) => `<text x="${pad - 6}" y="${y}" class="tick" text-anchor="end"
  dominant-baseline="middle">${esc(text)}</text>`;

/** A line through [x, y] points. */
export const linePath = (points, color) => `<path d="${points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`)
  .join(' ')}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round"/>`;

/** Maps a time between t0 and t1 to x. */
export const timeScale = ({ W, pad }, t0, t1) => (t) => pad + ((t - t0) / Math.max(1, t1 - t0)) * (W - pad - 8);

/**
 * The room a chart leaves on the left for its y labels: the widest of `labels` at `fontPx` (a character is up to 0.6 of
 * the font size wide), plus the gap to the plot.
 */
export const padFor = (labels, fontPx) => Math.ceil(Math.max(2, ...labels.map((l) => String(l).length)) * fontPx * 0.6) + 8;

/**
 * Which of the y labels [{ value, y }] to print: they are looked at in the order given (the most wanted first), and one
 * that would print within `gap` of one already kept is dropped. The rest come back from the top down.
 */
export function labelRows(rows, gap) {
  const kept = [];
  for (const r of rows) if (kept.every((k) => Math.abs(k.y - r.y) >= gap)) kept.push(r);
  return kept.sort((a, b) => a.y - b.y);
}

/**
 * The y axis of a chart over values from `lo` to `hi`, H high: the range is at least `minRange` with a tenth of room
 * either side, y(v) is where a value sits, and `labels` are the top, bottom and middle ones, each at exactly y(value).
 */
export function rangeAxis({ lo, hi, H, minRange = 1, gap }) {
  const range = Math.max(minRange, hi - lo);
  const mid = (hi + lo) / 2;
  const base = mid - range * 0.6, top = mid + range * 0.6;
  const y = (v) => 8 + (1 - (v - base) / (top - base)) * (H - 16);
  const labels = labelRows([hi, lo, Math.round(mid)].map((value) => ({ value, y: y(value) })), gap);
  return { y, base, top, labels };
}

/** The top of a bar chart's plot: room above the tallest bar for its label. */
const BAR_TOP = 24;

/**
 * Where a bar chart's bars go: `data` is [{ value, gap? }], W wide and H high with `pad` for the labels. Days not
 * tracked have no bar (null), a day of nothing has one of no height, and a day of loss hangs below the base line
 * (`zeroY`), which is the bottom unless there is a loss. `ticks` are the labels: the top, the bottom, the base line
 * and the middle.
 */
export function barLayout(data, { W, H, pad, gap = 16 }) {
  const values = data.filter((d) => !d.gap).map((d) => d.value);
  const max = Math.max(0, ...values), min = Math.min(0, ...values);
  const span = Math.max(1, max - min), plot = H - BAR_TOP;
  const zeroY = H - ((0 - min) / span) * plot;
  const step = (W - pad) / data.length;
  const bars = data.map((d, i) => {
    if (d.gap) return null;
    const h = (Math.abs(d.value) / span) * plot;
    const loss = d.value < 0;
    return { x: pad + i * step, w: Math.max(4, step - 3), y: loss ? zeroY : zeroY - h, h, loss };
  });
  const yOf = (v) => zeroY - (v / span) * plot;
  const ticks = labelRows([max, min, 0, (max + min) / 2].map((v) => Math.round(v)).map((value) => ({ value, y: yOf(value) })), gap);
  return { step, zeroY, bars, ticks };
}

/**
 * Where a line chart's points go: `points` is [{ t, value }] in time order; they are spread by their time, so days
 * the tracker did not see stay a gap. A line that did not change runs across the middle. `ticks` are the labels.
 */
export function lineLayout(points, { W, H, pad, gap = 16 }) {
  const vals = points.map((p) => p.value);
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const x = timeScale({ W, pad }, points[0].t, points.at(-1).t);
  const flat = hi === lo;
  const y = (v) => (flat ? H / 2 : 8 + (1 - (v - lo) / (hi - lo)) * (H - 16));
  const ticks = labelRows([hi, lo, Math.round((hi + lo) / 2)].map((value) => ({ value, y: y(value) })), gap);
  return { points: points.map((p) => ({ ...p, x: x(p.t), y: y(p.value) })), ticks };
}

// (where a square of half-width r around c begins, to a hundredth)
const side = (c, r) => Number((c - r).toFixed(2));

/**
 * A dot on a chart with a tip. Under it is a wider, invisible circle, so the tip can be had without hitting the dot
 * itself. A `fill` gives a plain dot of that colour, otherwise `cls` styles it; `square` draws a square.
 */
export const chartDot = ({ cx, cy, r, cls = '', fill = '', square = false, title }) => {
  const dot = fill ? `fill="${fill}" stroke="var(--panel)" stroke-width="2"` : `class="${cls}"`;
  // (a square for the other kind of dot, as a loss: its shape says it, not only its color)
  const shape = square ? `<rect x="${side(cx, r)}" y="${side(cy, r)}" width="${2 * r}" height="${2 * r}" rx="1" ${dot}
    pointer-events="none"/>`
    : `<circle cx="${cx}" cy="${cy}" r="${r}" ${dot} pointer-events="none"/>`;
  return `<g class="chart-dot"><circle cx="${cx}" cy="${cy}" r="12" fill="transparent"><title>${esc(title)}</title></circle>${shape}</g>`;
};
