// What the tracker's server answers whatever it is showing: the page once the game data is there (server.mjs), and
// the loading pages while the game data is read for the first time (../gamedata.mjs). Both are served on the same
// address, one after the other, and both go through here first:
//   - only the tracker's own page may ask (../guard.mjs)
//   - the look (the style sheet written from desktop/look.cjs) and the fonts
//   - in the exe, "show your window": the exe was started again, or a notification was clicked
// Also here: how a file and an answer in JSON are sent, with the headers every answer has.
import { readFile, lstat } from 'node:fs/promises';
import path from 'node:path';
import { createGuard, keyCookieName, same, NOT_THIS_WINDOW } from '../guard.mjs';
import { host } from '../host.mjs';
import look from '../../desktop/look.cjs';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};

// The content security policy allows only the page's own scripts (no inline scripts, handlers or eval), and
// connections and images only to this server. Inline style attributes are allowed, as the page sets colors with them.
export const SECURITY_HEADERS = {
  'content-security-policy': [
    "default-src 'self'", "script-src 'self'", "connect-src 'self'", "img-src 'self' data:",
    "style-src 'self' 'unsafe-inline'", "font-src 'self'",
    "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
  ].join('; '),
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
};

/**
 * The time limits of both of the tracker's servers (this one and the first-start page's): the headers of a request
 * must arrive within 30 seconds and the whole request within 60, so a connection that sends nothing is closed.
 */
export function withTimeLimits(server) {
  server.headersTimeout = 30_000;
  server.requestTimeout = 60_000;
  return server;
}

/** Answers with JSON (`body` as an object or already serialized) and any extra headers. */
// What kind of refusal an answer is, by its status, for an answer { error } that doesn't say: { error, code }.
const CODES = { 400: 'refused', 403: 'forbidden', 404: 'not_found', 405: 'not_allowed', 409: 'busy', 413: 'too_large',
  429: 'too_many', 500: 'failed', 503: 'unavailable' };

export function send(res, status, body, headers = {}) {
  res.writeHead(status, { ...SECURITY_HEADERS, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store',
    ...headers });
  const out = body && typeof body === 'object' && typeof body.error === 'string' && !body.code
    ? { ...body, code: CODES[status] || 'failed' } : body;
  res.end(typeof out === 'string' ? out : JSON.stringify(out));
}

/** Whether a path has a name Windows would read as another (a colon, or a dot or space at the end of a name). */
export const oddName = (rel) => rel.split(/[\\/]/).some((name) => name.includes(':') || /[. ]$/.test(name));

/**
 * Sends a file. Its size and the time it was last changed go along as its tag; a window that already has the file
 * with that tag asks with it, and is told the file is the same (304) without it being read or sent again.
 */
export async function serveFile(req, res, base, rel) {
  const file = path.resolve(base, `.${rel}`);
  if (!file.startsWith(base + path.sep)) return send(res, 403, { error: 'That file is outside the tracker\'s folders.' });
  // (Windows reads index.html::$DATA and index.html. as index.html: such names are no file of the tracker's)
  if (oddName(rel)) return send(res, 404, { error: 'The tracker has no such file.' });
  try {
    // only a plain file: not a folder, and not a link to somewhere else
    const info = await lstat(file);
    if (!info.isFile()) return send(res, 404, { error: 'The tracker has no such file.' });
    const { size, mtimeMs } = info;
    const etag = `"${size.toString(36)}-${Math.round(mtimeMs).toString(36)}"`;
    const head = { ...SECURITY_HEADERS, 'content-type': TYPES[path.extname(file)] || 'application/octet-stream',
      'cache-control': 'no-cache', etag };
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, head);
      return res.end();
    }
    const body = await readFile(file);
    res.writeHead(200, head);
    res.end(body);
  } catch (err) {
    // (only a file that is not there is "no such file": one that is locked or unreadable says so)
    if (['ENOENT', 'ENOTDIR', 'EISDIR'].includes(err?.code)) return send(res, 404, { error: 'The tracker has no such file.' });
    send(res, 500, { error: 'The tracker could not read that file. Another program may be using it.' });
  }
}

/** The JSON a request carries, or {} when it carries none that can be read (only a small one is read). */
async function askedFor(req) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 1024) return {};
  }
  try {
    const got = JSON.parse(body);
    return got && typeof got === 'object' ? got : {};
  } catch {
    return {};
  }
}

/**
 * Returns basics(req, res, p), which answers what every stage of the server answers and resolves to whether it did
 * (`p` is the request's path). `showWindow` is what brings the exe's window to the front.
 */
export function createBasics(ctx, { showWindow = () => host.showWindow() } = {}) {
  // (made again when the port changes: the exe moves to another port when its first one was taken, server/listen.mjs)
  let guard = null;
  const refusal = (req, p) => {
    if (guard?.port !== ctx.port) guard = { port: ctx.port, refusal: createGuard(ctx.port, ctx.key) };
    return guard.refusal(req, p);
  };
  return async function basics(req, res, p) {
    const refused = refusal(req, p);
    if (refused) {
      send(res, 403, { error: refused, ...(refused === NOT_THIS_WINDOW ? { code: 'not_this_window' } : {}) });
      return true;
    }
    // The window's first request carries the key in its address: it is kept as a cookie, and the address is cleaned.
    if (ctx.key && req.method === 'GET' && !p.startsWith('/api/')) {
      const url = new URL(req.url, 'http://localhost');
      if (same(url.searchParams.get('k') || '', ctx.key)) {
        // (to a path on this server, never to another host: a path that starts with two slashes, or a slash and a
        // backslash, names one. The path is written encoded, as a header holds only plain characters.)
        res.writeHead(302, { ...SECURITY_HEADERS, location: `/${encodeURI(p.replace(/^[\\/]+/, ''))}`,
          'cache-control': 'no-store',
          'set-cookie': `${keyCookieName(ctx.port)}=${ctx.key}; Path=/; HttpOnly; SameSite=Strict` });
        res.end();
        return true;
      }
    }
    if (req.method === 'GET' && p === '/styles/look.css') {
      res.writeHead(200, { ...SECURITY_HEADERS, 'content-type': TYPES['.css'], 'cache-control': 'no-cache' });
      res.end(look.lookCss());
      return true;
    }
    if (req.method === 'GET' && p.startsWith('/fonts/')) {
      await serveFile(req, res, ctx.paths.PUBLIC, p);
      return true;
    }
    if (req.method === 'POST' && p === '/api/show-window' && ctx.standalone) {
      // (a tracker that is closing shows nothing: the start that asked waits for it to end, desktop/launcher/run.cjs)
      if (ctx.stopping) {
        send(res, 200, { stopping: true });
        return true;
      }
      host.requestTab((await askedFor(req)).tab);
      showWindow();
      send(res, 200, { ok: true });
      return true;
    }
    return false;
  };
}
