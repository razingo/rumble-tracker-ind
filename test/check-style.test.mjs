// The style tool (tools/check-style.mjs): that it sees what it says it sees, from any folder, and that the
// PowerShell scripts are ASCII (Windows PowerShell 5.1 reads a file without a byte-order mark as ANSI).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { problemsOf, checkFiles, filesToCheck } from '../tools/check-style.mjs';
import { scratchDir, own, ROOT } from './helpers.mjs';

const kinds = (file, text) => problemsOf(file, text).map((p) => p.replace(/^[^:]+:(\d+:)?\s*/, ''));

test('each rule of the style is seen, in the place it is broken', () => {
  assert.deepEqual(kinds('a.mjs', 'const a = 1;\n'), []);
  assert.deepEqual(kinds('a.mjs', '\uFEFFx\n'), ['byte-order mark']);
  assert.deepEqual(kinds('a.mjs', 'x\r\n'), ['CRLF line endings']);
  assert.deepEqual(kinds('a.mjs', 'x'), ['no newline at the end']);
  assert.deepEqual(kinds('a.mjs', 'a\n\tb\n'), ['tab']);
  assert.deepEqual(kinds('a.mjs', 'a  \n'), ['trailing spaces']);
  assert.deepEqual(problemsOf('a.mjs', `a\n${'x'.repeat(141)}\n`), ['a.mjs:2: 141 characters']);
  assert.deepEqual(problemsOf('a.py', `${'x'.repeat(300)}\n`), [], 'Python lines may be of any length');
});

test('a comment is held to 120 characters, one after code too, and a long web address is not a comment', () => {
  const only = `// ${'x'.repeat(120)}\n`;
  assert.deepEqual(kinds('a.mjs', only), ['a 123-character comment']);
  assert.deepEqual(kinds('a.mjs', `${'x'.repeat(100)}; // ${'y'.repeat(30)}\n`), ['a 135-character comment']);
  assert.deepEqual(kinds('a.ps1', `$a = 1 # ${'y'.repeat(120)}\n`), ['a 129-character comment']);
  assert.deepEqual(kinds('a.mjs', `const url = 'https://example.com/${'x'.repeat(100)}';\n`), [], 'code up to 140 is code');
  assert.deepEqual(kinds('a.mjs', `${'x'.repeat(100)}; // short\n`), []);
});

test('a PowerShell script holding a letter that is not ASCII is a problem, other files may hold one', () => {
  assert.deepEqual(kinds('a.ps1', '$x = "caf\u00e9"\n'), ['not ASCII (a PowerShell script must be)']);
  assert.deepEqual(kinds('a.mjs', "const x = 'caf\u00e9';\n"), []);
});

test('the tool says what it could not read, and leaves a file that is gone to git', () => {
  const dir = scratchDir();
  try {
    dir.file('fine.mjs', 'x\n');
    dir.file('folder.json/inner.txt'); // a name that is a folder cannot be read as a file
    const found = checkFiles(dir.dir, ['fine.mjs', 'folder.json', 'gone.mjs']);
    assert.equal(found.length, 1);
    assert.match(found[0], /^folder\.json: cannot be read \(EISDIR\)$/);
  } finally {
    dir.cleanup();
  }
});

test('every PowerShell script of the repository is ASCII, and the tool finds them', () => {
  const scripts = readdirSync(own('desktop')).filter((f) => f.endsWith('.ps1')).map((f) => `desktop/${f}`);
  assert.ok(scripts.length > 3);
  const listed = filesToCheck(ROOT);
  for (const s of scripts) assert.ok(listed.includes(s), `${s} is checked`);
  assert.deepEqual(checkFiles(ROOT, scripts).filter((p) => /not ASCII/.test(p)), []);
});

test('the tool runs from any folder: it finds the repository from its own place', () => {
  const dir = scratchDir();
  try {
    const out = execFileSync(process.execPath, [own('tools/check-style.mjs')], { cwd: dir.dir, encoding: 'utf8' });
    assert.match(out, /\d+ files checked\s*$/);
  } finally {
    dir.cleanup();
  }
});
