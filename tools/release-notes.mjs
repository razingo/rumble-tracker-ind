// The version's section of CHANGELOG.md, which the release workflow puts at the top of the release notes. It runs at
// the start of the workflow, so a tag without its section stops before anything is built:
//   node tools/release-notes.mjs <file to write>     (in a tag's run, a missing section is an error)
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The lines under "## <version>" up to the next "## " heading, trimmed and ending in one newline (LF only: the notes
 * would show a CR). '' for a section with nothing in it, null when the changelog has no such section.
 */
export function changesOf(changelog, version) {
  const lines = changelog.split(/\r?\n/);
  const start = lines.indexOf(`## ${version}`);
  if (start < 0) return null;
  let end = start + 1;
  while (end < lines.length && !lines[end].startsWith('## ')) end++;
  const text = lines.slice(start + 1, end).join('\n').trim();
  return text ? `${text}\n` : '';
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const out = process.argv[2];
  if (!out) {
    console.error('usage: node tools/release-notes.mjs <file to write>');
    process.exit(2);
  }
  const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  const changes = changesOf(readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8'), version);
  if (changes === null && process.env.GITHUB_REF_TYPE === 'tag') {
    console.error(`CHANGELOG.md has no section '## ${version}'`);
    process.exit(1);
  }
  writeFileSync(out, changes ?? '');
  console.log(changes ? `The changes of ${version} are in ${out}` : `No changes listed for ${version}`);
}
