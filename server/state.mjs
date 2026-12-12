// The state the page shows for one account, built from the context.
import { currencyInfo as gameCurrencyInfo } from '../web/scripts/lib/game-rules.js';
import { compareVersions } from './game/model.mjs';
import { unitSlug } from './userdata.mjs';
import { accountView } from './account-view.mjs';
import { liveGoals } from '../web/scripts/lib/reward-goal.js';
import { seasonSummaries } from '../web/scripts/lib/pvp-season.js';
import { host } from './host.mjs';

/** The requested account if the tracker knows it, else the first one, or null when there is none yet. */
export function resolveAccount(ctx, requested) {
  const ids = [...ctx.accounts.keys()];
  return ids.includes(requested) ? requested : ids[0] || null;
}

const BUILD = /^\d+(\.\d+){3}$/; // a game build: four dotted numbers (16.1.2.119766)
const uncompared = new Set(); // pairs of builds the problem list was told of

/**
 * Whether the game build that wrote the save is newer than the game data's. Data with no game build counts as old. Two
 * builds are compared only when both are four dotted numbers; else it is not old, and the problem list says once that
 * the two could not be compared.
 */
export const dataStale = (ctx) => {
  const built = ctx.tables.gameData?.gameBuild, seen = ctx.scan.gameBuild;
  if (!seen) return false;
  if (!built) return true;
  if (BUILD.test(seen) && BUILD.test(built)) return compareVersions(seen, built) > 0;
  const pair = `${seen} ${built}`;
  if (!uncompared.has(pair)) {
    uncompared.add(pair);
    ctx.errorLog?.add('game data', `The game's version and the game data's could not be compared: ${seen} and ${built}.`);
  }
  return false;
};


/** State that changes without a new revision (also sent with "unchanged" answers). */
export function liveState(ctx) {
  return {
    lastScan: ctx.scan.lastScan, lastError: ctx.scan.lastError, problems: ctx.errorLog.list().length,
    gameRunning: ctx.game.running(), update: ctx.appUpdate.view(), launcherAsking: host.launcherAsking,
    // what closing the exe's window does (null from source): the page answers the window from this, at once
    closeWindow: ctx.standalone ? ctx.user?.appSettings?.closeWindow ?? null : null,
    // how many restores the tracker made: a window that sees it move drops its draft (web/scripts/army-draft.js)
    restores: ctx.restores || 0,
    // the tab a click on a notification asked for, and when (web/scripts/app.js opens it once)
    showTab: host.showTab(),
  };
}

/** Tags used in the given armies, most frequent first: [{ tag, count }]. */
function tagList(armies) {
  const m = new Map();
  for (const a of armies) for (const t of a.tags || []) {
    const e = m.get(t.toLowerCase()) || { tag: t, count: 0 };
    e.count++;
    m.set(t.toLowerCase(), e);
  }
  return [...m.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

/**
 * The full state for one account (resolveAccount first). With `lean`, the season's PvP log is left out (the biggest
 * part of the state; only the PvP tab draws it, and asks for it apart: GET /api/pvp/season).
 */
export function buildState(ctx, account, { lean = false } = {}) {
  const { user: u, tables: t, gameData } = ctx;
  const ids = [...ctx.accounts.keys()];
  const acc = account && ctx.accounts.get(account);
  const view = acc ? accountView(ctx, account) : null;
  const picks = (account && u.talents[account]) || {};
  const slots = (account && u.army[account]) || {};
  const slug = (id) => unitSlug(ctx, id);
  const currencyInfo = (id) => gameCurrencyInfo(id, { events: t.events, rules: t.rules, activeEvents: acc?.activeEvents || [] });
  const withSlugs = (shop) => ({
    ...shop,
    grid: { ...shop.grid, rows: shop.grid.rows.map((row) => row.map((s) => (s.mini ? { ...s, slug: slug(s.mini) } : s))) },
    offers: shop.offers.map((o) => ({ ...o, slugs: o.minis.map(slug) })),
  });
  return {
    rev: ctx.rev,
    ...liveState(ctx),
    account,
    // each account's name ('' when none), what it is shown as, and how many minis it owns (as the Collection counts)
    accounts: ids.map((id) => {
      const a = accountView(ctx, id);
      return { id, name: a.name, label: a.label, units: a.units.length };
    }),
    units: (view?.units || []).map((x) => ({ ...x, talentPicks: picks[x.id] || [], army: slots[x.id] || null })),
    currencies: (view?.currencies || []).map((c) => ({ ...c, ...currencyInfo(c.id) })),
    currencyNames: Object.fromEntries(Object.values(t.rules.currencyIds || {}).map((id) => [id, currencyInfo(id).name])),
    // (a currency change noted before changes kept their name: named as of when it happened, by the schedule)
    events: acc ? acc.events.slice(-200).map((e) => (e.type === 'currency' && !e.name
      ? { ...e, name: gameCurrencyInfo(e.id, { events: t.events, rules: t.rules, now: Date.parse(e.t) }).name } : e)) : [],
    activeEvents: acc?.activeEvents || [],
    pvp: acc?.pvp || null,
    ...(lean ? {} : { pvpLog: acc?.pvp ? (u.pvpHistory[account] || []).filter((e) => e.season === acc.pvp.season) : [] }),
    // each season the tracker saw, for Past seasons; one season's readings are asked for apart (GET /api/pvp/season)
    pvpSeasons: account ? seasonSummaries(u.pvpHistory[account]) : [],
    activeEventsAt: acc?.activeEventsAt || null,
    incomeBonuses: acc?.incomeBonuses || [],
    ownedAvatars: acc?.ownedAvatars || [],
    plans: account ? liveGoals(u.plans[account], t.events?.events, Date.now()) : {}, // (not those that are over)
    progress: (account && u.progress[account]) || null,
    // Game build of the tables vs. the build that wrote the save.
    dataStatus: {
      dataBuild: t.gameData?.gameBuild || null,
      dataVersion: t.gameData?.dataVersion || null,
      tablesId: t.tablesId || null, // (a new one: the page loads its tables again)
      gameBuild: ctx.scan.gameBuild,
      stale: dataStale(ctx),
      // reading: game data is being read now (readingForTracker: a new version of the tracker reads it anew);
      // canRead: this tracker reads it by itself
      reading: gameData.reading, readingForTracker: gameData.reading && gameData.forTracker, canRead: gameData.canBuild,
      readError: gameData.error,
      // the game is not in the game's folder in use (Settings has the field for it)
      folderWrong: !!gameData.folderWrong,
    },
    // Shop with unit IDs resolved to slugs (null if unknown), plus G.R.I.D. history.
    shop: acc?.shop ? withSlugs(acc.shop) : null,
    gridHistory: ((account && u.gridHistory[account]) || []).slice(-120).map((g) =>
      ({ ...g, items: g.items.map((x) => ({ ...x, slug: x.mini ? slug(x.mini) : null })) })),
    savedArmies: (account && u.armies[account]) || [],
    armyTags: tagList((account && u.armies[account]) || []),
    draft: (account && u.drafts[account]) || null,
    standalone: ctx.standalone,
    appVersion: ctx.appVersion,
  };
}
