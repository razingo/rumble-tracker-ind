// The text of a release's page on GitHub, made by the release workflow's build job from the version's section of
// CHANGELOG.md (tools/release-notes.mjs), the built files and their checksums:
//   node tools/release-page.mjs <folder with the build> <file to write>
// It is made in the build job, which runs this repository's code; the job that creates the release runs none.
//
// A changelog section may start with a bullet for players, "- **For players:** ...", which the page shows first, in
// plain words. A section without one is shown as it is under "What's new".
import { readFileSync, writeFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { changesOf } from './release-notes.mjs';
import { REPO, EXE_NAME, MB } from '../web/scripts/lib/constants.js';

const PLAYERS = /^- \*\*For players:\*\*\s*/;
const GUIDE = `https://github.com/${REPO}/blob/main`;

/**
 * A changelog section's bullets with each wrapped bullet on one line (a release page shows every line break), as
 * [bullet text] in their order. Text before the first bullet is its own item.
 */
export function bulletsOf(changes) {
  const items = [];
  for (const line of String(changes || '').split(/\r?\n/)) {
    if (/^\s+\S/.test(line) && items.length) items[items.length - 1] += ` ${line.trim()}`;
    else if (line.trim()) items.push(line.trimEnd());
  }
  return items;
}

/** The version's changes split in the bullet for players (its text, or null) and the other bullets, as text. */
export function splitChanges(changes) {
  const items = bulletsOf(changes);
  const first = items.findIndex((b) => PLAYERS.test(b));
  const players = first >= 0 ? items[first].replace(PLAYERS, '').trim() : null;
  const rest = items.filter((_, i) => i !== first);
  return { players, rest: rest.join('\n') };
}

const about = (bytes) => `about ${Math.round(bytes / MB)} MB`;

/**
 * The page's text. `sizes` are the zip's and the exe's, in bytes; `sums` is SHA256SUMS.txt; `tag` the release's tag.
 */
export function releasePage({ version, tag, changes, sums, sizes }) {
  const { players, rest } = splitChanges(changes);
  const zip = `RumbleTracker-${version}-win-x64.zip`;
  const download = [
    '## Download', '',
    `1. Download **${zip}** (${about(sizes.zip)}) from the files at the bottom of this page.`,
    '2. Extract it anywhere you like, for example into a folder in Documents. Do not run it from inside the zip.',
    `3. Run **${EXE_NAME}** (${about(sizes.exe)}). Windows 10 or 11, 64-bit. The first start reads the game data from your game `
      + 'install, which takes about a minute.',
    '',
    'Your data and settings stay: an update keeps your armies, names, goals, history and settings, which live in the '
      + `\`RumbleTracker\` folder you picked at the first start, not next to the exe.`,
    '',
    'Already have the tracker? It offers this update itself: press **Download now** in its pop-up. That replaces only the exe. '
      + `You can also copy the new ${EXE_NAME} over the old one yourself; see [Updating](${GUIDE}/README.md#updating).`,
    '',
    `Windows stopped it, or your antivirus removed it? See [Windows blocked it?](${GUIDE}/README.md#windows-blocked-it).`,
    '',
  ];
  return [
    ...(players ? ['## For players', '', players, ''] : []),
    ...download,
    ...(rest ? [players ? '## All changes' : "## What's new", '', rest, ''] : []),
    'SHA-256 checksums:', '', '```', sums.trimEnd(), '```', '',
    'Built by GitHub Actions from this repository. Verify a download with:',
    `\`gh attestation verify ${EXE_NAME} --repo ${REPO} --source-ref refs/tags/${tag} `
      + `--signer-workflow ${REPO}/.github/workflows/release.yml\``,
    '',
    `See the [player guide](${GUIDE}/docs/INSTRUCTIONS.md).`, '',
    'Not affiliated with or endorsed by Blizzard Entertainment.', '',
  ].join('\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const [folder, out] = process.argv.slice(2);
  if (!folder || !out) {
    console.error('usage: node tools/release-page.mjs <folder with the build> <file to write>');
    process.exit(2);
  }
  const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  const tag = process.env.GITHUB_REF_NAME || `v${version}`;
  const changes = changesOf(readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8'), version) || '';
  const sums = readFileSync(path.join(folder, 'SHA256SUMS.txt'), 'utf8');
  const sizes = { zip: statSync(path.join(folder, `RumbleTracker-${version}-win-x64.zip`)).size,
    exe: statSync(path.join(folder, EXE_NAME)).size };
  writeFileSync(out, releasePage({ version, tag, changes, sums, sizes }));
  console.log(`The release page is in ${out}`);
}
