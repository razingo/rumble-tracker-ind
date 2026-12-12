// The page recovers by itself (web/scripts/core.js, data.js, app.js): a request that hangs gives up after a time
// limit, the refresh always asks again, the game tables are tried again at start, and a tab that fails to draw is
// told as such and drawn again. Into jsdom's page with fetch stood in and the waits made short.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fakePage, RULES, until, mockFetch, quietTimers } from './helpers.mjs';

const window = await fakePage(readFileSync(new URL('../web/index.html', import.meta.url), 'utf8'), 'http://localhost:8765/#collection');
window.HTMLElement.prototype.scrollIntoView = () => {};
window.CSS.escape ??= (s) => String(s);
// (the page's own timers are unref'd by quietTimers: this one keeps the tests running while they wait on the page's)
const alive = setInterval(() => {}, 1000);
after(() => clearInterval(alive));
after(quietTimers());

// What the tracker does: `mode.state` is 'answer', 'hang' or 'fail'; `mode.tablesFail` fails that many table loads.
const mode = { state: 'answer', tablesFail: 0, rev: 1 };
const tables = { '/static/rules.json': RULES, '/static/minis.json': { minis: [] }, '/static/events.json': { currencies: {},
  events: [], rotations: [] }, '/static/store.json': { offers: {}, gridRarity: {}, xpBoosts: {} } };
const baseState = () => ({ rev: mode.rev, account: null, accounts: [], units: [], currencies: [], currencyNames: {}, events: [],
  activeEvents: [], pvp: null, pvpLog: [], pvpSeasons: [], incomeBonuses: [], ownedAvatars: [], plans: {}, progress: null,
  dataStatus: { tablesId: 't1' }, shop: null, gridHistory: [], savedArmies: [], armyTags: [], draft: null, lastScan: null,
  lastError: null, problems: 0, gameRunning: false, update: null, standalone: false, appVersion: '1.0.0' });
/** A fetch that never answers, until the page gives up on it (as a real one does when aborted). */
const hang = (options) => new Promise((_, reject) => {
  options?.signal?.addEventListener('abort', () => reject(new window.DOMException('aborted', 'AbortError')));
});
const asked = mockFetch((url, options) => {
  if (url.startsWith('/static/') && mode.tablesFail > 0) {
    mode.tablesFail--;
    throw new TypeError('fetch failed');
  }
  if (url.startsWith('/api/state')) {
    if (mode.state === 'hang') return hang(options);
    if (mode.state === 'fail') throw new TypeError('fetch failed');
    if (mode.state === 'refuse') {
      return new Response(JSON.stringify({ error: 'The tracker only answers its own window.', code: 'not_this_window' }),
        { status: 403 });
    }
    return baseState();
  }
  if (url === '/api/slow') return hang(options);
  if (url === '/api/gone') throw new TypeError('fetch failed');
  return tables[url.split('?')[0]] ?? {};
}, false);

const { WAIT, getJson, post } = await import('../web/scripts/core.js');
const data = await import('../web/scripts/data.js');
const { boot } = await import('../web/scripts/app.js');
const status = () => window.document.querySelector('#status');

test('the page tries the game tables again at start, and starts when they come', async () => {
  Object.assign(WAIT, { request: 200, startRetry: 20, poll: 30 });
  mode.tablesFail = 4; // (the first two tries fail, each asking for two tables; the third works)
  await boot();
  assert.ok(asked.filter((r) => r.url === '/static/rules.json').length >= 3, 'tried three times');
  await until(() => /Live|Game closed/.test(status().textContent));
});

test('a request that never answers gives up after the time limit, with a sentence that says so', async () => {
  const t0 = Date.now();
  await assert.rejects(getJson('/api/slow', 'something'), /did not answer in time/);
  assert.ok(Date.now() - t0 < 2000, 'gave up at the limit');
  await assert.rejects(post('/api/slow', {}),
    { message: 'The tracker did not answer in time, so this may not be saved. Try again in a moment.' });
});

test('a tracker that has stopped is said to have stopped, with what to do', async () => {
  await assert.rejects(getJson('/api/gone', 'something'),
    { message: 'The tracker has stopped. Start RumbleTracker.exe again.', lost: true });
});

test('a request left without a limit keeps waiting', async () => {
  let done = false;
  getJson('/api/slow', 'something', { limit: 0 }).catch(() => {}).finally(() => { done = true; });
  await new Promise((r) => setTimeout(r, WAIT.request * 2));
  assert.equal(done, false);
});

test('a refresh that hangs is given up on, said in the status line, and the page keeps asking', async () => {
  mode.state = 'hang';
  await until(() => status().textContent === 'The tracker did not answer in time. The page keeps asking.', { tries: 500 });
  const before = asked.filter((r) => r.url.startsWith('/api/state')).length;
  mode.state = 'answer';
  await until(() => asked.filter((r) => r.url.startsWith('/api/state')).length > before && /Live|Game closed/.test(status().textContent),
    { tries: 500 });
});

test('a tab that throws while it draws is told as a drawing problem, reported, and drawn again at the next refresh', async () => {
  const reports = [];
  const onError = (e) => reports.push(e.message);
  window.addEventListener('error', onError);
  let throws = true, drawn = 0;
  data.onState((what) => {
    if (what !== 'new' && what !== 'live') return;
    drawn++;
    if (throws) throw new Error('boom while drawing');
  });
  mode.rev++; // (a new revision, so the page draws)
  await until(() => status().textContent === 'Part of this tab could not be drawn. The page tries again at the next refresh; '
    + 'Report a problem has the details.', { tries: 500 });
  assert.ok(reports.some((m) => /boom while drawing/.test(m)), 'the error went to the problem list');
  const seen = drawn;
  throws = false;
  await until(() => drawn > seen && /Live|Game closed/.test(status().textContent), { tries: 500 });
  window.removeEventListener('error', onError);
});

const banner = () => window.document.querySelector('#lostBanner');
const stateAsks = () => asked.filter((r) => r.url.startsWith('/api/state')).length;

test('a tracker that has not answered for a while is said to be lost, asked for more slowly, and found again', async () => {
  Object.assign(WAIT, { lost: 150, lostPoll: 120 });
  mode.state = 'fail';
  await until(() => !banner().hidden, { tries: 500 });
  // (this page runs from source: it says how to start the tracker there)
  assert.equal(banner().textContent, 'This page lost the tracker. Start it again with npm start, then reload this page.');
  mode.state = 'answer';
  await until(() => banner().hidden && /Live|Game closed/.test(status().textContent), { tries: 500 });
});

test('a tracker that refuses the window key three times in a row is said to be lost, and asked no more', async () => {
  mode.state = 'refuse';
  await until(() => !banner().hidden, { tries: 500 });
  assert.equal(banner().textContent, 'This window lost the tracker. Close it, then open the tracker again from its tray icon or the '
    + 'Start menu.');
  const n = stateAsks();
  await new Promise((r) => setTimeout(r, WAIT.poll * 6));
  assert.equal(stateAsks(), n, 'the page asks no more');
});
