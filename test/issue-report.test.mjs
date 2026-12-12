// The issue "Report a problem" opens (web/scripts/lib/issue-report.js), with the details the tracker sends
// (server/report.mjs): shortened to fit a link by leaving out whole errors, oldest first.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { issueText, issueUrl, detailsText } from '../web/scripts/lib/issue-report.js';
import { diagnostics } from '../server/report.mjs';

const report = (more = {}) => ({ title: 'It broke', what: 'The Army tab went blank.', steps: '', include: true, screenshot: false,
  ...more });
const bodyOf = (url) => decodeURIComponent(new URL(url).searchParams.get('body'));
// an error from the page: its message, then where it happened
const pageError = (n) => `- [page] Error ${n}: x is undefined\n    at draw (army.js:${n})\n    at render (app.js:${n})`;
const details = (n) => ({ about: 'App version: 0.6.35\n\nRecent errors (' + n + '):',
  errors: Array.from({ length: n }, (_, i) => pageError(i + 1)) });

test('the tracker sends each error whole, however many lines it has', () => {
  const t = '2026-12-01T12:00:00Z';
  const d = diagnostics({ now: Date.parse(t), appVersion: '0.6.35', gameBuild: null, data: null, accounts: 1, page: null,
    errors: [{ source: 'page', message: 'Boom\n    at x (a.js:1)', count: 1, first: t, last: t }] });
  assert.equal(d.errors.length, 1);
  assert.match(d.errors[0], /^- \[page\] Boom\n {4}at x \(a\.js:1\) \(2026-12-01 12:00:00 UTC; still happening\)$/);
  assert.match(d.about, /^Summary: [^\n]*\nReport made: [^\n]*\nApp version: 0\.6\.35\n[\s\S]*Recent errors \(1\), newest first:$/);
});

test('a short report keeps everything', () => {
  const url = issueUrl('owner/repo', report(), details(3));
  assert.match(url, /^https:\/\/github\.com\/owner\/repo\/issues\/new\?labels=bug&title=It%20broke&body=/);
  assert.equal(bodyOf(url), issueText(report(), details(3)).body);
  assert.ok(bodyOf(url).includes(detailsText(details(3))));
  assert.ok(!bodyOf(issueUrl('owner/repo', report({ include: false }), details(3))).includes('Error 1'), 'details left out when asked');
});

test('a long report leaves out the oldest errors whole, and keeps the newest', () => {
  const max = issueUrl('o/r', report(), details(0)).length + 900;
  const url = issueUrl('o/r', report(), details(40), max);
  assert.ok(url.length <= max);
  const body = bodyOf(url);
  assert.match(body, /- \(\d+ older errors left out\)/);
  assert.ok(body.includes(pageError(40)), 'the newest error, all of it');
  // no line of an error left behind without the error's first line
  for (const line of body.split('\n').filter((l) => l.startsWith('    at '))) {
    const n = /:(\d+)\)$/.exec(line)[1];
    assert.ok(body.includes(`Error ${n}:`), `"${line}" without its error`);
  }
});

test('one error too long on its own keeps its first line; then what the player wrote is cut', () => {
  const huge = { about: 'App version: 0.6.35', errors: [`- [page] Boom\n${'    at deep (x.js:1)\n'.repeat(400)}`] };
  const max = issueUrl('o/r', report(), { about: 'App version: 0.6.35', errors: [] }).length + 200;
  const body = bodyOf(issueUrl('o/r', report(), huge, max));
  assert.ok(body.includes('- [page] Boom …(cut)'));
  assert.ok(!body.includes('at deep'));
  const long = issueUrl('o/r', report({ what: 'word '.repeat(3000) }), details(2), 2000);
  assert.ok(long.length <= 2000);
  assert.ok(bodyOf(long).includes('Use "Copy report"'));
});

test('a long description is shortened first: the details and their closing fence stay, and the player is told', () => {
  const what = 'The Army tab went blank when I opened it. '.repeat(400);
  const d = details(2);
  const url = issueUrl('o/r', report({ what }), d);
  assert.ok(url.length <= 7500);
  const body = bodyOf(url);
  assert.ok(body.includes(detailsText(d)), 'the details are whole');
  assert.ok(body.endsWith('```'), 'the closing fence is there');
  assert.equal(body.split('```').length - 1, 2, 'one opening and one closing fence');
  assert.ok(body.includes('Use "Copy report"'), 'the shortening is told');
  assert.ok(body.includes('The Army tab went blank'), 'the start of what was written is kept');
  // text full of characters that are encoded longer (new lines and backticks) is still shortened, not the details
  const hard = bodyOf(issueUrl('o/r', report({ what: 'a\n`b`\n'.repeat(1500) }), d));
  assert.ok(hard.includes(detailsText(d)) && hard.endsWith('```'));
});

test('a report that fits has no shortening note', () => {
  assert.ok(!bodyOf(issueUrl('o/r', report(), details(1))).includes('Copy report'));
});
