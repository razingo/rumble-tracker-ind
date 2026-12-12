// The page's style sheets (web/styles), read as text: what a recolour or a new layer must not have to chase through
// the file, and what Windows' own settings (reduced motion, high contrast, printing) change. A style sheet can't be
// drawn here, so these check the rules that make the page look right, not the look itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (...rel) => readFileSync(path.join(ROOT, ...rel), 'utf8');
const STYLE = read('web', 'styles', 'style.css'), ART = read('web', 'styles', 'art.css');
const BOTH = STYLE + ART;
const count = (text, part) => text.split(part).length - 1;

/** The bodies of every rule or at-rule whose head is exactly `head`, joined; null when there is none. */
function block(text, head) {
  const found = [];
  for (let at = text.indexOf(`${head} {`); at >= 0; at = text.indexOf(`${head} {`, at + 1)) {
    let depth = 0;
    for (let i = at + head.length + 1; i < text.length; i++) {
      if (text[i] === '{') depth++;
      if (text[i] === '}' && --depth === 0) {
        found.push(text.slice(at + head.length + 2, i));
        break;
      }
    }
  }
  return found.length ? found.join('\n') : null;
}

test('the status line turns orange for an error, also in the top bar, where a later rule of the same weight sets its color', () => {
  const bar = ART.indexOf('.topbar .status, .topbar label {');
  const error = ART.indexOf('.topbar .status.error {');
  assert.ok(bar >= 0 && error > bar, 'a rule for an error in the top bar comes after the one that colors the top bar\'s status');
  assert.match(block(ART, '.topbar .status.error'), /color: var\(--warn\)/);
});

test('every layer is named: the top bar is over a slot\'s pop-up, and the side panel over the top bar', () => {
  const layers = Object.fromEntries([...STYLE.matchAll(/--layer-([a-z]+): (\d+);/g)].map((m) => [m[1], Number(m[2])]));
  assert.deepEqual(Object.keys(layers), ['panel', 'menu', 'picker', 'bar', 'drawer']);
  const order = Object.values(layers);
  assert.deepEqual(order, [...order].sort((a, b) => a - b), 'lowest first');
  // (a bare number is only for stacking inside one thing: a card's picture over its fill)
  const bare = [...BOTH.matchAll(/z-index:\s*(-?\d+)/g)].map((m) => Number(m[1]));
  assert.ok(bare.every((n) => n >= -1 && n <= 4), `bare z-index numbers stay small: ${bare}`);
  assert.match(block(STYLE, '.topbar'), /z-index: var\(--layer-bar\)/);
  assert.match(block(STYLE, '.drawer'), /z-index: var\(--layer-drawer\)/);
  assert.match(STYLE, /\.army-slot:has\(\.talent-popup\) \{ z-index: var\(--layer-panel\); \}/);
});

test('Boost teal is one color with one name, and the other colors the sheets copy by hand come from their tokens', () => {
  assert.equal(count(BOTH.toLowerCase(), '#3fd0c0'), 1, 'written once, as --boost');
  assert.match(STYLE, /--boost: #3fd0c0;/);
  assert.equal(count(BOTH, 'rgb(63 208 192'), 0, 'its glow is the token too');
  for (const n of [0, 1, 2, 3, 4]) {
    const hex = new RegExp(`--rarity-${n}: (#[0-9a-f]{6});`).exec(STYLE);
    assert.equal(count(BOTH.toLowerCase(), hex[1]), 1, `rarity ${n} is written once`);
  }
  // (the tints of the warning orange and the success green, which --warn and --good give)
  assert.equal(count(BOTH, 'rgb(255 154 98'), 0);
  assert.equal(count(BOTH, 'rgb(111 220 140'), 0);
});

test('no rule lists the same selector twice, and a rule for two parents is written once', () => {
  const lists = [...BOTH.matchAll(/(?:^|\})\s*([^{}@/][^{}]*)\{/g)].map((m) => m[1].trim());
  const repeated = lists.filter((l) => {
    const parts = l.split(',').map((p) => p.trim().replace(/\s+/g, ' '));
    return new Set(parts).size < parts.length;
  });
  assert.deepEqual(repeated, []);
  assert.equal(count(STYLE, '.cal-months .month-start, .cal-days .month-start'), 0);
  assert.match(STYLE, /\n\.month-start \{ box-shadow/);
});

test('a chart\'s labels are one size on each chart, at least 12', () => {
  const sizes = [...STYLE.matchAll(/(\.[\w .-]*\.tick) \{[^}]*?font-size: (\d+)px/g)].map((m) => [m[1], Number(m[2])]);
  assert.deepEqual(sizes.map(([name]) => name), ['.chart .tick', '.progress-charts .chart .tick']);
  for (const [, px] of sizes) assert.ok(px >= 12);
  // (the Progress charts' own size is the one their layout leaves room for)
  assert.equal(sizes[1][1], Number(/const FONT = (\d+);/.exec(read('web', 'scripts', 'progress.js'))[1]));
});

test('with reduced motion on, cards do not lift and buttons do not shift on a press', () => {
  const calm = block(STYLE + ART, '@media (prefers-reduced-motion: reduce)');
  assert.ok(calm, 'a rule for it');
  assert.match(calm, /\.card:hover[^{]*\.card\.leader:focus-visible[^{]*\{[^}]*transform: none/);
  assert.match(calm, /\.button:active[^{]*\{[^}]*transform: none/);
});

test('with high contrast on, the bars drawn as backgrounds get a border and a fill the system colors keep', () => {
  const forced = block(STYLE, '@media (forced-colors: active)');
  assert.ok(forced, 'a rule for it');
  assert.match(forced, /\.bar, \.cal-bar \{[^}]*border: 1px solid CanvasText/);
  assert.match(forced, /\.bar span \{[^}]*forced-color-adjust: none[^}]*background: Highlight/);
});

test('a printed page is black on white without the tabs and menus', () => {
  const print = block(STYLE, '@media print');
  assert.ok(print, 'a rule for it');
  assert.match(print, /\.topbar[^{]*\{[^}]*display: none/);
  assert.match(print, /background: #fff !important/);
  assert.match(print, /color: #000 !important/);
});

test('the panel\'s close button and a tag\'s remove button are about 28 px wide and tall, and answer the pointer', () => {
  const close = block(STYLE, '.close');
  assert.ok(/width: (\d+)px; height: (\d+)px/.test(close) && Number(RegExp.$1) >= 28 && Number(RegExp.$2) >= 28);
  assert.match(STYLE, /\.close:hover \{[^}]*background: var\(--hover-tint\)/);
  const remove = block(STYLE, '.tag-chip button');
  assert.match(remove, /min-width: 28px; min-height: 28px/);
  assert.match(STYLE, /\.tag-chip button:hover \{[^}]*background: var\(--hover-tint\)/);
});

test('what has a tip for the keyboard shows it while it has the focus, also where the thing clips its contents', () => {
  const tip = block(STYLE, '[data-tip]:focus-visible::before');
  assert.match(tip, /content: attr\(data-tip\)/);
  assert.match(STYLE, /\.cal-bar:focus-visible, \.flag\.boost:focus-visible \{ overflow: visible; \}/);
  assert.match(STYLE, /\.flag\.boost:focus-visible::after \{ display: none; \}/);
});

test('the key art is on a layer of its own that stays in place, not a background that repaints at every scroll step', () => {
  assert.doesNotMatch(block(ART, 'body') ?? '', /\bfixed\b/, 'no fixed background attachment on the body');
  const layer = block(ART, 'body::before');
  assert.ok(layer, 'the art is drawn by a rule of its own');
  assert.match(layer, /position: fixed/);
  assert.match(layer, /\/static\/ui\/keyart\.webp/);
  assert.match(layer, /pointer-events: none/);
  assert.match(block(STYLE, '@media print'), /body::before[^{]*\{[^}]*display: none|body::before[^{]*display: none/);
});

test('cards off the screen are not painted, and one that is keeps its frame, which is drawn outside its box', () => {
  const card = block(STYLE, '.grid > .card');
  assert.ok(card, 'a rule for the Collection\'s cards');
  assert.match(card, /content-visibility: auto/);
  assert.match(card, /contain-intrinsic-size: auto \d+px auto \d+px/, 'a size to stand in for a card that is not drawn');
  // (paint containment clips to the padding box: the frame and the fill reach 26 px beyond it)
  assert.match(card, /overflow-clip-margin: (2[6-9]|[3-9]\d)px/);
});

test('a card has one shadow filter, not two layers of it', () => {
  const filter = /filter: ([^;]*);/.exec(block(ART, '.card'))[1];
  assert.equal(count(filter, 'drop-shadow('), 1, filter);
});

test('the frames and the fill mask a card is drawn with are asked for as the page loads', () => {
  const html = read('web', 'index.html');
  const used = new Set([...ART.matchAll(/\/static\/ui\/(frame-[a-z]+\.webp|fill-mask\.png)/g)].map((m) => m[1]));
  assert.ok(used.size >= 8, 'seven frames and the mask');
  for (const file of used) {
    assert.match(html, new RegExp(`<link rel="preload" as="image" href="/static/ui/${file.replace('.', '\\.')}">`), file);
  }
});
