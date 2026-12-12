// How much the state sends (GET /api/state): the PvP log of the season is the biggest part of it and only the PvP tab
// draws it, so the page asks without it (lean=1) and gets the log from GET /api/pvp/season when that tab is open.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTracker, ACC } from './tracker-server.mjs';

let ctx, base, stop;
before(async () => { ({ ctx, base, stop } = await startTracker()); });
after(() => stop());

const SEASON = 's9', READINGS = 2000;

test('a lean state leaves out the PvP log; the state with no ask keeps it, as before', async () => {
  ctx.accounts.get(ACC).pvp = { season: SEASON, honor: 5, vp: 5 };
  ctx.user.pvpHistory[ACC] = Array.from({ length: READINGS }, (_, i) => ({ id: `P${i}`, t: new Date(1e12 + i * 6e4).toISOString(),
    season: SEASON, honor: 1000 + i, vp: 50 + i, dh: 5, dv: 50, unexplained: false }));
  const text = async (q) => (await fetch(`${base}/api/state${q}`)).text();
  const full = await text(''), lean = await text('?lean=1');
  assert.equal(JSON.parse(full).pvpLog.length, READINGS, 'a caller that does not ask for lean gets the log');
  assert.equal('pvpLog' in JSON.parse(lean), false);
  // 2000 readings of about 110 bytes each: the lean answer is under half of the full one
  assert.ok(lean.length < full.length / 2, `lean ${lean.length} bytes, full ${full.length} bytes`);
  // the season endpoint gives the log the lean state left out
  const season = await (await fetch(`${base}/api/pvp/season?account=${ACC}&season=${SEASON}`)).json();
  assert.equal(season.log.length, READINGS);
  // a lean answer for an unchanged revision is the same short one
  const rev = JSON.parse(lean).rev;
  const same = await (await fetch(`${base}/api/state?lean=1&rev=${rev}&for=${ACC}`)).json();
  assert.equal(same.unchanged, true);
});
