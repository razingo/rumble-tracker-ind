// Report a problem (web/scripts/report.js), what its buttons do: Open on GitHub (it wants a description first, then
// opens an issue of the tracker's repository), Copy report, a screenshot the tracker could not take and details that
// could not be loaded. Into jsdom's page, with the tracker's answers stood in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakePage, until, mockFetch, click } from './helpers.mjs';

const window = await fakePage('<!doctype html><body><button id="reportButton"></button>'
  + '<dialog id="reportDialog"></dialog></body>');
const DETAILS = { repo: 'someone/a-tracker', errors: 0, details: { about: 'App version: 9.9.9', errors: [] } };
const answers = { details: () => DETAILS, screenshot: () => ({ ok: true }) };
const asked = mockFetch((url) => {
  if (url.startsWith('/api/report?')) return answers.details();
  if (url === '/api/screenshot') return answers.screenshot();
  return { ok: true };
});
const opened = [], copied = [];
window.open = (...args) => { opened.push(args); };
let clipboardBlocked = false;
Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value: {
  writeText: async (text) => { if (clipboardBlocked) throw new Error('blocked'); copied.push(text); } } });
const { bindReport } = await import('../web/scripts/report.js');
const { setState } = await import('../web/scripts/core.js');
setState({ standalone: true, problems: 0 });
bindReport();
const dlg = window.document.querySelector('#reportDialog');
const message = () => dlg.querySelector('.dialog-message').textContent;

/** Opens the dialog afresh, once its details are there. */
async function open() {
  if (dlg.open) dlg.close();
  click(window.document.querySelector('#reportButton'));
  await until(() => dlg.querySelector('[data-report-open]') && !dlg.querySelector('[data-report-open]').disabled);
}
/** Types into one of the dialog's fields, as a player does. */
function type(field, text) {
  const el = dlg.querySelector(`[data-report-field="${field}"]`);
  el.value = text;
  el.dispatchEvent(new window.Event('input', { bubbles: true }));
}

test('Open on GitHub wants a description first, then opens the tracker\'s repository with what was written', async () => {
  await open();
  click(dlg.querySelector('[data-report-open]'));
  assert.equal(message(), 'Please describe what happened first.');
  assert.deepEqual(opened, []);
  type('title', 'Wrong end date');
  type('what', 'The Darkmoon Faire ends a day early.');
  click(dlg.querySelector('[data-report-open]'));
  assert.equal(opened.length, 1);
  const [url, target, features] = opened[0];
  assert.deepEqual([target, features], ['_blank', 'noopener,noreferrer']);
  const issue = new URL(url);
  assert.equal(`${issue.origin}${issue.pathname}`, 'https://github.com/someone/a-tracker/issues/new');
  assert.equal(issue.searchParams.get('title'), 'Wrong end date');
  assert.match(issue.searchParams.get('body'), /The Darkmoon Faire ends a day early\./);
  assert.match(issue.searchParams.get('body'), /App version: 9\.9\.9/, 'the details are added');
  assert.match(message(), /The issue opened in your browser/);
});

test('what was written stays when the dialog opens again, and the details can be left out of the issue', async () => {
  await open();
  assert.equal(dlg.querySelector('[data-report-field="title"]').value, 'Wrong end date');
  dlg.querySelector('[data-report-field="include"]').checked = false;
  dlg.querySelector('[data-report-field="include"]').dispatchEvent(new window.Event('input', { bubbles: true }));
  opened.length = 0;
  click(dlg.querySelector('[data-report-open]'));
  assert.doesNotMatch(new URL(opened[0][0]).searchParams.get('body'), /App version/);
});

test('Copy report puts the title and the text on the clipboard, and says when the browser blocked it', async () => {
  await open();
  click(dlg.querySelector('[data-report-copy]'));
  await until(() => copied.length === 1);
  assert.match(copied[0], /^Wrong end date\n\n[\s\S]*The Darkmoon Faire ends a day early\./);
  await until(() => message() === 'Copied.');
  clipboardBlocked = true;
  click(dlg.querySelector('[data-report-copy]'));
  await until(() => /Copying was blocked/.test(message()));
  assert.equal(copied.length, 1);
});

test('a screenshot the tracker could not take brings the dialog back with the reason', async () => {
  answers.screenshot = () => new Response(JSON.stringify({ error: 'Windows would not take a screenshot.' }), { status: 500 });
  await open();
  click(dlg.querySelector('[data-report-screenshot]'));
  await until(() => dlg.open && /Windows would not take a screenshot/.test(message()));
  assert.ok(asked.some((r) => r.url === '/api/screenshot'));
  answers.screenshot = () => ({ ok: true });
});

test('details that cannot be loaded are said, and nothing can be sent or copied without them', async () => {
  answers.details = () => new Response(JSON.stringify({ error: 'The report could not be made.' }), { status: 500 });
  dlg.close();
  click(window.document.querySelector('#reportButton'));
  await until(() => /The report could not be made/.test(dlg.textContent));
  assert.equal(dlg.querySelector('[data-report-open]').disabled, true);
  assert.equal(dlg.querySelector('[data-report-copy]').disabled, true);
  answers.details = () => DETAILS;
});
