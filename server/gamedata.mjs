// The tracker reads its game data from the Warcraft Rumble installed on this PC (tools/gamedata/build.mjs).
//   The first time, there is nothing to show yet: a page on the tracker's port has a bar that fills with each finished
//   step, and the tracker starts when it is done. What the player can fix is shown there and tried again every 15
//   seconds; when the game is not found, the page asks for its folder (game/folder.mjs).
//   Later, it is read again when the installed game is another version than the one it was read from. After a new
//   version of the tracker, only the steps that changed are run again, and the ones after them whose input came out
//   different. Either happens in the background, at low priority, while the tracker shows what it has; the new data
//   takes the old one's place once it is whole, and the open page loads it.
// A build goes into a folder beside the data and replaces it at the end, so a failed one leaves the data as it was.
import http from 'node:http';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { rm, cp, stat } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { ISSUES_REPO, briefError } from './report.mjs';
import { replaceFolder } from './store.mjs';
import { requestPath } from './guard.mjs';
import { createBasics } from './http/basics.mjs';
import { listFolders } from './folders.mjs';
import picker from '../desktop/picker.cjs';

const { WORDS } = picker; // (the words on a folder picker, the same on every one of the tracker's)
import { platform } from './platform/index.mjs';
import { givenGameFolder, setGameFolder } from './game/folder.mjs';
import { esc } from '../web/scripts/lib/format.js';
import { APP_NAME, SECOND, HOUR } from '../web/scripts/lib/constants.js';

const RETRY_MS = 15 * SECOND;
const AFTER_FAILURE_MS = HOUR; // a background read that failed is not tried again sooner
// What a failed read tells the player, where the reason is not one they can fix themselves: after a game patch, the
// game's files may be in a form this version of the tracker does not know yet. What went wrong is in the log: Report a
// problem can't be reached from the first start's page, so it says where. (The banner has its own words.)
const UNREAD = 'The game data could not be read. If this started with a game patch, a newer version of the tracker '
  + 'may be able to read it. The details are in tracker.log in the tracker\'s data folder.';

/**
 * The game data's part of the tracker: firstRead() before the tables are loaded, check() whenever a newer game may be
 * there. `builder` is tools/gamedata/build.mjs (given by tests; an app folder without it, as in tests, builds nothing);
 * `showWindow` brings the exe's window to the front (given by tests).
 * ctx.gameData tells the page what is going on: { canBuild, reading, forTracker, error }.
 */
export async function createGameData(ctx, { builder, showWindow } = {}) {
  const { paths, errorLog } = ctx;
  // (an app folder without the builder builds nothing; one whose builder fails to load says why, in the log)
  builder ??= await import(pathToFileURL(path.join(paths.ROOT, 'tools', 'gamedata', 'build.mjs')).href).catch((e) => {
    if (e?.code !== 'ERR_MODULE_NOT_FOUND' || !String(e.message).includes('build.mjs')) {
      console.log(`The game data builder could not be loaded: ${e?.message || e}`);
      errorLog.add('game data', `The game data builder could not be loaded: ${e?.message || e}`);
    }
    return null;
  });
  const out = paths.GAMEDATA, stage = `${out}-new`, work = path.join(paths.DATA, 'gamedata-build');
  const status = ctx.gameData;
  status.canBuild = !!builder;
  const findGame = async () => builder.findGame(await givenGameFolder(ctx));
  let failedAt = 0;

  /**
   * Reads the game data from `game` and puts it in place. `due` is 'all', or the steps to run again (stepsDue): those
   * are run on a copy of the data there is.
   */
  async function build(game, due = 'all', onStep) {
    await rm(stage, { recursive: true, force: true });
    if (due !== 'all' && await stat(path.join(out, 'gamedata.json')).catch(() => null)) await cp(out, stage, { recursive: true });
    else due = 'all';
    const r = await builder.buildGameData({ game, out: stage, work, due, log: console.log, onStep });
    await replaceFolder(stage, out);
    console.log(`Game data read for ${r.gameBuild} (${r.steps.length} steps)`);
    return r;
  }

  /** The first read, behind the loading page. Returns at once when there is game data, or nothing to build it with. */
  async function firstRead() {
    if (!builder || await ctx.tables.hasGameData()) return;
    // noGame: the game was not found, so the page asks for its folder; folderError: what was wrong with the one given
    const page = { done: 0, total: 0, label: '', error: null, noGame: false, folderError: '' };
    let game = await findGame();
    let retryNow = () => {}; // cuts the wait before the next try short
    const stepsText = () => (page.total
      ? `${page.done} of ${page.total} steps done${page.label ? ` · now: ${page.label}` : ''}` : 'Starting');
    const steps = () => esc(stepsText());
    // What the page shows now, apart from its progress: when it changes, the page loads itself again
    const kind = () => (page.error ? `error ${page.noGame ? 'no game' : ''}` : 'reading');
    // What every page here has around it. They look like the tracker's page (web/styles/style.css): its fonts, served
    // from its folder, and its colors, buttons and fields, in a panel with the steel frame the tracker's panels have.
    // The page with the bar asks for its progress each second and changes the bar and the line under it (FOLLOW),
    // and loads itself again when something else changed (an error, or the game not found).
    const frame = (inner, follow = false) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>${APP_NAME}</title><link rel="stylesheet" href="/fonts/fonts.css">
<link rel="stylesheet" href="/styles/look.css"></head>
<body data-state="${kind()}" style="margin:0;min-height:100vh;display:grid;place-items:center;background:var(--back);
  color:var(--ink);font:600 15px/1.5 var(--text)">
<main style="width:min(560px,90vw);padding:24px 28px;text-align:center;box-sizing:border-box;background:var(--panel-2);
  border:3px solid var(--steel);border-top-color:var(--steel-high);border-bottom-color:var(--steel-low);border-radius:16px;
  box-shadow:inset 0 0 0 2px var(--steel-in),0 3px 0 rgb(0 0 0 / 50%),0 16px 40px rgb(0 0 0 / 55%)"><h1 style="${DISPLAY};
  color:var(--gold-1);font-size:26px;letter-spacing:.3px;margin:0 0 12px">${APP_NAME}</h1>
${inner}</main>${follow ? `<script>${FOLLOW}</script>` : ''}</body></html>`;
    // (the page's one script: fixed text, so the page's policy allows it by its hash and no other)
    const FOLLOW = `(function(){var then=document.body.getAttribute('data-state');function look(){
fetch('/first-start.json',{cache:'no-store'}).then(function(r){return r.json()}).then(function(s){
if(s.state!==then){location.reload();return}
document.getElementById('bar').style.width=Math.max(s.pct,3)+'%';document.getElementById('steps').textContent=s.steps;
setTimeout(look,1000)}).catch(function(){location.reload()})}setTimeout(look,1000)})();`;
    const FOLLOW_HASH = `sha256-${createHash('sha256').update(FOLLOW).digest('base64')}`;
    const DISPLAY = 'font-family:var(--display);font-weight:400';
    const GOLD = 'linear-gradient(180deg,var(--gold-1),var(--gold-2) 55%,var(--gold-3))';
    const BUTTON = `${DISPLAY};font-size:var(--size-button);padding:6px 16px;border:2px solid var(--gold-edge);
  border-radius:10px;color:var(--on-gold);background:${GOLD};text-shadow:0 1px 0 rgb(255 240 200 / 70%);cursor:pointer;
  box-shadow:inset 0 2px 0 rgb(255 255 255 / 45%),0 3px 0 rgb(0 0 0 / 45%)`;
    const LINK = 'display:inline-block;padding:5px 14px;border:2px solid var(--line);border-radius:999px;'
      + 'background:var(--chip);color:var(--ink);text-decoration:none;font-size:14px';
    /**
     * The folders of this PC as a page of links, to find the game's folder without typing it: a click opens a folder,
     * and the button gives the open one as the game's (no script runs on these pages, so it is all links and a form).
     */
    const browse = async (dir) => {
      let at;
      let problem = '';
      try {
        at = await listFolders(dir, platform);
      } catch (e) {
        problem = e.message;
        at = await listFolders('', platform);
      }
      const to = (folder) => `/browse?dir=${encodeURIComponent(folder)}`;
      const row = 'display:block;padding:6px 12px;border-radius:6px;color:var(--ink);text-decoration:none';
      const list = at.folders.map((f) => `<a href="${to(f.path)}" style="${row}">${esc(f.name)}</a>`).join('')
        || `<p style="margin:8px 12px;opacity:.7">${esc(WORDS.empty)}</p>`;
      return frame(`<p style="margin:0 0 12px">Open the folder that holds WarcraftRumble.exe, then press ${esc(WORDS.use)}.</p>
${problem ? `<p style="color:var(--warn)">${esc(problem)}</p>` : ''}
${at.places.length ? `<p style="margin:0 0 8px;text-align:left;font-size:14px">${at.places.map((p) =>
    `<a href="${to(p.path)}" style="color:var(--accent);text-decoration:none;margin-right:14px">${esc(p.name)}</a>`).join('')}</p>` : ''}
<p style="margin:0 0 8px;text-align:left">${at.parent === null ? '' : `<a href="${to(at.parent)}"
  style="color:var(--accent);text-decoration:none">&uarr; ${esc(WORDS.up)}</a> &nbsp; `}<b>${esc(at.path || WORDS.disks)}</b></p>
<div style="height:260px;overflow:auto;text-align:left;padding:4px;border:1px solid var(--line);border-radius:8px;
  background:var(--list);scrollbar-color:var(--trim) var(--track)">${list}</div>
<form method="post" action="/game-folder" style="margin-top:16px"><input type="hidden" name="dir" value="${esc(at.path)}">
<button ${at.path ? '' : 'disabled'} style="${BUTTON}${at.path ? '' : ';opacity:.45'}">${esc(WORDS.use)}</button>
 &nbsp; <a href="/" style="${LINK}">Back</a></form>`);
    };
    const html = () => {
      const pct = page.total ? Math.round(page.done / page.total * 100) : 0;
      // (the page with the folder's field does not reload by itself, or what is being typed would be lost)
      const ask = page.noGame ? `<form method="post" action="/game-folder" style="margin-top:20px">
<p style="margin:0 0 8px">If it is installed, give its folder (the one that holds WarcraftRumble.exe):</p>
<input name="dir" required autofocus placeholder="D:\\Games\\Warcraft Rumble" style="width:100%;box-sizing:border-box;
  padding:6px 8px;border-radius:9px;border:2px solid var(--field-line);background:var(--field);color:var(--ink);font:inherit;
  box-shadow:inset 0 2px 4px rgb(0 0 0 / 45%)">
${page.folderError ? `<p style="color:var(--warn)">${esc(page.folderError)}</p>` : ''}
<p><button style="${BUTTON}">${esc(WORDS.use)}</button> &nbsp; <a href="/browse" style="${LINK}">Browse…</a>
 &nbsp; <a href="/" style="${LINK}">Look again</a></p></form>` : '';
      return frame(`${page.error ? `<p>${esc(page.error)}</p>${ask || '<p style="opacity:.7">Trying again every 15 seconds.</p>'}`
    : `<p>Reading the game data from your Warcraft Rumble install…</p>
<div style="height:16px;border-radius:8px;background:var(--field);border:1px solid var(--field-line);overflow:hidden">
<div id="bar" style="height:100%;width:max(${pct}%,3%);border-radius:8px;background:${GOLD};transition:width .8s"></div></div>
<p id="steps" style="opacity:.8">${steps()}</p>
<p style="opacity:.6;font-size:13px">This is only needed the first time and takes about a minute.</p>`}`, !page.noGame);
    };
    const PAGE = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
      'content-security-policy': `default-src 'none'; style-src 'unsafe-inline' 'self'; font-src 'self'; form-action 'self'; `
        + `script-src '${FOLLOW_HASH}'; connect-src 'self'` };
    // What every stage of the tracker's server answers comes first (http/basics.mjs): only this page's own address
    // may ask (a form of another site carries another Origin), the look and the fonts these pages use too, and
    // "show your window" when the exe is started a second time while the game data is read.
    const basics = createBasics(ctx, { showWindow });
    const boot = http.createServer(async (req, res) => {
      const p = requestPath(req.url);
      if (p === null) {
        res.writeHead(400);
        res.end();
        return;
      }
      if (await basics(req, res, p)) return;
      // the folder given on this page
      if (req.method === 'POST' && p === '/game-folder') {
        let body = '';
        req.on('data', (d) => { if (body.length < 4096) body += d; });
        req.on('end', async () => {
          try {
            game = await setGameFolder(ctx, new URLSearchParams(body).get('dir')) || await findGame();
            page.folderError = '';
            retryNow();
          } catch (e) {
            page.folderError = e.message;
          }
          res.writeHead(303, { location: '/' });
          res.end();
        });
        return;
      }
      // the folders to find the game's in, while the page asks for its folder
      if (req.method === 'GET' && p === '/browse' && page.noGame) {
        browse(new URL(req.url, 'http://localhost').searchParams.get('dir')).then((text) => {
          res.writeHead(200, PAGE);
          res.end(text);
        }, () => {
          res.writeHead(500);
          res.end();
        });
        return;
      }
      // the progress, for the page with the bar (FOLLOW)
      if (p === '/first-start.json') {
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        res.end(JSON.stringify({ state: kind(), pct: page.total ? Math.round(page.done / page.total * 100) : 0, steps: stepsText() }));
        return;
      }
      if (p === '/api/report') { // answers the launcher's "is it running" check
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        res.end(JSON.stringify({ repo: ISSUES_REPO, starting: true }));
        return;
      }
      res.writeHead(p === '/' ? 200 : 503, PAGE);
      res.end(html());
    });
    await new Promise((resolve, reject) => {
      boot.once('error', reject);
      boot.listen(ctx.port, '127.0.0.1', resolve);
    });
    console.log('First start: reading the game data from the game install');
    for (;;) {
      try {
        await build(game, 'all', (done, total, label) => Object.assign(page, { done, total, label }));
        break;
      } catch (e) {
        console.log(`Reading the game data failed: ${e.message}`);
        errorLog.add('game data', e.message);
        page.error = e instanceof builder.BuildError ? e.message : UNREAD;
        page.noGame = !!e.needsFolder;
        const wait = new AbortController();
        retryNow = () => wait.abort();
        await sleep(RETRY_MS, null, { signal: wait.signal }).catch(() => {});
        if (page.noGame) game = await findGame();
        Object.assign(page, { done: 0, total: 0, label: '', error: null, noGame: false });
      }
    }
    await new Promise((resolve) => {
      boot.close(resolve);
      boot.closeAllConnections();
    });
  }

  /**
   * Reads the game data again in the background when the installed game is another version than the data's, or the
   * steps a new version of the tracker changed. One at a time: a check asked for while one runs joins it. Resolves
   * once the check, and the read it started, are over.
   */
  let checking = null, again = false;
  function check({ retry = false } = {}) {
    if (retry) {
      failedAt = 0; // something changed that a failed read may have wanted (the game's folder)
      again = !!checking; // (a check that runs now looked before the change: another follows it)
    }
    checking ??= run().finally(() => {
      checking = null;
      if (again) {
        again = false;
        check();
      }
    });
    return checking;
  }
  async function run() {
    if (!builder || Date.now() - failedAt < AFTER_FAILURE_MS) return;
    const game = await findGame();
    let due;
    try {
      due = builder.stepsDue(game, ctx.tables.gameData);
    } catch (e) {
      // (the game's version file can't be read while a patch rewrites it: the next check looks again)
      console.log(`Game data: the game's version could not be read (${e.message})`);
      return;
    }
    if (!due.length) return;
    // (the same game as the data's: it is the tracker that changed, whether it reads some steps anew or all of them.
    // Where the game is not found, there is no version to read: the build below says what is wrong.)
    let version = null;
    try {
      version = builder.gameVersion(game);
    } catch {
      // no game here
    }
    const sameGame = version !== null && ctx.tables.gameData?.gameBuild === version;
    Object.assign(status, { reading: true, forTracker: sameGame, error: null });
    ctx.bump();
    console.log(!sameGame ? `Game data: reading it for the game's version ${version ?? '(not found)'}`
      : `Game data: this version of the tracker reads ${due === 'all' ? 'all of it' : due.join(', ')} anew`);
    try {
      await build(game, due);
      await ctx.tables.load();
    } catch (e) {
      failedAt = Date.now();
      status.error = e instanceof builder.BuildError ? e.message : briefError(e);
      console.log(`Reading the game data failed: ${e.message}`);
      errorLog.add('game data', e.message);
    }
    Object.assign(status, { reading: false, forTracker: false });
    ctx.bump();
  }

  /** Forgets data that could not be loaded, so firstRead() reads it anew. */
  const discard = () => rm(out, { recursive: true, force: true });

  /** The game's folder in use, or '' when the game is not found. */
  const gameFolder = async () => (builder ? await findGame() || '' : '');

  return { firstRead, check, discard, gameFolder };
}
