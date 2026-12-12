// Report a problem on the page (web/scripts/report.js): the script errors it sends to the tracker, at most 30 an hour,
// and the screenshot in the exe. Into jsdom's page, with the tracker's answers stood in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakePage, until, mockFetch, click } from './helpers.mjs';

const window = await fakePage('<!doctype html><body><button id="reportButton"></button>'
  + '<dialog id="reportDialog"></dialog></body>');
const asked = mockFetch((url) => (url.startsWith('/api/report?')
  ? { repo: 'someone/a-tracker', errors: 1, details: { about: 'App version: 0.7.15', errors: ['- [page] Error: x'] } }
  : { ok: true }));
const { bindReport } = await import('../web/scripts/report.js');
const { setState } = await import('../web/scripts/core.js');
setState({ standalone: true, problems: 1 });
bindReport();
const dlg = window.document.querySelector('#reportDialog');

// (the page's clock, moved by the tests)
const realNow = Date.now;
let now = realNow();
Date.now = () => now;
test.after(() => { Date.now = realNow; });

const sentErrors = () => asked.filter((r) => r.url === '/api/client-error').length;
const scriptError = (n) => window.dispatchEvent(new window.ErrorEvent('error', { message: `Error ${n}`, error: new Error(`Error ${n}`) }));

test('script errors are sent to the tracker, at most 30 an hour; Clear errors starts the count again', async () => {
  for (let i = 0; i < 35; i++) scriptError(i);
  await until(() => sentErrors() === 30);
  assert.equal(sentErrors(), 30, 'an error loop is not sent on and on');
  // an hour later, errors are sent again
  now += 61 * 60 * 1000;
  scriptError(36);
  await until(() => sentErrors() === 31);
  for (let i = 0; i < 40; i++) scriptError(i);
  await until(() => sentErrors() === 60);
  // the player cleared the errors in Report a problem: the next ones are sent, as they are new
  click(window.document.querySelector('#reportButton'));
  await until(() => dlg.querySelector('[data-report-clear]'));
  click(dlg.querySelector('[data-report-clear]'));
  await until(() => /Cleared/.test(dlg.textContent));
  scriptError(99);
  await until(() => sentErrors() === 61);
  assert.equal(sentErrors(), 61);
});

const SNIPPED = 'If you selected an area, it is copied: paste it into the issue with Ctrl+V.';
const screenshot = async () => {
  if (!dlg.open) click(window.document.querySelector('#reportButton'));
  await until(() => dlg.querySelector('[data-report-screenshot]'));
  const before = asked.filter((r) => r.url === '/api/screenshot').length;
  click(dlg.querySelector('[data-report-screenshot]'));
  await until(() => asked.filter((r) => r.url === '/api/screenshot').length > before);
};

test('in the exe, the dialog stays out of the screenshot, and comes back once the snipping overlay is done', async () => {
  await screenshot();
  await new Promise((resolve) => { setTimeout(resolve, 100); });
  assert.equal(dlg.open, false, 'not over the page while an area is selected');
  window.dispatchEvent(new window.Event('blur')); // the snipping overlay takes the focus
  await new Promise((resolve) => { setTimeout(resolve, 100); });
  assert.equal(dlg.open, false);
  window.dispatchEvent(new window.Event('focus')); // and gives it back once an area is selected
  await until(() => dlg.open);
  assert.equal(dlg.querySelector('.dialog-message').textContent, SNIPPED);
});

test('an overlay that never takes the focus: the dialog comes back after a few seconds all the same', async () => {
  dlg.close();
  await screenshot();
  await until(() => dlg.open, { tries: 100, every: 50 });
  assert.equal(dlg.querySelector('.dialog-message').textContent, SNIPPED);
});

test('the dialog has an Open the log folder button that says why to attach tracker.log', async () => {
  dlg.close();
  click(window.document.querySelector('#reportButton'));
  await until(() => dlg.querySelector('[data-report-open-log]'));
  assert.match(dlg.textContent, /attach tracker\.log/);
  const before = asked.filter((r) => r.url === '/api/open-folder').length;
  click(dlg.querySelector('[data-report-open-log]'));
  await until(() => asked.filter((r) => r.url === '/api/open-folder').length > before);
  const call = asked.filter((r) => r.url === '/api/open-folder').at(-1);
  assert.deepEqual(JSON.parse(call.options.body), { which: 'storage' });
});
