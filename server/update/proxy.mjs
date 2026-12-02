// The proxy the update check and download go through, on a PC that reaches the web only through one. The usual
// variables come first (HTTPS_PROXY, HTTP_PROXY and NO_PROXY, in either case); without them, the proxy server set in
// Windows' own Internet settings, when it is a fixed address. An automatic set-up script (a PAC file) is not followed.
import http from 'node:http';
import { platform } from '../platform/index.mjs';

/** The proxy the variables in `env` name, as { HTTP_PROXY, HTTPS_PROXY, NO_PROXY }, or null when they name none. */
export function proxyFromEnv(env) {
  const get = (name) => env[name] || env[name.toLowerCase()] || '';
  const https = get('HTTPS_PROXY'), plain = get('HTTP_PROXY');
  if (!https && !plain) return null;
  return { HTTP_PROXY: plain || https, HTTPS_PROXY: https || plain, NO_PROXY: get('NO_PROXY') };
}

/**
 * The proxy of Windows' Internet settings ({ enabled, server, bypass }, as platform.internetProxy() reads them), in
 * the same shape, or null. `server` is host:port for everything, or a list such as http=h:p;https=h2:p2; `bypass` the
 * addresses that go direct (<local> is this PC's own).
 */
export function proxyFromWindows(settings) {
  if (!settings?.enabled || !settings.server) return null;
  const parts = String(settings.server).split(';').map((p) => p.trim()).filter(Boolean);
  const named = Object.fromEntries(parts.filter((p) => p.includes('=')).map((p) => p.split('=').map((s) => s.trim())));
  const all = parts.find((p) => !p.includes('='));
  const url = (hostPort) => (hostPort ? (/^\w+:\/\//.test(hostPort) ? hostPort : `http://${hostPort}`) : '');
  const https = url(named.https || all || named.http), plain = url(named.http || all || named.https);
  if (!https && !plain) return null;
  const bypass = String(settings.bypass || '').split(';').map((b) => b.trim()).filter(Boolean)
    .map((b) => (b === '<local>' ? 'localhost,127.0.0.1,::1' : b.replace(/^\*\./, '.')));
  return { HTTP_PROXY: plain, HTTPS_PROXY: https, NO_PROXY: bypass.join(',') };
}

/** The proxy's host, for the log (never the user name or password a proxy address may hold). */
export const proxyHost = (proxy) => {
  try {
    return new URL(proxy.HTTPS_PROXY || proxy.HTTP_PROXY).host;
  } catch {
    return 'an address that does not parse';
  }
};

/**
 * Sets the proxy for every request of the tracker (Node's fetch and http), once, before the first check. Resolves to
 * the proxy used, or null. `set` is Node's setGlobalProxyFromEnv (not there before Node 24: then nothing is set).
 */
export async function useProxy({ env = process.env, readWindows = platform.internetProxy, set = http.setGlobalProxyFromEnv,
  say = console.log } = {}) {
  let proxy = proxyFromEnv(env);
  if (!proxy && readWindows) {
    try {
      proxy = proxyFromWindows(await readWindows());
    } catch {
      proxy = null; // (Windows' settings could not be read: the check goes direct)
    }
  }
  if (!proxy || typeof set !== 'function') return null;
  set(proxy);
  say(`The update check goes through the proxy at ${proxyHost(proxy)}`);
  return proxy;
}
