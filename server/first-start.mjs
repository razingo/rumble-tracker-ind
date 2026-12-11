// The page the tracker shows on its own port the first time, while the game data is read (gamedata.mjs): a bar that
// fills with each finished step, or what the player can fix, or a way to give the game's folder. It looks like the
// tracker's page (web/styles/style.css). It has no script but its own fixed one, which the page's policy allows by
// its hash.
import http from 'node:http';
import { createHash } from 'node:crypto';
import { identity } from './report.mjs';
import { requestPath } from './guard.mjs';
import { createBasics, SECURITY_HEADERS, withTimeLimits } from './http/basics.mjs';
import { listFolders } from './folders.mjs';
import picker from '../desktop/picker.cjs';
import { platform } from './platform/index.mjs';
import { esc } from '../web/scripts/lib/format.js';
import { APP_NAME } from '../web/scripts/lib/constants.js';

const { WORDS } = picker; // (the words on a folder picker, the same on every one of the tracker's)

/**
 * The server of that page, not listening yet. `page` is what it shows and gamedata.mjs changes ({ done, total, label,
 * error, noGame, folderError, stopped }); onFolder(dir) takes a folder given on the page and throws what was wrong with
 * it; onRetry() is its Try again button, once the reads stopped by themselves, and onQuit() its Quit button, which
 * stops the tracker.
 */
export function createFirstStartPage(ctx, { page, showWindow, onFolder, onRetry = () => {}, onQuit = () => {} }) {
    const stepsText = () => (page.total
      ? `${page.done} of ${page.total} steps done${page.label ? ` · now: ${page.label}` : ''}` : 'Starting');
    const steps = () => esc(stepsText());
    // What the page shows now, apart from its progress: when it changes, the page loads itself again
    const kind = () => (page.error ? `error ${page.noGame ? 'no game' : page.stopped ? 'stopped' : ''}` : 'reading');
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
    // (the page's one script: fixed text, so the page's policy allows it by its hash and no other. A page without the
    // bar, one that says what went wrong, only waits for its state to change: it must not reload for the bar missing)
    const FOLLOW = `(function(){var then=document.body.getAttribute('data-state');function look(){
fetch('/first-start.json',{cache:'no-store'}).then(function(r){return r.json()}).then(function(s){
if(s.state!==then){location.reload();return}
var bar=document.getElementById('bar'),steps=document.getElementById('steps');
if(bar)bar.style.width=Math.max(s.pct,3)+'%';if(steps)steps.textContent=s.steps;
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
      const again = page.stopped ? `<form method="post" action="/retry" style="margin-top:16px">
<p style="opacity:.7">It did not work three times in a row, so the tracker stopped trying.</p>
<button style="${BUTTON}">Try again</button> &nbsp; <button formaction="/quit" style="${LINK};font:inherit;cursor:pointer"
  title="Stop the tracker">Quit</button></form>` : '<p style="opacity:.7">Trying again every 15 seconds.</p>';
      return frame(`${page.error ? `<p>${esc(page.error)}</p>${ask || again}`
    : `<p>Reading the game data from your Warcraft Rumble install…</p>
<div style="height:16px;border-radius:8px;background:var(--field);border:1px solid var(--field-line);overflow:hidden">
<div id="bar" style="height:100%;width:max(${pct}%,3%);border-radius:8px;background:${GOLD};transition:width .8s"></div></div>
<p id="steps" style="opacity:.8">${steps()}</p>
<p style="opacity:.6;font-size:13px">This is only needed the first time and takes about a minute.</p>`}`, !page.noGame);
    };
    // The tracker's own headers (http/basics.mjs), with a policy of its own: its one script is allowed by its hash.
    const PAGE = { ...SECURITY_HEADERS, 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store',
      'content-security-policy': `default-src 'none'; style-src 'unsafe-inline' 'self'; font-src 'self'; form-action 'self'; `
        + `script-src '${FOLLOW_HASH}'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'` };
    const JSON_HEAD = { ...SECURITY_HEADERS, 'content-type': 'application/json', 'cache-control': 'no-store' };
    // What every stage of the tracker's server answers comes first (http/basics.mjs): only this page's own address
    // may ask (a form of another site carries another Origin), the look and the fonts these pages use too, and
    // "show your window" when the exe is started a second time while the game data is read.
    const basics = createBasics(ctx, { showWindow });
    const boot = http.createServer(async (req, res) => {
      const p = requestPath(req.url);
      if (p === null) {
        res.writeHead(400, SECURITY_HEADERS);
        res.end();
        return;
      }
      if (await basics(req, res, p)) return;
      // the folder given on this page
      if (req.method === 'POST' && p === '/game-folder') {
        let body = '';
        req.on('data', (d) => { if (body.length < 4096) body += d; });
        req.on('error', () => res.destroy());
        req.on('aborted', () => res.destroy());
        req.on('end', async () => {
          try {
            await onFolder(new URLSearchParams(body).get('dir'));
            page.folderError = '';
          } catch (e) {
            page.folderError = e.message;
          }
          res.writeHead(303, { ...SECURITY_HEADERS, location: '/' });
          res.end();
        });
        return;
      }
      // Quit, once the reads stopped by themselves: the page says so, then the tracker stops
      if (req.method === 'POST' && p === '/quit' && page.stopped) {
        res.writeHead(200, PAGE);
        res.end(frame('<p>The tracker has stopped. You can close this window.</p>'));
        res.on('finish', () => setTimeout(onQuit, 200));
        return;
      }
      // Try again, once the reads stopped by themselves
      if (req.method === 'POST' && p === '/retry') {
        if (page.stopped) onRetry();
        res.writeHead(303, { ...SECURITY_HEADERS, location: '/' });
        res.end();
        return;
      }
      // the folders to find the game's in, while the page asks for its folder
      if (req.method === 'GET' && p === '/browse' && page.noGame) {
        browse(new URL(req.url, 'http://localhost').searchParams.get('dir')).then((text) => {
          res.writeHead(200, PAGE);
          res.end(text);
        }, () => {
          res.writeHead(500, SECURITY_HEADERS);
          res.end();
        });
        return;
      }
      // the progress, for the page with the bar (FOLLOW)
      if (p === '/first-start.json') {
        res.writeHead(200, JSON_HEAD);
        res.end(JSON.stringify({ state: kind(), pct: page.total ? Math.round(page.done / page.total * 100) : 0, steps: stepsText() }));
        return;
      }
      if (p === '/api/report') { // answers the launcher's "is it running" check
        res.writeHead(200, JSON_HEAD);
        res.end(JSON.stringify({ ...identity(ctx.appVersion), starting: true }));
        return;
      }
      res.writeHead(p === '/' ? 200 : 503, PAGE);
      res.end(html());
    });
  return withTimeLimits(boot);
}
