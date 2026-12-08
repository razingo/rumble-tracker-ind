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

test('in the exe, the dialog comes back as soon as the tracker opened the snipping overlay, and says what to do', async () => {
  if (!dlg.open) click(window.document.querySelector('#reportButton'));
  await until(() => dlg.querySelector('[data-report-screenshot]'));
  click(dlg.querySelector('[data-report-screenshot]'));
  await until(() => asked.some((r) => r.url === '/api/screenshot'));
  await until(() => dlg.open && /Select an area/.test(dlg.textContent));
  assert.equal(dlg.querySelector('.dialog-message').textContent,
    'Select an area. It is copied, so paste it into the issue with Ctrl+V.');
});
