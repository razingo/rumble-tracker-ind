// The tracker's look (desktop/look.cjs) is written in one place: the page's style sheets, the pages shown while the
// game data is read, and the two PowerShell programs take their colors from it, and type none of their own that the
// look has.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import look from '../desktop/look.cjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (...rel) => readFileSync(path.join(ROOT, ...rel), 'utf8');
const SHEETS = ['style.css', 'art.css'].map((name) => read('web', 'styles', name));
// every way a color is typed: #rgb and #rrggbb, 0xrrggbb, rgb(...) and .NET's FromArgb with its numbers
const TYPED_COLOR = /#[0-9a-f]{3}(?:[0-9a-f]{3})?\b|\b0x[0-9a-f]{6}\b|\brgba?\(|FromArgb\(\s*\d+\s*,\s*\d+\s*,\s*\d/i;

test('the look names its colors as the page writes them, and its sizes in the page\'s pixels', () => {
  assert.ok(Object.keys(look.COLORS).length >= 20);
  for (const [name, value] of Object.entries(look.COLORS)) {
    assert.match(name, /^[a-z][a-z0-9-]*$/, name);
    assert.match(value, /^#[0-9a-f]{6}$/, `${name}: ${value}`);
  }
  for (const font of Object.values(look.FONTS)) {
    assert.ok(font.stack.startsWith(`"${font.family}", `), 'the font first, then what it falls back to');
    assert.ok(readdirSync(path.join(ROOT, 'desktop')).includes(font.file), `${font.file} is with the launcher's files`);
  }
  assert.deepEqual(Object.keys(look.SIZES), ['text', 'small', 'title', 'button']);
});

test('the page\'s style sheet has every color, font and size under its name', () => {
  const css = look.lookCss();
  assert.match(css, /^\/\*[^\n]*\*\/\n:root \{\n(  --[a-z0-9-]+: [^;\n]+;\n)+\}\n$/);
  const names = new Map([...css.matchAll(/ {2}--([a-z0-9-]+): ([^;\n]+);/g)].map((m) => [m[1], m[2]]));
  for (const [name, value] of Object.entries(look.COLORS)) assert.equal(names.get(name), value);
  assert.equal(names.get('display'), look.FONTS.display.stack);
  assert.equal(names.get('text'), look.FONTS.text.stack);
  assert.equal(names.get('size-text'), '14px');
  assert.equal(names.size, Object.keys(look.COLORS).length + 2 + 4, 'and nothing twice');
});

test('a script is handed the colors by name and the sizes in points', () => {
  const given = JSON.parse(look.lookForScripts());
  assert.deepEqual(given.colors, look.COLORS);
  assert.deepEqual(given.points, { text: 10.5, small: 9, title: 13.5, button: 11.25 });
  assert.ok(look.lookForScripts().length < 2000, 'short enough for the environment of a program');
});

test('the page\'s own style sheets name nothing the look has, and type none of its colors', () => {
  const lookNames = [...look.lookCss().matchAll(/ {2}--([a-z0-9-]+):/g)].map((m) => m[1]);
  for (const sheet of SHEETS) {
    const defined = [...sheet.matchAll(/(?:^|[;{\s])--([a-z0-9-]+)\s*:/g)].map((m) => m[1]);
    assert.deepEqual(defined.filter((name) => lookNames.includes(name)), [], 'named in the look only');
    const typed = Object.entries(look.COLORS).filter(([, value]) => sheet.toLowerCase().includes(value)).map(([name]) => name);
    assert.deepEqual(typed, [], 'a color of the look is used by its name');
  }
  assert.match(read('web', 'index.html'), /href="\/styles\/look\.css">\s*<link rel="stylesheet" href="\/styles\/style\.css">/,
    'the page loads the look before its own style sheet');
});

test('every name the page and the waiting pages use is one the look or a style sheet gives', () => {
  const given = new Set([...(look.lookCss() + SHEETS.join('')).matchAll(/--([a-z0-9-]+)\s*:/g)].map((m) => m[1]));
  const scripts = readdirSync(path.join(ROOT, 'web', 'scripts')).filter((name) => name.endsWith('.js'))
    .map((name) => read('web', 'scripts', name));
  // (a name put together in a script, as --family-${...}, ends at its dash, and one a script sets on an element is
  // given)
  for (const text of scripts) for (const m of text.matchAll(/--([a-z0-9-]+):/g)) given.add(m[1]);
  const used = new Set();
  for (const text of [...SHEETS, ...scripts, read('server', 'gamedata.mjs'), read('web', 'index.html')]) {
    for (const m of text.matchAll(/var\(--([a-z0-9-]+)(?!\$)[,)]/g)) used.add(m[1]);
  }
  assert.ok(used.has('panel') && used.has('gold-1') && used.size > 30, 'found the names in use');
  assert.deepEqual([...used].filter((name) => !given.has(name)), []);
});

test('no color is typed into the pop-ups, the window program or the pages shown while the game data is read', () => {
  for (const file of [['desktop', 'popup.ps1'], ['desktop', 'window.ps1'], ['server', 'gamedata.mjs']]) {
    const typed = read(...file).split(/\r?\n/).map((line, i) => [i + 1, line])
      // (shade laid over a color, as a shadow or a veil, is no color of the look)
      .filter(([, line]) => TYPED_COLOR.test(line.replace(/rgb\((?:0 0 0|255 \d+ \d+) \/ \d+%\)/g, '').replace(/&#\w+;/g, '')));
    assert.deepEqual(typed, [], file.join('/'));
  }
  for (const script of ['popup.ps1', 'window.ps1']) {
    assert.match(read('desktop', script), /if \(-not \$env:RT_LOOK\) \{ throw /, `${script} shows nothing without the look`);
  }
});
