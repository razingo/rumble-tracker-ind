// The tracker's state as the page has it (web/scripts/data.js): asking for it, taking over what comes back, and
// sending a change and bringing the page up to date. The tracker is stood in for: what the page asks is noted, and
// each question is answered as the test says.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { state, setState, ui, onTablesReload, MINIS } from '../web/scripts/core.js';
import { refresh, save, loadTables, onState, nextRefreshMs, TABLES_FAILED } from '../web/scripts/data.js';
import { SECOND, MINUTE, SCAN_MS } from '../web/scripts/lib/constants.js';
import { mockFetch, ACC } from './helpers.mjs';

const tracker = {
  asked: [], // every request, as "METHOD /path?query"
  state: null, // what /api/state answers: a state, or a function of the question's query
  minis: [],
  refuse: null, // a sentence: the next POST is refused with it
  tablesFail: 0, // how many more times the tables can't be loaded
};
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
mockFetch(async (url, options = {}) => {
  const method = options.method || 'GET';
  tracker.asked.push(`${method} ${url}`);
  const [path, query] = String(url).split('?');
  if (path === '/static/rules.json') return json(200, { maxXpLevel: 20 });
  if (path === '/static/minis.json') {
    return tracker.tablesFail-- > 0 ? json(500, { error: 'not now' }) : json(200, { minis: tracker.minis });
  }
  if (path === '/api/state') {
    const answer = typeof tracker.state === 'function' ? await tracker.state(new URLSearchParams(query)) : tracker.state;
    return answer ? json(200, answer) : json(500, { error: 'The tracker is not ready.' });
  }
  if (method === 'POST') {
    if (tracker.refuse) return json(400, { error: tracker.refuse });
    return json(200, { ok: true, echo: JSON.parse(options.body) });
  }
  return json(404, { error: 'no such thing' });
});
const aState = (more = {}) => ({ rev: 1, account: ACC, accounts: [], units: [{ id: 'u1', slug: 'footmen' }], appVersion: '1.0.0',
  dataStatus: { tablesId: 'd1' }, lastScan: null, lastError: null, problems: 0, gameRunning: false, update: {}, ...more });
const stateAsks = () => tracker.asked.filter((a) => a.startsWith('GET /api/state'));

const heard = [];
onState((what, more) => heard.push(more.changed === undefined ? what : `${what}${more.changed ? ' changed' : ' same'}`));
let tablesReloaded = 0;
onTablesReload(() => { tablesReloaded++; });

beforeEach(async () => {
  Object.assign(tracker, { asked: [], state: aState(), minis: [{ slug: 'footmen', name: 'Footmen' }], refuse: null, tablesFail: 0 });
  setState(null);
  ui.account = null;
  await loadTables();
  tracker.asked.length = 0;
  heard.length = 0;
  tablesReloaded = 0;
});

test('the state is taken over, and asked for again by its revision', async () => {
  await refresh();
  assert.equal(state.rev, 1);
  assert.equal(ui.account, ACC);
  assert.equal(state.connError, null);
  assert.deepEqual(heard, ['new changed']);
  assert.deepEqual(stateAsks(), ['GET /api/state?lean=1']);
  // the next time the page says what it has, and the tracker answers only what changes by itself
  tracker.state = (q) => {
    assert.deepEqual([q.get('account'), q.get('rev'), q.get('for')], [ACC, '1', ACC]);
    return { unchanged: true, rev: 1, lastScan: '2026-01-01T00:00:00.000Z', lastError: null, problems: 2, gameRunning: true,
      update: { state: null } };
  };
  const had = state;
  await refresh();
  assert.equal(state, had, 'the state the page has stays the one it is');
  assert.deepEqual([state.problems, state.gameRunning, state.units.length], [2, true, 1]);
  assert.deepEqual(heard, ['new changed', 'live']);
});

test('the same revision again is new state that needs no drawing, and another revision or account does', async () => {
  await refresh();
  tracker.state = aState({ lastScan: 'later' });
  await refresh({ fresh: true });
  tracker.state = aState({ rev: 2 });
  await refresh();
  assert.deepEqual(heard, ['new changed', 'new changed', 'new changed']);
  // (a tracker that answers the whole state without a change: nothing to draw again)
  setState({ ...state });
  tracker.state = aState({ rev: 2 });
  await refresh();
  assert.equal(heard.at(-1), 'new same');
});

test('an answer that comes after a later question is left out', async () => {
  let first;
  const held = new Promise((answer) => { first = answer; });
  tracker.state = () => held; // the first question waits
  const early = refresh();
  await new Promise((r) => { setImmediate(r); });
  tracker.state = aState({ rev: 7 }); // the account was switched: asked again, and answered at once
  await refresh();
  assert.equal(state.rev, 7);
  first(aState({ rev: 3 })); // now the first answer comes
  await early;
  assert.equal(state.rev, 7, 'the page is not put back');
  assert.deepEqual(heard, ['new changed']);
});

test('a change is sent, and the page is then brought up to date once', async () => {
  await refresh();
  tracker.asked.length = 0;
  tracker.state = aState({ rev: 2 });
  const answer = await save('/api/talents', { account: ACC, unitId: 'u1', picks: [0] });
  assert.deepEqual(answer.echo, { account: ACC, unitId: 'u1', picks: [0] });
  assert.deepEqual(tracker.asked, ['POST /api/talents', `GET /api/state?account=${ACC}&rev=1&for=${ACC}&draft=0&lean=1`]);
  assert.equal(state.rev, 2);
});

test('a change the tracker does not take is told with its reason, and nothing is asked anew', async () => {
  await refresh();
  tracker.asked.length = 0;
  heard.length = 0;
  tracker.refuse = 'That mini is already assigned to another unit.';
  await assert.rejects(save('/api/name', { kind: 'unit' }), /already assigned to another unit/);
  assert.deepEqual(tracker.asked, ['POST /api/name']);
  assert.deepEqual(heard, []);
  assert.equal(state.rev, 1);
});

test('a tracker that does not answer is noted on the state the page has, until it answers again', async () => {
  await refresh();
  tracker.state = null;
  await refresh();
  assert.match(state.connError, /The tracker is not ready/);
  assert.equal(state.rev, 1, 'what the page has stays');
  assert.equal(heard.at(-1), 'error');
  // (asked without a revision then: what the page has may be out of date)
  tracker.state = (q) => {
    assert.equal(q.get('rev'), null);
    return aState({ rev: 5 });
  };
  await refresh();
  assert.deepEqual([state.rev, state.connError], [5, null]);
});

test('game data that was read again has the tables loaded again before the state is taken over', async () => {
  await refresh();
  tracker.asked.length = 0;
  tracker.minis = [{ slug: 'footmen', name: 'Footmen' }, { slug: 'harpies', name: 'Harpies' }];
  tracker.state = aState({ rev: 2, dataStatus: { tablesId: 'd2' } });
  await refresh();
  assert.deepEqual(tracker.asked.slice(1).sort(), ['GET /static/minis.json', 'GET /static/rules.json']);
  assert.equal(MINIS.length, 2);
  assert.equal(tablesReloaded, 1, 'the tabs are told to let go of the tables they keep');
});

test('a tracker of another version than the page is told of, and its state is not taken over', async () => {
  await refresh();
  heard.length = 0;
  tracker.state = aState({ rev: 9, appVersion: '1.0.1' });
  await refresh();
  assert.deepEqual(heard, ['version']);
  assert.equal(state.rev, 1);
});

test('the state is asked for at the pace the page needs', async () => {
  const now = Date.parse('2026-01-01T00:00:10.000Z');
  await refresh();
  assert.equal(nextRefreshMs(now, false), 5 * SECOND, 'the usual pace');
  assert.equal(nextRefreshMs(now, true), MINUTE, 'a window that is hidden');
  // just after the tracker's next read of the save, so "last read" counts up from "just now"
  state.lastScan = new Date(now - 2 * SECOND).toISOString();
  assert.equal(nextRefreshMs(now, false), SCAN_MS - 2 * SECOND + 300);
  state.lastScan = new Date(now - MINUTE).toISOString();
  assert.equal(nextRefreshMs(now, false), 5 * SECOND, 'the reads have stopped');
  state.update = { state: 'downloading' };
  assert.equal(nextRefreshMs(now, true), SECOND, 'the progress bar of an update moves');
});

test('tables that could not be loaded again are tried at each refresh, and after three failures the page says so', async () => {
  await refresh();
  tracker.minis = [{ slug: 'footmen', name: 'Footmen' }, { slug: 'harpies', name: 'Harpies' }];
  tracker.tablesFail = 3;
  for (let i = 0; i < 3; i++) {
    tracker.state = aState({ rev: 2, dataStatus: { tablesId: 'd9' } });
    await refresh();
  }
  assert.equal(MINIS.length, 1, 'the page keeps the tables it has');
  assert.equal(state.tablesError, TABLES_FAILED);
  // the next refresh, even with nothing new, tries them again, and they come
  tracker.state = (q) => (q.get('rev') === '2' ? { ...aState({ rev: 2 }), unchanged: true }
    : aState({ rev: 2, dataStatus: { tablesId: 'd9' } }));
  await refresh();
  assert.equal(MINIS.length, 2);
  assert.equal(state.tablesError, null);
});
