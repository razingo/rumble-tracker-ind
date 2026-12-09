// Only the tracker's own page may use the server. Other websites open in the same browser can reach localhost too, so
// requests are checked with headers that browsers set and pages can't forge. The Host must be this server's address,
// which stops DNS rebinding. An Origin, when sent, must be ours, and API calls and every post must come from the same
// site when the browser says where it comes from (a program that is not a browser can leave that out, which is what
// the key below is for). API writes must be JSON, which a form on another site can't send.
// In the exe the window is opened with a key made at each start, which becomes a cookie, and the API answers only a
// request that carries it: another program on the PC can send the headers above, but it does not have the key.
import path from 'node:path';
import { timingSafeEqual } from 'node:crypto';

/** The cookie that carries the key (one for each port, as cookies are shared by every port of an address). */
export const keyCookieName = (port) => `rt-key-${port}`;

const cookieOf = (req, name) => {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return v.join('=');
  }
  return '';
};
export const same = (a, b) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

// What may be asked without the key: the launcher's look at a port (is a tracker there, which then answers only its
// repository and version), and a second start asking the running one to show its window.
const OPEN = new Set(['GET /api/report', 'POST /api/show-window']);
// The refusal of a request without the key: the page tells it apart (its code, below), as its window lost its tracker
// when the tracker started again with another key.
export const NOT_THIS_WINDOW = 'The tracker only answers its own window.';

/**
 * Returns refusal(req, pathname): the reason a request is refused, or null if it is allowed. With a `key`, the API,
 * every post and the first-start page's folder list answer only requests that carry it as their cookie; `req.keyed`
 * says whether this one did (true when there is no key).
 */
export function createGuard(port, key = null) {
  const hosts = new Set([`localhost:${port}`, `127.0.0.1:${port}`, `[::1]:${port}`]);
  const origins = new Set([...hosts].map((h) => `http://${h}`));
  return function refusal(req, p) {
    if (!hosts.has(String(req.headers.host || '').toLowerCase())) return 'The tracker only answers requests for its own address.';
    const origin = req.headers.origin;
    // (a form of the tracker's own page is posted with Origin "null", as its pages send no referrer: the browser's
    // Sec-Fetch-Site, which no page can set, then says whether it is ours)
    const ownForm = origin === 'null' && req.headers['sec-fetch-site'] === 'same-origin';
    if (origin && !origins.has(origin) && !ownForm) return 'The tracker only answers its own page, not other websites.';
    const api = p.startsWith('/api/');
    // (the same for every call that changes something: also the form of the page shown while the game is not found)
    if (api || req.method !== 'GET') {
      const site = req.headers['sec-fetch-site'];
      if (site && site !== 'same-origin' && site !== 'none') return 'The tracker only answers its own page, not other websites.';
    }
    req.keyed = !key || same(cookieOf(req, keyCookieName(port)), key);
    if (!req.keyed && (api || req.method !== 'GET' || p === '/browse') && !OPEN.has(`${req.method} ${p}`)) {
      return NOT_THIS_WINDOW;
    }
    if (api) {
      const json = /^application\/json\b/i.test(req.headers['content-type'] || '');
      if (req.method !== 'GET' && !json) return 'The tracker only accepts JSON here.';
    }
    return null;
  };
}

/**
 * The decoded path of a request URL with its "." and ".." steps taken out, or null if it is malformed (a bad % escape).
 * Everything after this (the gates, the routes, the files) sees the same path.
 */
export function requestPath(rawUrl) {
  try {
    return path.posix.normalize(decodeURIComponent(new URL(rawUrl, 'http://localhost').pathname));
  } catch {
    return null;
  }
}
