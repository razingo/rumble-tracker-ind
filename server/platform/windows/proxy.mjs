// The proxy set in Windows' own Internet settings, for the app update (server/update/proxy.mjs).
import { execFile } from 'node:child_process';
import { REG } from './system.mjs';

/**
 * The proxy of Windows' Internet settings, as { enabled, server, bypass }, from HKCU's Internet Settings key
 * (update/proxy.mjs reads it). Rejects when the key can't be read.
 */
export function internetProxy() {
  const KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';
  return new Promise((resolve, reject) => {
    execFile(REG, ['query', KEY], { windowsHide: true, timeout: 10_000 }, (err, out) => {
      if (err) return reject(err);
      resolve(internetSettingsOf(String(out)));
    });
  });
}

/** reg query's lines of the Internet Settings key, read: { enabled, server, bypass }. */
export function internetSettingsOf(out) {
  const value = (name) => new RegExp(`^\\s*${name}\\s+REG_\\w+\\s+(.*?)\\s*$`, 'mi').exec(out)?.[1] ?? '';
  return { enabled: /^0x0*1$/i.test(value('ProxyEnable')), server: value('ProxyServer'), bypass: value('ProxyOverride') };
}
