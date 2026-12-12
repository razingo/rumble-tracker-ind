// The words the player reads: one name for the tracker's folder, and no advice the exe's player can't follow.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { testContext } from './helpers.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** The files under `dir` (relative to the root) with one of `extensions`, in every folder below it. */
function filesUnder(dir, extensions) {
  const found = [];
  for (const e of readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) found.push(...filesUnder(rel, extensions));
    else if (extensions.some((x) => e.name.endsWith(x))) found.push(rel);
  }
  return found;
}

/** A file's text without its comments (// and block comments in code, # and <# #> in PowerShell). */
function withoutComments(text, powershell) {
  const lines = (whole, trailing) => (script) => script.split('\n').filter((l) => !whole.test(l))
    .map((l) => l.replace(trailing, '')).join('\n');
  if (powershell) return lines(/^\s*#/, /\s#\s.*$/)(text.replace(/<#[\s\S]*?#>/g, ''));
  return lines(/^\s*\/\//, /\s\/\/\s.*$/)(text.replace(/\/\*[\s\S]*?\*\//g, ''));
}

// Everything that has words for the player: the page, the tracker's server, the window, tray icon and pop-ups, the
// launcher and the game data builder's messages.
const SOURCES = [...filesUnder('web/scripts', ['.js']), 'web/index.html', ...filesUnder('server', ['.mjs']),
  ...filesUnder('desktop', ['.ps1', '.cjs']).filter((f) => !f.includes('webview2/')), 'tools/gamedata/build.mjs'];

test('the check sees the words and not the comments', () => {
  assert.equal(withoutComments("// the data folder\nconst x = 'the data folder';\n/* build it */", false).trim(),
    "const x = 'the data folder';");
  const script = "# the data folder\n$x = 'the data folder' # build it";
  assert.equal(withoutComments(script, true).trim(), "$x = 'the data folder'");
});

test('the player is never told to "build it", and the tracker\'s folder is never called "the data folder"', () => {
  const found = [];
  for (const file of SOURCES) {
    const ps = file.endsWith('.ps1');
    const text = withoutComments(readFileSync(path.join(ROOT, file), 'utf8'), ps);
    text.split('\n').forEach((line, i) => {
      if (/build it|data folder/.test(line)) found.push(`${file}: ${line.trim().slice(0, 100)}`);
    });
  }
  assert.deepEqual(found, []);
});

test('a damaged file says where its copy went and how to get the data back from the Backup menu', async (t) => {
  const { ctx, dir, cleanup } = await testContext();
  t.after(cleanup);
  const file = path.join(dir, 'armies.json');
  await writeFile(file, '{ this is not json');
  await ctx.readUserJson(file, {});
  const told = ctx.errorLog.list().filter((e) => e.source === 'data file').map((e) => e.message);
  assert.equal(told.length, 1);
  assert.match(told[0],
    /^armies\.json was damaged and could not be read\. It was moved to armies\.json\.corrupt-[\w.-]+ in the tracker's folder\. /);
  assert.match(told[0], /The tracker started without it\. To get your data back, open Backup, then Restore an automatic backup\.$/);
});

test('the pop-up about WebView2 says what WebView2 is, and its button says it closes the tracker', () => {
  const popup = withoutComments(readFileSync(path.join(ROOT, 'desktop', 'window.ps1'), 'utf8'), true);
  assert.match(popup, /WebView2 is the free Microsoft part of Windows that shows a web page inside a program window\./);
  assert.match(popup, /\$ok = & \$button 'Close the tracker' 'gold-2' 'on-gold' 'gold-3'/);
  assert.doesNotMatch(popup, /& \$button 'OK'/);
});

test('"isn\'t in the tracker\'s game data yet" is written once, and every place that says it takes it from there', () => {
  const found = [];
  for (const file of SOURCES) {
    const text = withoutComments(readFileSync(path.join(ROOT, file), 'utf8'), false);
    if (/tracker(\\'|'|&#39;)s game data yet/.test(text) && !file.endsWith('lib/format.js')) found.push(file);
  }
  assert.deepEqual(found, []);
});

test('every close button and tag remove button has a tip, and the one close glyph', () => {
  const found = [];
  for (const file of SOURCES.filter((f) => f.startsWith('web/'))) {
    const text = readFileSync(path.join(ROOT, file), 'utf8');
    for (const m of text.matchAll(/<button[^>]*>/g)) {
      const tag = m[0];
      if (/aria-label="(Close|Remove tag[^"]*)"/.test(tag) && !/title="/.test(tag)) found.push(`${file}: no tip: ${tag.slice(0, 60)}`);
    }
    for (const m of text.matchAll(/(aria-label="(?:Close|Remove tag[^"]*)"[^>]*>)([^<]*)</g)) {
      if (m[2] !== '✕' && !m[2].includes('${CLOSE_GLYPH}')) found.push(`${file}: glyph ${m[2]}`);
    }
  }
  assert.deepEqual(found, []);
});

test('an empty list says what is missing and what makes it appear: the old one-line phrasings are gone', () => {
  const old = ['Nothing logged yet', 'The tracker logs each new grid it sees', 'No events running.</p>',
    'Nothing scheduled in the next 60 days',
    'No events in the game files for these days', 'Nothing sent yet', 'Nothing matches', 'No minis match these filters.</p>',
    'No armies match the search or tags.</div>', "No owned minis match the filters.'"];
  const found = [];
  for (const file of SOURCES.filter((f) => f.startsWith('web/'))) {
    const text = readFileSync(path.join(ROOT, file), 'utf8');
    for (const phrase of old) if (text.includes(phrase)) found.push(`${file}: ${phrase}`);
  }
  assert.deepEqual(found, []);
});
