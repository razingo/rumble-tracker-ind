// The HTTP server on 127.0.0.1 serves the page (web/), the game data (/static/) and the API. Only the tracker's own
// page may use it: that, the look and the fonts are what every stage of the server answers (basics.mjs).
import http from 'node:http';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { requestPath } from '../guard.mjs';
import { createBasics, send, serveFile, withTimeLimits } from './basics.mjs';
import { createRoutes } from './routes.mjs';
import { TABLE_FILES } from '../tables.mjs';

// What the page is told when something went wrong in the tracker
export const FAILED = 'The tracker couldn\'t do that. Try again; if it keeps happening, Report a problem has the details.';
// and once it has begun to stop (server/lifecycle.mjs), when it would have changed something
export const CLOSING = 'The tracker is closing, so this was not saved. Start RumbleTracker.exe again, then try again.';
// What is still done while it stops: the page's error reports and Quit (the window's request is in basics.mjs)
const WHILE_STOPPING = new Set(['/api/client-error', '/api/quit']);

/** `deps` are passed to the routes (routes.mjs). Returns the http.Server, not listening yet. */
export function createHttpServer(ctx, deps) {
  const basics = createBasics(ctx, { showWindow: deps.showWindow });
  const { PUBLIC, STATIC, GAMEDATA } = ctx.paths;

  const routes = createRoutes(ctx, deps);

  return withTimeLimits(http.createServer(async (req, res) => {
    try {
      // The address is checked before anything else reads it: one that does not parse is refused here and never
      // reaches the problem list, as any website can send one to this PC.
      const p = requestPath(req.url);
      if (p === null) return send(res, 400, { error: 'The address is not valid.' });
      if (await basics(req, res, p)) return undefined;
      if (ctx.stopping && req.method !== 'GET' && !WHILE_STOPPING.has(p)) return send(res, 503, { error: CLOSING });
      const url = new URL(req.url, 'http://localhost'); // (it parses: requestPath read it the same way)
      const route = routes.get(`${req.method} ${p}`);
      if (route) {
        const [status, body, headers] = await route(req, url);
        return send(res, status, body, headers);
      }
      if (p.startsWith('/api/')) return send(res, 404, { error: 'The tracker has no such address.' });
      if (req.method !== 'GET') return send(res, 405, { error: 'The tracker doesn\'t accept this kind of request here.' });
      if (p.startsWith('/static/')) {
        // What the tracker read from the game comes first, then what npm run build-gamedata left in gamedata/. A table
        // comes from the folder the tracker's own tables come from (server/tables.mjs), a picture from either.
        const rel = p.slice('/static'.length);
        if (TABLE_FILES.has(rel.slice(1))) {
          const file = await ctx.tables.tablePath(rel.slice(1));
          return serveFile(req, res, path.dirname(file), `/${path.basename(file)}`);
        }
        const read = path.resolve(GAMEDATA, `.${rel}`);
        if (read.startsWith(GAMEDATA + path.sep)) {
          try {
            await stat(read);
            return serveFile(req, res, GAMEDATA, rel);
          } catch {
            // not there
          }
        }
        return serveFile(req, res, STATIC, rel);
      }
      return serveFile(req, res, PUBLIC, p === '/' ? '/index.html' : p);
    } catch (e) {
      // A refusal with its reason (e.status under 500) says it as it is. Anything else went wrong in the tracker (a
      // file that couldn't be written, say): the page says so plainly, and the problem list has what happened.
      const failed = !e.status || e.status >= 500;
      if (failed) ctx.errorLog.add('server', `${req.method} ${req.url?.split('?')[0]}: ${e.message}`);
      send(res, e.status || 500, { error: failed ? FAILED : e.message });
    }
  }));
}
