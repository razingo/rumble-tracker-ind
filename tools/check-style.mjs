// Checks the source files against .editorconfig: UTF-8 without a byte-order mark, lines of at most 140 characters (120
// for comments, a comment after code included), LF line endings, no tabs or trailing spaces, and a final newline. The
// PowerShell scripts must also be ASCII (Windows PowerShell 5.1 reads a file without a byte-order mark as ANSI, so a
// letter such as "é" would show garbled). Markdown is left out, and Python and JSON files are not held to the line
// lengths. A file that cannot be read is a problem too.
// Usage: npm run check-style (from any folder: the repository is found from this file)
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GIT } from './git.mjs';

const MAX = 140;
const MAX_COMMENT = 120;
const CHECKED = /\.(m?js|cjs|css|html|ps1|ya?ml|py|json)$/;
const ANY_LENGTH = /\.(py|json)$/; // (.editorconfig turns the line length off for Python; JSON is data)
const ASCII_ONLY = /\.ps1$/;
// a line that is only a comment: //, # (PowerShell, YAML), or a line of a /* */ or /** */ block
const COMMENT = /^\s*(\/\/|#|\/\*|\*)/;
// a comment after code: a // or # with a space before and after it (so a URL's // or a # in a colour is not one)
const TRAILING_COMMENT = /\S\s+(\/\/|#)\s/;

/** The problems of one file, as lines of text: `file` is its name, `text` what it holds. */
export function problemsOf(file, text) {
  const problems = [];
  if (text.startsWith('\uFEFF')) problems.push(`${file}: byte-order mark`);
  if (text.includes('\r')) problems.push(`${file}: CRLF line endings`);
  if (text && !text.endsWith('\n')) problems.push(`${file}: no newline at the end`);
  text.split('\n').forEach((line, i) => {
    const where = `${file}:${i + 1}`;
    const length = [...line].length;
    if (ANY_LENGTH.test(file)) { /* any length */ } else if (length > MAX) problems.push(`${where}: ${length} characters`);
    else if (length > MAX_COMMENT && (COMMENT.test(line) || TRAILING_COMMENT.test(line))) {
      problems.push(`${where}: a ${length}-character comment`);
    }
    if (ASCII_ONLY.test(file) && /[^\x00-\x7f]/.test(line)) problems.push(`${where}: not ASCII (a PowerShell script must be)`);
    if (line.includes('\t')) problems.push(`${where}: tab`);
    if (/[ \t]+$/.test(line)) problems.push(`${where}: trailing spaces`);
  });
  return problems;
}

/** The files to check under `root`: git's list, with files not yet added. */
export function filesToCheck(root) {
  return execFileSync(GIT, ['ls-files', '-co', '--exclude-standard'], { cwd: root, encoding: 'utf8' })
    .split('\n').filter((f) => CHECKED.test(f));
}

/** Checks `files` under `root`: the problems found, one line each. A file deleted but not yet staged is skipped. */
export function checkFiles(root, files) {
  const problems = [];
  for (const f of files) {
    let text;
    try {
      text = readFileSync(path.join(root, f), 'utf8');
    } catch (e) {
      if (e.code !== 'ENOENT') problems.push(`${f}: cannot be read (${e.code || e.message})`);
      continue;
    }
    problems.push(...problemsOf(f, text));
  }
  return problems;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const files = filesToCheck(root);
  const problems = checkFiles(root, files);
  for (const p of problems) console.log(p);
  console.log(problems.length ? `${problems.length} problems in ${files.length} files` : `${files.length} files checked`);
  process.exitCode = problems.length ? 1 : 0;
}
