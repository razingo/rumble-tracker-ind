// The numbers the docs state, held equal to the code: each is written in one place and this file checks it against the
// constant the code uses, so a doc cannot drift from the code unseen.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { LIMITS } from '../web/scripts/lib/limits.js';
import { RULE_LIMITS, HISTORY_LIMITS, isSlug } from '../server/rules.mjs';
import { KEEP_DAYS, BEFORE_DATA_KEEP_DAYS } from '../server/backup.mjs';
import { NOTIFY_TYPES, GRACE, WARN_HOURS } from '../server/notifications/notify.mjs';
import { HELD_MAX } from '../server/notifications/runner.mjs';
import { DEFAULT_PORT, HOUR } from '../web/scripts/lib/constants.js';
import { TIMELINE_DAYS } from '../web/scripts/lib/calendar.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');
const README = read('README.md'), GUIDE = read('docs', 'INSTRUCTIONS.md'), HOW = read('docs', 'HOW-IT-WORKS.md');
const FORMAT = read('docs', 'DATA-FORMAT.md'), SELF = read('SELF-BUILD.md');
const require = createRequire(import.meta.url);

test('the limits table of DATA-FORMAT.md is the code\'s: each limit in the table, and each limit of the code in it', () => {
  const sets = { LIMITS, RULE_LIMITS, HISTORY_LIMITS };
  const rows = [...FORMAT.matchAll(/^\| .+ \| (\d+)[^|]* \| `(\w+)\.(\w+)` \|$/gm)].map((m) => ({ n: Number(m[1]), set: m[2], key: m[3] }));
  assert.ok(rows.length >= 15, 'the table is there');
  for (const { n, set, key } of rows) assert.equal(sets[set]?.[key], n, `${set}.${key}`);
  const listed = new Set(rows.map((r) => `${r.set}.${r.key}`));
  for (const [name, set] of Object.entries(sets)) {
    for (const key of Object.keys(set)) assert.ok(listed.has(`${name}.${key}`), `${name}.${key} is in the table`);
  }
});

test('the rest of DATA-FORMAT.md: slots up to the limit, a mini\'s key length, and no claim that nothing is dropped', () => {
  assert.ok(!/slot x7|x7\]/.test(FORMAT), 'no claim of seven slots');
  assert.match(FORMAT, new RegExp(`up to ${RULE_LIMITS.maxSlots} of them`));
  assert.ok(isSlug('a'.repeat(60)) && !isSlug('a'.repeat(61)), 'a key is up to 60 characters');
  assert.match(FORMAT, /key is up to 60 characters/);
  assert.ok(!/put right, not\s+dropped/.test(FORMAT), 'bad entries are put right where something can be kept, and left out where not');
  assert.match(FORMAT, /An entry nothing can be kept of is left out/);
});

test('the port range is written once, in the README, as the launcher\'s', () => {
  const { portsFrom } = require('../desktop/launcher/ports.cjs');
  const ports = portsFrom({});
  assert.equal(ports[0], DEFAULT_PORT);
  const first = ports[0], last = ports.at(-1);
  assert.ok(README.includes(`port ${first} (its window opens http://127.0.0.1:${first}), or the next free port up to ${last}`));
  for (const [name, text] of [['README', README], ['guide', GUIDE], ['how it works', HOW], ['self-build', SELF], ['data format', FORMAT]]) {
    const found = [...text.matchAll(/\b87\d\d\b/g)].map((m) => m[0]);
    assert.deepEqual(found, name === 'README' ? [String(ports[0]), String(ports[0]), String(ports.at(-1))] : [], `${name} names a port`);
  }
});

test('the days automatic backups are kept are written once, in How it works, as the code keeps them', () => {
  assert.match(HOW, new RegExp(`only the ${KEEP_DAYS} most recent days are kept`));
  assert.match(HOW, new RegExp(`kept for ${BEFORE_DATA_KEEP_DAYS} days and then deleted`));
  for (const [name, text] of [['README', README], ['guide', GUIDE], ['self-build', SELF], ['data format', FORMAT]]) {
    const lines = text.split('\n').filter((l) => /backup/i.test(l) && /\b\d+ (most recent )?days\b/.test(l));
    assert.deepEqual(lines, [], `${name} states how many days of backups are kept`);
  }
});

test('the guide says which notifications start off, the defaults and limits, the announce cutoff and the held cap', () => {
  const off = NOTIFY_TYPES.filter((t) => !t.on).map((t) => t.label);
  const said = /These start \*\*off\*\*: ([^]*?)\. Tick them/.exec(GUIDE.replace(/\s+/g, ' '))?.[1];
  assert.ok(said, 'the sentence is there');
  const named = [...said.matchAll(/\*([^*]+)\*/g)].map((m) => m[1]).sort();
  assert.deepEqual(named, [...off].sort());
  const event = NOTIFY_TYPES.find((t) => t.id === 'eventEnding').hoursBefore;
  const season = NOTIFY_TYPES.find((t) => t.id === 'pvpSeasonEnd').hoursBefore;
  const flat = GUIDE.replace(/\s+/g, ' ');
  assert.ok(flat.includes(`It starts at ${event} hours for an event and ${season} hours for the PvP season, and can be set from `
    + `${WARN_HOURS.min} to ${WARN_HOURS.max}.`));
  assert.ok(flat.includes(`more than ${GRACE / HOUR} hours ago, while the tracker was not running`));
  assert.ok(flat.includes(`At most ${HELD_MAX} held notifications wait`));
});

test('the Calendar is described as the page shows it: Coming up, Next 60 days, and Shop offers on its own', () => {
  const page = read('web', 'scripts', 'calendar.js');
  const days = Number(/export function eventsNow\([^)]*\{ days = (\d+)/.exec(read('web', 'scripts', 'lib', 'calendar.js'))[1]);
  assert.ok(page.includes(`Next ${days} days`), 'the page says so');
  assert.ok(GUIDE.includes(`*Next ${days} days*`) && GUIDE.includes(`within the next ${days} days`));
  assert.ok(page.includes('<h2>Shop offers</h2>') && page.includes('<h2>Coming up</h2>'));
  assert.match(GUIDE, /\*\*Shop offers\*\*, a section of its own/);
});

test('the timeline\'s days are written once in the docs, in the guide, as the code shows them', () => {
  assert.equal(TIMELINE_DAYS, 35);
  assert.match(GUIDE, new RegExp(`\\*\\*timeline\\*\\* of ${TIMELINE_DAYS} days with today in the middle`));
  for (const [name, text] of [['README', README], ['how it works', HOW], ['self-build', SELF], ['data format', FORMAT]]) {
    assert.deepEqual(text.match(/\b35[- ]days?\b/g), null, `${name} states the timeline's days`);
  }
  assert.deepEqual(read('web', 'scripts', 'calendar.js').match(/\b35\b/g), null, 'the page takes it from the library');
});

test('README, SELF-BUILD and the launcher agree that the exe does not read RUMBLE_GAME_DIR', () => {
  const { TEST_SWITCHES } = require('../desktop/launcher/env.cjs');
  assert.ok(TEST_SWITCHES.includes('RUMBLE_GAME_DIR'), 'the exe clears it');
  assert.match(README, /The exe does not read\s+`RUMBLE_GAME_DIR`/);
  assert.match(SELF, /The exe does not read it/);
  assert.ok(!/set RUMBLE_GAME_DIR[^\n]*before\s+starting the exe/.test(README));
});

test('the folder table of How it works names everything a tracker\'s folder may hold', () => {
  const own = /OWN_FILES = new Set\(\[([^\]]*)\]/.exec(read('desktop', 'launcher', 'folder.cjs'))[1];
  const names = [...own.matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.ok(names.length >= 7);
  for (const name of names) assert.ok(HOW.includes(`\`${name}\``), `${name} is in the table`);
});

test('"Windows blocked it?" is in the README and the guide with the same steps', () => {
  const steps = (text) => /1\. \*\*"Windows protected your PC"[^]*?\*\*Add an exclusion\*\*, then pick the RumbleTracker\.exe file/
    .exec(text)?.[0];
  assert.ok(steps(README), 'the README has the steps');
  assert.equal(steps(GUIDE), steps(README));
  for (const text of [README, GUIDE]) {
    assert.match(text, /Windows blocked it\?/);
    const parts = ['Unblock', 'Protection history', 'allow-list', 'https://www.microsoft.com/en-us/wdsi/filesubmission', 'More info'];
    for (const part of parts) assert.ok(text.includes(part), part);
  }
});
