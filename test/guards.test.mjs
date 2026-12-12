// Lists that are written in two places, where one part can't load the other, held together; and the one table
// of the player's files that the launcher and the server both read.
import { test } from 'node:test';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { DAMAGE_TYPES } from '../tools/gamedata/transforms.mjs';
import { DAMAGE_TAGS } from '../web/scripts/lib/army-slots.js';
import { BACKUP_LABELS } from '../server/userdata.mjs';
import playerFiles from '../desktop/launcher/player-files.cjs';
import { liveState } from '../server/state.mjs';
import { DEFAULT_PORT, REPO } from '../web/scripts/lib/constants.js';
import { fakePage } from './helpers.mjs';

// (every file is looked for from this file's place, so the tests run from any folder)
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const own = (...rel) => path.join(ROOT, ...rel);
const envSwitches = createRequire(import.meta.url)('../desktop/launcher/env.cjs');

test('every damage type the game-data builder writes is one the page turns into a slot type', () => {
  const written = [...new Set(Object.values(DAMAGE_TYPES))].sort();
  assert.deepEqual(written, Object.keys(DAMAGE_TAGS).sort());
});

test('the table of the player\'s files: each once, each named for a restore, the noted ones the change log\'s', () => {
  const rows = playerFiles.FILES;
  for (const field of ['prop', 'file']) assert.equal(new Set(rows.map((f) => f[field])).size, rows.length, field);
  const keys = rows.map((f) => f.key).filter(Boolean);
  assert.equal(new Set(keys).size, keys.length);
  for (const f of rows) assert.ok(typeof f.label === 'string' && f.label.trim() && f.file.endsWith('.json'), f.prop);
  assert.deepEqual(Object.keys(BACKUP_LABELS), keys);
});

test('the page takes over every field of the state that changes without a new revision', async () => {
  await fakePage();
  const { LIVE_FIELDS } = await import('../web/scripts/data.js');
  const ctx = { scan: {}, errorLog: { list: () => [] }, game: { running: () => null }, appUpdate: { view: () => null },
    standalone: false };
  assert.deepEqual([...LIVE_FIELDS].sort(), Object.keys(liveState(ctx)).sort());
});

/** The fields (input, select, textarea) of `text` that have no name: `file` is only what each is told with. */
function unnamedFields(file, text) {
  const unnamed = [];
  for (const m of text.matchAll(/<(input|select|textarea)\b/g)) {
    const tag = text.slice(m.index, text.indexOf('>', m.index) + 1);
    // (hidden by its type, or by the hidden attribute: not a class or a word in a value that says "hidden")
    if (/\btype="hidden"/.test(tag) || /\shidden(\s|\/|>)/.test(tag.replace(/"[^"]*"/g, '""'))) continue;
    // (inside a label: the last label opened before it is not yet closed, however long the label's text is)
    const before = text.slice(0, m.index);
    const inLabel = before.lastIndexOf('<label') > before.lastIndexOf('</label>');
    const id = /id="([^"]+)"/.exec(tag)?.[1];
    const labelled = id && text.includes(`for="${id}"`);
    // (a field built by army.js's helpers gets its name with the attributes it is given there; a talent's box sits
    // in a label made on the next lines)
    const given = /\$\{attributes\(/.test(tag) || tag.includes('data-drawer-talent');
    if (!/aria-label(ledby)?=/.test(tag) && !inLabel && !labelled && !given) {
      const line = before.split('\n').length;
      unnamed.push(`${file}:${line} ${tag.replace(/\s+/g, ' ').slice(0, 90)}`);
    }
  }
  return unnamed;
}

test('the check for a field without a name can fail: it sees what a label and a hidden type do and do not cover', () => {
  assert.equal(unnamedFields('t', '<input type="text">').length, 1);
  assert.equal(unnamedFields('t', '<input type="hidden">').length, 0, 'a hidden type has no name to give');
  assert.equal(unnamedFields('t', '<input type="file" id="f" hidden>').length, 0, 'nor has a field with the hidden attribute');
  assert.equal(unnamedFields('t', '<input class="hidden" id="x">').length, 1, 'a class that says hidden is not a hidden type');
  assert.equal(unnamedFields('t', '<label>Name <input></label>').length, 0);
  assert.equal(unnamedFields('t', `<label>Name${' x'.repeat(400)}<input></label>`).length, 0, 'a long label is a label');
  assert.equal(unnamedFields('t', '<label>Name</label><input>').length, 1, 'a closed label is no label for it');
  assert.equal(unnamedFields('t', '<label for="a">A</label><input id="a">').length, 0);
});

test('every field on the page has a name a screen reader and a tooltip can use', () => {
  const scripts = ['web/scripts', 'web/scripts/lib'].flatMap((dir) => readdirSync(own(dir)).filter((f) => f.endsWith('.js'))
    .map((f) => `${dir}/${f}`));
  const unnamed = ['web/index.html', ...scripts].flatMap((file) => unnamedFields(file, readFileSync(own(file), 'utf8')));
  assert.deepEqual(unnamed, []);
});

/** The repository's own files: git's list (with files not yet added), else a walk of the folder. */
function ownFiles(root) {
  try {
    const out = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { cwd: root, encoding: 'utf8' });
    // (a file that is removed but not yet committed is still in git's list)
    return out.split('\0').filter((f) => f && existsSync(path.join(root, f)));
  } catch {
    const skip = new Set(['node_modules', '.git', 'dist', 'screenshots', 'package-lock.json']);
    const all = [];
    const walk = (dir) => {
      for (const e of readdirSync(path.join(root, dir), { withFileTypes: true })) {
        if (skip.has(e.name)) continue;
        const rel = dir ? `${dir}/${e.name}` : e.name;
        if (e.isDirectory()) walk(rel); else all.push(rel);
      }
    };
    walk('');
    return all;
  }
}

test('no long dash is written in the code, the docs or the words the page says', () => {
  const root = ROOT;
  const found = ownFiles(root).filter((f) => !/(^|\/)package-lock\.json$|^screenshots\//.test(f)
    && /\.(mjs|cjs|js|css|html|md|json|ps1|yml)$/.test(f) && /[\u2013\u2014]/.test(readFileSync(path.join(root, f), 'utf8')));
  assert.deepEqual(found, []);
});

/** The tabs among `tabs` that the text of the tab file `text` imports. */
const importedTabs = (text, tabs) => tabs.filter((other) => new RegExp(String.raw`from '\./${other}\.js'`).test(text));

test('the check for a tab importing another can fail: it sees an import of a tab and nothing else', () => {
  const tabs = ['army', 'grid'];
  assert.deepEqual(importedTabs("import { x } from './grid.js'; import { y } from './core.js';", tabs), ['grid']);
  assert.deepEqual(importedTabs("import { y } from './army-parts.js'; // ./grid.js", tabs), []);
});

test('no tab of the page imports another tab: what they share is in a module of its own', () => {
  const tabs = ['collection', 'army', 'armory', 'grid', 'calendar', 'pvp', 'progress'];
  const found = [];
  for (const tab of tabs) {
    const text = readFileSync(own('web/scripts', `${tab}.js`), 'utf8');
    for (const other of importedTabs(text, tabs.filter((t) => t !== tab))) found.push(`${tab} imports ${other}`);
  }
  assert.deepEqual(found, []);
});


test('the launcher\'s first port is the page\'s default, and the switches for tests and source runs are not passed on', async () => {
  const { portsFrom } = (await import('node:module')).createRequire(import.meta.url)('../desktop/launcher/ports.cjs');
  assert.equal(portsFrom({})[0], DEFAULT_PORT);
  // the launcher's clean-up, run as the launcher runs it: every switch is gone, and what is not a switch stays
  const env = Object.fromEntries(envSwitches.TEST_SWITCHES.map((name) => [name, '1']));
  Object.assign(env, { RUMBLE_PORT: '9000', PATH: 'x' });
  assert.deepEqual(envSwitches.clearTestSwitches(env), { RUMBLE_PORT: '9000', PATH: 'x' });
  const launcher = readFileSync(own('desktop/launcher.cjs'), 'utf8');
  assert.match(launcher, /^clearTestSwitches\(process\.env\);$/m, 'the launcher runs it on its own environment');
});

test('every variable the server reads that only tests and source runs set is one the launcher removes', () => {
  const read = new Set();
  for (const file of readdirSync(own('server'), { recursive: true }).filter((f) => f.endsWith('.mjs'))) {
    for (const m of readFileSync(own('server', file), 'utf8').matchAll(/\benv\.((?:RT|RUMBLE)_[A-Z_]+)/g)) read.add(m[1]);
  }
  // (the port is the player's to set, and the test build's stand-ins are read only by a build made to be tested)
  const allowed = new Set(['RUMBLE_PORT', 'RUMBLE_TEST_GITHUB', 'RUMBLE_TEST_KEY']);
  const missing = [...read].filter((name) => !allowed.has(name) && !envSwitches.TEST_SWITCHES.includes(name));
  assert.deepEqual(missing, []);
  assert.ok(read.has('RT_NO_SYSTEM'), 'the search finds the switches');
});

test('the launcher knows its own tracker by the repository the page names, and the link type\'s text is read only for a tab', () => {
  const launcher = readFileSync(new URL('../desktop/launcher.cjs', import.meta.url), 'utf8');
  assert.ok(launcher.includes(`OWN_REPO = '${REPO}'`), 'the repository in launcher.cjs is REPO of web/scripts/lib/constants.js');
  const integration = readFileSync(new URL('../desktop/integration.ps1', import.meta.url), 'utf8');
  assert.match(integration, /'" "%1"'/, 'the link\'s text is the exe\'s one argument, in quotes');
  assert.match(launcher, /const LINK_TAB = integration\.tabOfLink\(LINK\)/, 'and only a tab out of the whitelist is taken from it');
  assert.match(launcher, /const ARGV = LINK \? \[\] : /, 'no flag can come in with it');
  assert.doesNotMatch(launcher, /process\.argv\.slice\(2\)\.find/, 'every flag is looked for in ARGV');
});
