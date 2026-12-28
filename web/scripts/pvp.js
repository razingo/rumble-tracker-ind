// PvP tab: the season, rank, Victory Road, season-end rewards and modifiers (gamedata/pvp.json), the wins and losses
// the server works out from honor and Victory Point changes, and past seasons (each one's matches asked for when it
// is opened: GET /api/pvp/season). The calculations are in lib/pvp-season.js.
import { chartFrame, yLabel, linePath, timeScale, padFor, rangeAxis, labelRows, chartDot } from './chart.js';
import { $, store, imageUrl, getJson, cachedTable, state, ui, LAZY } from './core.js';
import { save } from './data.js';
import { alertDialog } from './dialogs.js';
import { esc, fmt, plural, when, dayOnly, span, ago } from './lib/format.js';
import { seasonAt, rankOf, nextRank, setAt, record, streak, matchesWithMods, modifierStats, withModifiers, vpValues,
  winRateSeries, pvpView, seasonName, seasonSpan, roadProgress, endRewards, rankView } from './lib/pvp-season.js';
import { redraw, refocus } from './redraw.js';
import { rewardLine } from './lib/reward-text.js';

// The modifiers chosen to filter this season's win rate, kept between visits. An open past season has its own, kept
// with it (past.mods) and gone when it closes.
let chosenMods = store.get('pvpMods', []);

// The row of the match that was just marked, as { selector } for its first button, until the tab is drawn again.
let marked = null;

// The past season opened under Past seasons: { account, season, log, rev (the state's revision its log is of) }, or
// null. Only the newest request for one is taken (`pastAsked`): a quick second click, or one that closes it, wins.
let past = null;
let pastAsked = 0;

/** Opens a past season (or closes it, for none), once its matches came, if nothing was asked for since. */
async function openPast(season) {
  const mine = ++pastAsked;
  if (!season) {
    past = null;
    return renderPvp();
  }
  let log;
  try {
    log = await loadSeason(season);
  } catch (err) {
    if (mine === pastAsked) alertDialog(err.message, { title: 'Not loaded' });
    return undefined;
  }
  if (mine !== pastAsked) return undefined;
  // (the same season again keeps the modifiers picked in it)
  const same = past?.season === season && past.account === state.account;
  past = { ...(same ? past : {}), account: state.account, season, log, rev: state.rev };
  return renderPvp();
}

/** The open past season's matches, asked for again: the state changed (a restore, a mark set in another window). */
function reloadPast() {
  const mine = ++pastAsked, was = past;
  was.rev = state.rev;
  loadSeason(was.season).then((log) => {
    if (mine !== pastAsked || past !== was) return;
    past = { ...was, log };
    renderPvp();
  }, () => {}); // (it keeps what it showed)
}

let PVP = null;
const loadPvp = cachedTable('/static/pvp.json', 'the PvP data', { keep: (t) => { PVP = t; } });

const pvpSeasonAt = (t) => seasonAt(PVP, t);
const pvpRankOf = (honor) => rankOf(PVP, honor);
const pvpNextRank = (rank) => nextRank(PVP, rank);
const pvpSetAt = (t) => setAt(PVP, t);
const pvpFrame = (rank) => (rank?.frame ? imageUrl('pvp', rank.frame) : '');
const modifierIcon = (m) => (m.icon ? `<img ${LAZY} src="${imageUrl('pvp', m.icon)}" alt="">` : '');

/** A reward, named and counted as on every tab (lib/reward-text.js). */
function pvpReward(r) {
  const icon = r.icon ? `<img ${LAZY} src="${imageUrl('rewards', r.icon)}" alt="">` : '';
  const options = r.options ? ` <small class="muted">(Pick 1 of ${r.options})</small>` : '';
  return `<span class="pvp-reward">${icon}<span>${esc(rewardLine(r))}${options}</span></span>`;
}

/** A season chart's frame: full width, dates under the ends. */
const seasonFrame = (H, label, t0, t1, pad = 44) => ({ W: 1100, H, pad, label, from: t0, to: t1, cls: 'chart pvp-chart' });
// (the labels are 10 px type, about 12 px of height; a label closer than that to another is left out)
const LABEL_GAP = 16;

/** Honor over a season; `span` is the time it covers (seasonSpan in lib/pvp-season.js). */
function pvpHonorChart(log, span) {
  const pts = log.map((e) => ({ t: Date.parse(e.t), honor: e.honor, e }));
  if (pts.length < 2) return '<p class="muted small">The chart fills in as the tracker sees your honor change.</p>';
  const t0 = span.start, t1 = span.end;
  const lo = Math.min(...pts.map((p) => p.honor)), hi = Math.max(...pts.map((p) => p.honor));
  const axis = rangeAxis({ lo, hi, H: 170, minRange: 200, gap: LABEL_GAP });
  const size = seasonFrame(170, `Honor over the season: ${fmt(pts[0].honor)} at the first change seen, `
    + `${fmt(pts.at(-1).honor)} at the last, ${plural(pts.length, 'change')} in all`, t0, t1,
    padFor(axis.labels.map((l) => fmt(l.value)), 13));
  const { W, pad } = size;
  const x = timeScale(size, t0, t1);
  const { y, base, top } = axis;
  // Rank floors inside the visible range.
  const floors = PVP.ranks.filter((r) => r.from > base && r.from < top)
    .map((r) => `<line x1="${pad}" x2="${W}" y1="${y(r.from).toFixed(1)}" y2="${y(r.from).toFixed(1)}"
      class="floor"/><text x="${W - 4}" y="${(y(r.from) - 3).toFixed(1)}" class="tick" text-anchor="end">${esc(r.name)}</text>`).join('');
  const dots = pts.filter((p) => p.e.wins || p.e.losses).map((p) => {
    const cls = p.e.wins && !p.e.losses ? 'win' : p.e.losses && !p.e.wins ? 'loss' : 'mixed';
    return chartDot({ cx: x(p.t).toFixed(1), cy: y(p.honor).toFixed(1), r: 3.5, cls, square: cls === 'loss',
      title: `${when(p.t)}: ${fmt(p.honor)} honor (${pvpResult(p.e)})` });
  }).join('');
  return chartFrame(size, `${floors}${axis.labels.map((l) => yLabel(pad, l.y.toFixed(1), fmt(l.value))).join('')}
    ${linePath(pts.map((p) => [x(p.t), y(p.honor)]), 'var(--gold-1)')}${dots}`);
}

function pvpResult(e) {
  const parts = [];
  if (e.wins) parts.push(e.wins === 1 ? 'win' : `${e.wins} wins`);
  if (e.losses) parts.push(e.losses === 1 ? 'loss' : `${e.losses} losses`);
  return parts.join(' + ') || 'no match';
}

const percent = (wins, losses) => (wins + losses ? `${Math.round((wins / (wins + losses)) * 100)}%` : '-');

function modifier(id, big) {
  const m = PVP.modifiers[id] || { name: id };
  const text = big && m.description ? `<div class="small">${esc(m.description)}</div>` : '';
  const title = esc(m.description || '');
  return `<div class="pvp-mod${big ? ' big' : ''}" title="${title}">${modifierIcon(m)}<div><b>${esc(m.name)}</b>${text}</div></div>`;
}

function rankCard({ mine, stale, label }) {
  if (!mine) {
    return `<div class="pvp-card"><div class="card-label">Rank</div>
      <p class="muted">This account's save has no PvP rank yet. It shows up here after a PvP match.</p></div>`;
  }
  const rank = pvpRankOf(mine.honor), next = pvpNextRank(rank), view = rankView(PVP, mine.honor);
  const pct = next ? Math.min(100, Math.max(0, ((mine.honor - rank.from) / (next.from - rank.from)) * 100)) : 100;
  const progress = next
    ? `<div class="bar" title="${fmt(mine.honor - rank.from)} of ${fmt(next.from - rank.from)} honor to ${esc(next.name)}"><span
      style="width:${pct.toFixed(1)}%"></span></div>
      <div class="small">${fmt(next.from - mine.honor)} honor to ${esc(next.name)}</div>`
    : view.beyond ? '' : '<div class="small">Top rank</div>';
  return `<div class="pvp-card pvp-rank">
    <div class="pvp-frame">${rank.frame ? `<img ${LAZY} src="${pvpFrame(rank)}" alt="">` : ''}<b>${fmt(mine.honor)}</b></div>
    <div class="pvp-rank-text">
      <div class="card-label">Rank${stale ? ` · ${esc(label)}` : ''}</div>
      <div class="pvp-big">${esc(view.name)}</div>
      <div>${fmt(mine.honor)} honor</div>
      ${progress}
    </div>
  </div>`;
}

function recordCard({ log, label }) {
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  const season = record(log), today = record(log, midnight.getTime());
  const run = streak(log);
  const unexplained = log.filter((e) => e.unexplained && !e.manual).length;
  const estimated = season.estimated
    ? ' <span class="flag warn" title="Some changes fit more than one combination of wins and losses: the likeliest '
      + 'is counted">estimated</span>'
    : '';
  const rate = season.wins + season.losses ? ` <small class="muted">${percent(season.wins, season.losses)}</small>` : '';
  const inARow = run ? ` · ${run.kind === 'win' ? plural(run.n, 'win') : plural(run.n, 'loss', 'losses')} in a row` : '';
  return `<div class="pvp-card">
    <div class="card-label">Wins and losses${label ? ` · ${esc(label)}` : ''}${estimated}</div>
    <div class="pvp-big"><span class="pvp-win">${fmt(season.wins)}</span>-<span class="pvp-loss">${fmt(season.losses)}</span>${rate}</div>
    <div class="small">Today ${fmt(today.wins)}-${fmt(today.losses)}${inARow}</div>
    <div class="small">Counted from the honor and Victory Point changes the tracker sees, so matches from before it first saw
      this account are not included.${season.honorOnly ? ' Victory Points stopped moving, so some results come '
        + 'from honor alone and losses at a rank floor may be missing.' : ''}</div>
    ${unexplained ? `<div class="small"><span class="flag warn">${unexplained}
      with no reason found</span> ${unexplained > 1 ? 'changes are' : 'change is'} listed under Honor below. Mark
      ${unexplained > 1 ? 'them' : 'it'} as a win or a loss.</div>` : ''}
  </div>`;
}

function roadCard({ season, mine, stale }) {
  if (!season) return '';
  const road = season.victoryRoad;
  const { vp, next, pct, reached } = roadProgress(season, mine, stale);
  return `<div class="pvp-card">
    <div class="card-label">Victory Road</div>
    <div class="pvp-big">${fmt(vp)} <small class="muted">Victory Points</small></div>
    ${next ? `<div class="bar"><span style="width:${pct.toFixed(1)}%"></span></div>
      <div class="small">${fmt(next.vp - vp)} to the next reward,
        ${pvpReward(next.reward)}</div>` : '<div class="small">Every reward reached.</div>'}
    <div class="small">${reached} of ${road.length} rewards reached. Victory Road resets
      when the season ends, so claim them in the game before then.</div>
  </div>`;
}

function seasonCard({ season, now }) {
  if (!season) return '';
  return `<div class="pvp-card">
    <div class="card-label">Season</div>
    <div class="pvp-big">${esc(season.name)}</div>
    <div class="time-highlight">Ends in ${span(Date.parse(season.end) - now)}</div>
    <div class="small">${esc(dayOnly(season.start))} to ${esc(when(season.end))}</div>
    <div class="small">Maps: ${esc(season.maps.join(', '))}</div>
  </div>`;
}

function modifiersPanel({ now }) {
  const cur = pvpSetAt(now);
  if (!cur) return '';
  const upcoming = [];
  for (let t = cur.end, i = 0; i < 4; i++) {
    const next = pvpSetAt(t + 1);
    if (!next) break;
    upcoming.push(next);
    t = next.end;
  }
  const rows = upcoming.map((set) => `<div class="pvp-next-row"><span
    class="muted small">${esc(dayOnly(set.start))}</span>${set.mods.map((id) => modifier(id, false)).join('')}</div>`);
  return `<section class="panel">
    <div class="section-head"><h2>Modifiers</h2><span class="muted small">They change every
      ${pvpSeasonAt(now)?.rotation?.periodDays || 3} days, next in ${span(cur.end - now)}</span></div>
    <div class="pvp-mods">${cur.mods.map((id) => modifier(id, true)).join('')}</div>
    ${rows.length ? `<div class="pvp-next">${rows.join('')}</div>` : ''}
  </section>`;
}

/** Every match this season, newest first; changes no win/loss combination explains can be marked by hand. */
function matchTable(log, label) {
  const recent = log.filter((e) => e.wins || e.losses || e.unexplained).reverse();
  if (!recent.length) return `<p class="muted small">No matches seen yet${label ? '' : ' this season'}.</p>`;
  const result = (e) => {
    if (e.unexplained && !e.manual) {
      return `<td><span class="flag warn" title="No combination of wins and losses gives this change">No reason found</span>
        <button class="chip" data-pvp-result="win" data-entry="${esc(e.id)}" title="Count this change as a win">Win</button>
        <button class="chip" data-pvp-result="loss" data-entry="${esc(e.id)}" title="Count this change as a loss">Loss</button></td>`;
    }
    const cls = e.wins && !e.losses ? 'pvp-win' : e.losses && !e.wins ? 'pvp-loss' : '';
    const note = e.manual
      ? ` <span class="muted small">(set by you)</span> <button class="chip" data-pvp-result=""
        data-entry="${esc(e.id)}" title="Mark as unexplained again">Undo</button>`
      : e.estimated ? ' <span class="muted small" title="More than one combination fits this change">(estimated)</span>' : '';
    return `<td class="${cls}">${esc(pvpResult(e))}${note}</td>`;
  };
  const signed = (n) => `${n > 0 ? '+' : ''}${fmt(n)}`;
  const rows = recent.map((e) => `<tr><td>${esc(ago(e.t))}</td>${result(e)}<td class="num">${signed(e.dh)} →
    ${fmt(e.honor)}</td><td class="num">${signed(e.dv)} → ${fmt(e.vp)}</td></tr>`);
  return `<div class="pvp-matches"><table class="progress-table">
    <thead><tr><th>When</th><th>Result</th><th class="num">Honor</th><th class="num">Victory Points</th></tr></thead>
    <tbody>${rows.join('')}</tbody>
  </table></div>`;
}

function historyPanel({ log, span, label }) {
  const head = `<div class="section-head"><h2>Honor ${label ? `· ${esc(label)}` : 'this season'}</h2></div>`;
  // (nothing seen yet: one line for the chart, the matches and the win rate, which then shows nothing)
  if (log.length < 2 && !log.some((e) => e.wins || e.losses || e.unexplained)) {
    return `<section class="panel">${head}<p class="muted small">No matches seen yet${label ? '' : ' this season'}. The honor
      chart, the matches and the win rate fill in as the tracker sees you play.</p></section>`;
  }
  return `<section class="panel">${head}
    ${pvpHonorChart(log, span)}
    ${matchTable(log, label)}
  </section>`;
}

/**
 * The record while each modifier was active; chosen modifiers narrow the chart to matches played with all of them.
 * `picks` are the modifiers chosen in this panel, and `scope` says whose they are: 'now' (this season) or 'past'.
 */
function winRatePanel({ log, span }, picks = chosenMods, scope = 'now') {
  const matches = matchesWithMods(PVP, log);
  const byMod = modifierStats(matches);
  const ids = Object.keys(byMod).sort((x, y) => (byMod[y].wins + byMod[y].losses) - (byMod[x].wins + byMod[x].losses));
  // (no match yet: the honor panel says so for both)
  if (!ids.length) return matches.length ? '<section class="panel"><div class="section-head"><h2>Win rate</h2></div><p '
    + 'class="muted small">The game data has no modifiers for the dates of these matches, so there is no win rate by '
    + 'modifier yet.</p></section>' : '';
  const chosen = picks.filter((id) => byMod[id]);
  const shown = withModifiers(matches, chosen);
  const wins = shown.reduce((n, m) => n + m.wins, 0), losses = shown.reduce((n, m) => n + m.losses, 0);
  const chip = (id) => {
    const m = PVP.modifiers[id] || { name: id }, st = byMod[id], on = chosen.includes(id);
    return `<button class="pvp-stat${on ? ' on' : ''}" data-pvp-modifier="${esc(id)}" data-pvp-scope="${scope}" aria-pressed="${on}"
      title="${esc(m.description || '')}">
      ${modifierIcon(m)}<span><b>${esc(m.name)}</b><br><span class="small">${fmt(st.wins)}-${fmt(st.losses)} ·
        ${percent(st.wins, st.losses)}</span></span></button>`;
  };
  const label = chosen.length ? `With ${chosen.map((id) => esc(PVP.modifiers[id]?.name || id)).join(' + ')}` : 'All matches';
  return `<section class="panel">
    <div class="section-head"><h2>Win rate</h2><span class="muted small">Pick modifiers to see only the matches played
      while all of them were active</span></div>
    <div class="pvp-stats">${ids.map(chip).join('')}</div>
    <div class="pvp-stat-sum">${label}: <b>${fmt(wins)}-${fmt(losses)}</b> · ${percent(wins, losses)}
      ${chosen.length ? ` <button class="chip" data-pvp-modifier-clear data-pvp-scope="${scope}"
        title="Clear the picked modifiers">Show all</button>` : ''}</div>
    ${pvpWinRateChart(winRateSeries(shown), span)}
  </section>`;
}

/** A past season's readings, as GET /api/pvp/season gives them. */
const loadSeason = async (season) => (await getJson(`/api/pvp/season?account=${encodeURIComponent(state.account)}&season=${
  encodeURIComponent(season)}`, 'that season\'s matches')).log;

/**
 * Past seasons: one row each of the seasons the tracker saw other than the save's, the newest first. The one opened
 * (`past`) shows its honor, its matches (to mark too) and its win rate under the list.
 */
function pastSeasonsPanel(mine, now) {
  const rows = (state?.pvpSeasons || []).filter((s) => s.season !== mine?.season);
  if (!rows.length) return '';
  const open = past?.account === state.account ? rows.find((s) => s.season === past.season) : null;
  const gameSeason = (s) => PVP.seasons.find((x) => x.saveId === s.season) || null;
  const row = (s) => {
    const g = gameSeason(s), on = s === open;
    const dates = g ? `${dayOnly(g.start)} to ${dayOnly(g.end)}` : `${dayOnly(s.from)} to ${dayOnly(s.to)}`;
    // (the season's name is the button, for the keyboard and a screen reader; a click on the row does the same)
    const pick = on ? '' : esc(s.season), tip = on ? 'Close this season' : 'Open this season\'s matches';
    return `<tr class="pvp-past-row" data-pvp-past="${pick}" title="${tip}"><td><button class="season-name" data-pvp-past="${pick}"
      aria-pressed="${on}" title="${tip}">${esc(seasonName(PVP, s.season))}</button>${s.unexplained ? ` <span class="flag warn"
        title="Changes no combination of wins and losses explains: open the season to mark them">${
        s.unexplained} with no reason found</span>` : ''}</td>
      <td>${esc(dates)}</td><td class="num">${fmt(s.wins)}-${fmt(s.losses)} · ${percent(s.wins, s.losses)}</td>
      <td>${esc(pvpRankOf(s.honor).name)}</td><td class="num">${fmt(s.vp)}</td></tr>`;
  };
  const shown = open ? { log: past.log, label: seasonName(PVP, open.season), span: seasonSpan(gameSeason(open), past.log, now) } : null;
  return `<section class="panel">
    <div class="section-head"><h2>Past seasons</h2><span class="muted small">The seasons the tracker saw. Open one to see
      its matches.</span>${shown ? ` <button class="chip" data-pvp-past="" title="Close the past season">Back to this
      season</button>` : ''}</div>
    <div class="pvp-matches"><table class="progress-table">
      <thead><tr><th>Season</th><th>Dates</th><th class="num">Wins-losses</th><th>Rank at the end</th><th class="num">Victory Points</th>
      </tr></thead>
      <tbody>${rows.map(row).join('')}</tbody>
    </table></div>
    ${shown ? historyPanel(shown) + winRatePanel(shown, past.mods || [], 'past') : ''}
  </section>`;
}

function endRewardsPanel({ season, mine, stale }) {
  if (!season) return '';
  const { rank, row, lowest, target, targetRow, more: missing } = endRewards(PVP, season, mine, stale);
  const line = (label, row) => `<div class="pvp-end"><div>${label}</div><div
    class="pvp-rewards">${row.rewards.map(pvpReward).join('')}</div></div>`;
  const current = row
    ? line(`At your rank, <b>${esc(rank.name)}</b>`, row)
    : lowest ? `<p class="small">There are no season-end rewards below ${esc(lowest.name)} (${fmt(lowest.from)} honor).</p>` : '';
  const more = missing != null ? ` <span class="muted">(${fmt(missing)} more honor)</span>` : '';
  return `<section class="panel">
    <div class="section-head"><h2>Season-end rewards</h2><span class="muted small">By your rank when ${esc(season.name)}
      ends on ${esc(dayOnly(season.end))}</span></div>
    ${current}
    ${target ? line(`At ${esc(target.name)}${more}`, targetRow) : ''}
  </section>`;
}

function roadPanel({ season, mine, stale }) {
  if (!season) return '';
  const vp = PVP.victoryPoints && vpValues(PVP.victoryPoints); // (as the server counts them: lib/pvp-season.js)
  const steps = season.victoryRoad.map((m) => `<div class="pvp-step${mine && !stale && mine.vp >= m.vp
    ? ' got' : ''}"><span class="pvp-step-vp">${fmt(m.vp)}</span>${pvpReward(m.reward)}</div>`);
  return `<section class="panel">
    <div class="section-head"><h2>Victory Road</h2><span class="muted small">${esc(season.name)}.${vp ? ` Every finished match
      adds Victory Points: ${fmt(vp.loss)} for a loss, ${fmt(vp.wins[0])} for a win, more on a
      win streak.` : ''}</span></div>
    <div class="pvp-road">${steps.join('')}</div>
  </section>`;
}

// This season's matches as the tab last asked for them (a lean state has none): for one account, revision and season.
let own = null;
/** The matches of the save's season: the state's, when it has them, else asked for once for each revision. */
async function ownLog(mine) {
  if (state?.pvpLog) return state.pvpLog;
  if (!mine || !state?.account) return [];
  const key = `${state.account} ${state.rev} ${mine.season}`;
  if (own?.key !== key) own = { key, log: await loadSeason(mine.season) };
  return own.log;
}

export async function renderPvp() {
  const page = $('#tab-pvp');
  if (past && past.account === state?.account && past.rev !== state.rev) reloadPast();
  try {
    await loadPvp();
  } catch (err) {
    page.innerHTML = `<div class="panel muted">${esc(err.message)}</div>`;
    return;
  }
  const mine = state?.pvp || null;
  let log;
  try {
    log = await ownLog(mine);
  } catch (err) {
    page.innerHTML = `<div class="panel muted">${esc(err.message)}</div>`;
    return;
  }
  if (ui.tab !== 'pvp') return;
  const now = Date.now();
  // (the save's numbers may be last season's, or of a season the game data lacks: lib/pvp-season.js)
  const { season, mySeason, stale, current, label } = pvpView(PVP, mine, now);
  const v = { now, season, mine, mySeason, stale, label, log, span: seasonSpan(current ? season : mySeason, log, now) };
  redraw(page, () => {
    page.innerHTML = `
      ${stale ? `<div class="panel small">This account's save still shows ${mySeason ? esc(mySeason.name)
    : 'an older season that isn\'t in the game data'}. The game updates it after the next PvP match.</div>` : ''}
      <section class="pvp-cards">${rankCard(v)}${recordCard(v)}${roadCard(v)}${seasonCard(v)}</section>
      ${modifiersPanel(v)}${mine ? historyPanel(v) + winRatePanel(v) : ''}${endRewardsPanel(v)}${roadPanel(v)}
      ${pastSeasonsPanel(mine, now)}`;
  });
  // (a match just marked has other buttons in its row: the focus goes to the first of them)
  refocus(page, marked);
  marked = null;
}

/** The win rate over a season after each match, with 50% marked; `span` is the time it covers. */
function pvpWinRateChart(series, span) {
  if (series.length < 2) return '<p class="muted small">The chart needs at least two matches.</p>';
  const t0 = span.start, t1 = span.end;
  const size = seasonFrame(150, `Win rate over the season: ${Math.round(series.at(-1).rate * 100)}% after ${
    plural(series.at(-1).wins + series.at(-1).losses, 'match', 'matches')}`, t0, t1);
  const { W, H, pad } = size;
  const x = timeScale(size, t0, t1);
  const y = (r) => 8 + (1 - r) * (H - 16);
  const marks = labelRows([1, 0, 0.5].map((r) => ({ value: r, y: y(r) })), LABEL_GAP);
  const dots = series.map((p) => chartDot({ cx: x(p.t).toFixed(1), cy: y(p.rate).toFixed(1), r: 3.5, cls: 'win',
    title: `${when(p.t)}: ${Math.round(p.rate * 100)}% after ${plural(p.wins + p.losses, 'match', 'matches')}` })).join('');
  return chartFrame(size, `<line x1="${pad}" x2="${W}" y1="${y(0.5).toFixed(1)}" y2="${y(0.5).toFixed(1)}" class="floor"/>
    ${marks.map((m) => yLabel(pad, m.y.toFixed(1), `${m.value * 100}%`)).join('')}
    ${linePath(series.map((p) => [x(p.t), y(p.rate)]), 'var(--gold-1)')}
    ${dots}`);
}

export function bindPvp() {
  // Win or Loss for an unexplained change; Undo sends an empty result, which clears it.
  $('#tab-pvp').addEventListener('click', async (e) => {
    // the win rate's modifier filter
    const mod = e.target.closest('[data-pvp-modifier]');
    const clear = e.target.closest('[data-pvp-modifier-clear]');
    if (mod || clear) {
      const id = mod?.dataset.pvpModifier;
      const ofPast = (mod || clear).dataset.pvpScope === 'past' && past;
      const cur = new Set(ofPast ? past.mods || [] : chosenMods);
      if (!id) cur.clear(); else if (cur.has(id)) cur.delete(id); else cur.add(id);
      // (a past season's picks stay with it; only this season's are kept for the next visit)
      if (ofPast) past.mods = [...cur];
      else {
        chosenMods = [...cur];
        store.set('pvpMods', chosenMods);
      }
      renderPvp();
      return;
    }
    // a past season opened, or closed again
    const pick = e.target.closest('[data-pvp-past]');
    if (pick && state?.account) {
      await openPast(pick.dataset.pvpPast);
      return;
    }
    const b = e.target.closest('[data-pvp-result]');
    if (!b || !state?.account) return;
    b.disabled = true;
    // (the tab drawn once the result is saved gives the focus to the match's row)
    marked = { selector: `button[data-pvp-result][data-entry="${CSS.escape(b.dataset.entry)}"]` };
    try {
      await save('/api/pvp/result', { account: state.account, id: b.dataset.entry, result: b.dataset.pvpResult || null });
      // (a match of a past season: its readings are asked for again, as the state holds only the save's season)
      if (past?.log.some((x) => x.id === b.dataset.entry)) await openPast(past.season);
    } catch (err) {
      b.disabled = false; // (nothing changed, so nothing is drawn anew: it can be tried again)
      alertDialog(err.message, { title: 'Not saved' });
    }
    // the tab drawn after the save has used it by now; on another tab it is not kept for a later visit
    setTimeout(() => { marked = null; });
  });
}
