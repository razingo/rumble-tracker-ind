// The release page's text (tools/release-page.mjs): the bullet for players first, download steps with sizes, a line
// that the player's data stays, a pointer for updating in place, and the release workflow using it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { splitChanges, bulletsOf, releasePage } from '../tools/release-page.mjs';
import { changesOf } from '../tools/release-notes.mjs';
import { MB } from '../web/scripts/lib/constants.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SIZES = { zip: 69 * MB + 123456, exe: 130 * MB - 4000 };
const SUMS = `${'a'.repeat(64)}  RumbleTracker-1.2.0-win-x64.zip\n${'b'.repeat(64)}  RumbleTracker.exe\n`;
const LOG = `# Changelog

## 1.2.0

- **For players:** Armies can be shared as a code, and Settings has the licences.
  Nothing to do to get it.
- Technical: the junction check
  wraps over two lines.
- Another change.

## 1.1.0

- Old, with no bullet for players.
  It wraps.
`;

test('wrapped bullets become one line each, so the release page has no stray line breaks', () => {
  assert.deepEqual(bulletsOf(changesOf(LOG, '1.1.0')), ['- Old, with no bullet for players. It wraps.']);
  assert.deepEqual(bulletsOf(''), []);
});

test('the bullet for players is taken out of the changes and shown first', () => {
  const { players, rest } = splitChanges(changesOf(LOG, '1.2.0'));
  assert.equal(players, 'Armies can be shared as a code, and Settings has the licences. Nothing to do to get it.');
  assert.equal(rest, '- Technical: the junction check wraps over two lines.\n- Another change.');
  assert.equal(splitChanges(changesOf(LOG, '1.1.0')).players, null, 'a section may have none');
});

test('the page starts with the bullet for players, then the download steps with sizes and what stays', () => {
  const page = releasePage({ version: '1.2.0', tag: 'v1.2.0', changes: changesOf(LOG, '1.2.0'), sums: SUMS, sizes: SIZES });
  const at = (text) => page.indexOf(text);
  assert.ok(page.startsWith('## For players\n\nArmies can be shared as a code'));
  assert.ok(at('## For players') < at('## Download') && at('## Download') < at('## All changes') && at('## All changes') < at('SHA-256'));
  assert.match(page, /Download \*\*RumbleTracker-1\.2\.0-win-x64\.zip\*\* \(about 69 MB\)/);
  assert.match(page, /Run \*\*RumbleTracker\.exe\*\* \(about 130 MB\)/);
  assert.match(page, /Your data and settings stay: an update keeps your armies/);
  assert.match(page, /Already have the tracker\? It offers this update itself[^\n]*replaces only the exe/);
  assert.ok(page.includes('[Windows blocked it?](https://github.com/razingo/rumble-tracker-ind/blob/main/README.md#windows-blocked-it)'));
  assert.ok(page.includes(`\`\`\`\n${SUMS.trimEnd()}\n\`\`\``), 'the checksums');
  assert.ok(page.includes('--source-ref refs/tags/v1.2.0'));
  assert.ok(!page.includes('\n  '), 'no wrapped lines');
  assert.ok(!new RegExp(`[${String.fromCharCode(0x2013, 0x2014)}]`).test(page), 'no long dashes');
});

test('a section with no bullet for players is shown under What\'s new, after the download steps', () => {
  const page = releasePage({ version: '1.1.0', tag: 'v1.1.0', changes: changesOf(LOG, '1.1.0'), sums: SUMS, sizes: SIZES });
  assert.ok(!page.includes('## For players'));
  assert.ok(page.indexOf('## Download') < page.indexOf("## What's new"));
  assert.ok(page.includes('- Old, with no bullet for players. It wraps.'));
  // and a version with no section at all still gets its download steps
  assert.match(releasePage({ version: '1.3.0', tag: 'v1.3.0', changes: '', sums: SUMS, sizes: SIZES }), /## Download/);
});

test('the release workflow builds the page in the build job and the release job uses it', () => {
  const workflow = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'release.yml'), 'utf8');
  const build = workflow.indexOf('npm run build-release');
  assert.ok(workflow.indexOf('node tools/release-page.mjs') > build, 'after the build, which makes the files it reads');
  assert.ok(workflow.indexOf('node tools/release-page.mjs') < workflow.indexOf('upload-artifact'));
  assert.match(workflow, /--notes-file dist\/RELEASE-PAGE\.md/);
  assert.match(workflow, /dist\/release\/RELEASE-PAGE\.md\n/);
});

test('the real changelog\'s latest section makes a page with no stray line breaks', () => {
  const log = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8');
  const version = /^## (\d+\.\d+\.\d+)$/m.exec(log)[1];
  const page = releasePage({ version, tag: `v${version}`, changes: changesOf(log, version), sums: SUMS, sizes: SIZES });
  assert.ok(page.includes('## Download'));
  assert.ok(!page.split('```')[0].includes('\n  '), 'no wrapped bullet is left in the changes');
});
