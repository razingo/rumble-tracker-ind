// The PvP tab with a lean state (no pvpLog in it, as the page asks for it: GET /api/state?lean=1): it asks for this
// season's matches apart, once for each revision, and draws them.
import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { fakePage, mockFetch, iso } from './helpers.mjs';

const window = await fakePage('<!doctype html><body><div id="tab-pvp"></div></body>');
const DAY = 86400000;
const now = new Date(2026, 10, 18, 12).getTime();
mock.timers.enable({ apis: ['Date'], now });
const PVP = { seasons: [{ id: 's2', saveId: 's2', name: 'Season 2', start: iso(now - 20 * DAY), end: iso(now + 20 * DAY),
  rotation: { start: iso(now - 20 * DAY), periodDays: 60, sets: [['fog']] }, victoryRoad: [], endRewards: [], maps: ['Map'] }],
modifiers: { fog: { name: 'Fog' } }, ranks: [{ name: 'Bronze', from: 0 }], victoryPoints: null };
const match = (i) => ({ id: `s2-${i}`, t: iso(now - (6 - i) * DAY), season: 's2', honor: 100, vp: 0, dh: 10, dv: 0, wins: 1 });
const asked = mockFetch((url) => (url.startsWith('/static/pvp.json') ? PVP : { log: [match(1), match(2), match(3)] }));
const core = await import('../web/scripts/core.js');
const { renderPvp } = await import('../web/scripts/pvp.js');
core.ui.tab = 'pvp';
const seasonAsks = () => asked.filter((a) => a.url.startsWith('/api/pvp/season'));

test('a state with no log has this season\'s matches asked for, once for each revision', async () => {
  core.setState({ account: 'acc', rev: 1, pvp: { season: 's2', honor: 100, vp: 0 }, pvpSeasons: [] });
  await renderPvp();
  assert.equal(seasonAsks().length, 1);
  assert.match(seasonAsks()[0].url, /account=acc&season=s2/);
  assert.match(window.document.querySelector('.pvp-stat-sum').textContent, /All matches: 3-0/);
  await renderPvp(); // the tick draws the tab again: the same revision is not asked again
  assert.equal(seasonAsks().length, 1);
  core.setState({ ...core.state, rev: 2 });
  await renderPvp();
  assert.equal(seasonAsks().length, 2);
});

test('a state that has its log (as the page was sent before) is drawn from it, with no ask', async () => {
  const before = seasonAsks().length;
  core.setState({ account: 'acc', rev: 3, pvp: { season: 's2', honor: 100, vp: 0 }, pvpSeasons: [], pvpLog: [match(1)] });
  await renderPvp();
  assert.equal(seasonAsks().length, before);
  assert.match(window.document.querySelector('.pvp-stat-sum').textContent, /All matches: 1-0/);
});

test('an account whose last match was in a season older than the game data has: the tab is drawn and says so', async () => {
  core.setState({ account: 'acc', rev: 4, pvp: { season: 's0', honor: 100, vp: 0 }, pvpSeasons: [], pvpLog: [] });
  await renderPvp();
  const page = window.document.querySelector('#tab-pvp');
  const text = page.textContent.replace(/\s+/g, ' ');
  assert.match(text, new RegExp('This account\'s save still shows an older season that isn\'t in the game data\\. '
    + 'The game updates it after the next PvP match\\.'));
  assert.match(page.querySelector('.pvp-rank .card-label').textContent, /^Rank · An earlier season$/);
  assert.doesNotMatch(text, /This season \(it/);
});
