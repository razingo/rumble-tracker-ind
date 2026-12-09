// The PvP tab's win rate filter (web/scripts/pvp.js), drawn in a page: this season's picks and an open past season's
// are each their own, and only this season's are kept for the next visit.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { fakePage, mockFetch, until, click, iso } from './helpers.mjs';

const window = await fakePage('<!doctype html><body><div id="tab-pvp"></div></body>');
const DAY = 86400000;
// (a day and time of its own, not the day the tests run on: the same days are on screen every time)
const now = new Date(2026, 10, 18, 12).getTime();
mock.timers.enable({ apis: ['Date'], now });
// two seasons, each with a modifier set that holds the whole season, the same modifier in both
const season = (id, from, to) => ({ id, saveId: id, name: `Season ${id}`, start: iso(from), end: iso(to),
  rotation: { start: iso(from), periodDays: 60, sets: [['fog', 'haste']] }, victoryRoad: [], endRewards: [], maps: ['Map'] });
const PVP = { seasons: [season('s1', now - 80 * DAY, now - 20 * DAY), season('s2', now - 20 * DAY, now + 20 * DAY)],
  modifiers: { fog: { name: 'Fog' }, haste: { name: 'Haste' } }, ranks: [{ name: 'Bronze', from: 0 }], victoryPoints: null };
const match = (season, t, i) => ({ id: `${season}-${i}`, t: iso(t), season, honor: 100, vp: 0, dh: 10, dv: 0, wins: 1 });
const pastLog = [match('s1', now - 60 * DAY, 1), match('s1', now - 50 * DAY, 2)];
// (`seasonAnswer` answers a past season's matches; a test can hold it back)
let seasonAnswer = async () => ({ log: pastLog });
const seasonAsks = [];
mockFetch((url) => {
  if (url.startsWith('/static/pvp.json')) return PVP;
  seasonAsks.push(url);
  return seasonAnswer(url);
});
const core = await import('../web/scripts/core.js');
const { setState, ui } = core;
const state = () => core.state;
const { renderPvp, bindPvp } = await import('../web/scripts/pvp.js');
ui.tab = 'pvp';
setState({ account: 'acc', pvp: { season: 's2', honor: 100, vp: 0 },
  pvpLog: [match('s2', now - 5 * DAY, 1), match('s2', now - 4 * DAY, 2)],
  pvpSeasons: [{ season: 's1', from: pastLog[0].t, to: pastLog[1].t, wins: 2, losses: 0, honor: 100, vp: 0 },
    { season: 's2', wins: 2, losses: 0, honor: 100, vp: 0 }] });
bindPvp();
const doc = window.document;
const sums = () => [...doc.querySelectorAll('.pvp-stat-sum')].map((s) => s.textContent.replace(/\s+/g, ' ').trim());

test('this season\'s matches are listed, with their record', async () => {
  await renderPvp();
  const rows = [...doc.querySelectorAll('.pvp-matches tbody tr')].filter((r) => !r.matches('[data-pvp-past]'));
  assert.equal(rows.length, 2);
  assert.match(sums()[0], /All matches: 2-0/);
});

test('a modifier picked in an open past season filters that season only, and is not kept for next time', async () => {
  await renderPvp();
  // (the season's name is a real button, so the keyboard reaches it; the row is not a button of its own)
  const open = await until(() => doc.querySelector('tr[data-pvp-past="s1"] button.season-name'));
  assert.equal(open.getAttribute('aria-pressed'), 'false');
  assert.equal(open.closest('tr').getAttribute('role'), null);
  click(open);
  await until(() => sums().length === 2);
  click(doc.querySelector('[data-pvp-scope="past"][data-pvp-modifier="fog"]'));
  await until(() => /^With Fog/.test(sums()[1] || ''));
  assert.match(sums()[0], /^All matches/, 'this season\'s win rate is as it was');
  assert.deepEqual(JSON.parse(window.localStorage.getItem('pvpMods') ?? '[]'), []);
  // this season's own pick is kept
  click(doc.querySelector('[data-pvp-scope="now"][data-pvp-modifier="haste"]'));
  await until(() => /^With Haste/.test(sums()[0]));
  assert.match(sums()[1], /^With Fog:/, 'the past season keeps its own');
  assert.match(window.localStorage.getItem('pvpMods') || '', /haste/);
});

test('a past season closed before its matches come stays closed, and an open one is asked for again after a restore', async () => {
  await renderPvp();
  const back = doc.querySelector('button[data-pvp-past=""]');
  if (back) click(back); // (closed, from the test before)
  await until(() => sums().length === 1);
  let letGo;
  seasonAnswer = () => new Promise((r) => { letGo = () => r({ log: pastLog }); });
  click(await until(() => doc.querySelector('tr[data-pvp-past="s1"] button.season-name')));
  await until(() => letGo);
  // closed again before its answer came (the second click of a double click)
  seasonAnswer = async () => ({ log: pastLog });
  click(doc.querySelector('tr[data-pvp-past="s1"] button.season-name'));
  await until(() => sums().length === 2);
  click(doc.querySelector('button[data-pvp-past=""]'));
  await until(() => sums().length === 1);
  letGo(); // (the first answer comes last)
  for (let i = 0; i < 5; i++) await new Promise((r) => { setImmediate(r); });
  await renderPvp();
  assert.equal(sums().length, 1, 'the season stays closed');
  // an open past season, then a restore (another revision): its matches are asked for again
  click(doc.querySelector('tr[data-pvp-past="s1"] button.season-name'));
  await until(() => sums().length === 2);
  const asks = seasonAsks.length;
  setState({ ...state(), rev: 99 });
  await renderPvp();
  await until(() => seasonAsks.length === asks + 1);
});
