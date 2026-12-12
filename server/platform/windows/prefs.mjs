// Reads Warcraft Rumble's PlayerPrefs from the registry via reg.exe. Only the entries below are decoded;
// everything else in the key, including login tokens, is ignored and never stored.
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import net from 'node:net';
import { REG } from './system.mjs';
import { SECOND } from '../../../web/scripts/lib/constants.js';

const KEY = 'HKCU\\Software\\Blizzard Entertainment, Inc.\\Warcraft Rumble';
const WANTED = {
  units: /^MiniProgressionManagerState_v\d+_h\d+$/,
  currencies: /^VirtualCurrencyState_v\d+_h\d+$/,
  store: /^StoreState_v\d+_h\d+$/, // shop, running events, income bonuses
  profile: /^ProfileManagerState_v\d+_h\d+$/, // owned avatars
  commerce: /^CommerceState_v\d+_h\d+$/, // game build
  pvp: /^PvpPlayerRankState_v\d+_h\d+$/, // PvP season, honor, Victory Points
};
// "<account>_prod-actual_<entry>"=hex:0a,1b,... (REG_BINARY in a .reg file)
const REG_LINE = /^"([0-9a-f]{32})_prod-actual_([^"\\]+)"=hex:([0-9a-fA-F,]*)$/;

const DENIED = /denied/i; // (reg.exe's "Access is denied"; another language's wording is taken as a missing key)

/**
 * Whether reg.exe's failure means the game has never run on this PC: without the key it exits with code 1 before it
 * connects. Code 1 is also what it gives when it may not read the key, which is no empty tracker.
 */
export const keyMissing = (err, stderr, connections) => err.code === 1 && !connections && !DENIED.test(String(stderr));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Reads the key, retrying: reg.exe fails transiently when the game rewrites its save during the read. The tests give
 * another program in `reg` (with the arguments it takes before `export` in `regArgs`), a shorter `timeout` for a
 * read and a shorter wait between tries; the tracker uses the defaults.
 * @returns {Promise<Record<string, Record<string, Buffer>>>} per account prefix, the entries named in WANTED
 */
export async function readRumblePrefs(attempts = 4, { reg = REG, regArgs = [], timeout = 30 * SECOND, retryMs = 150 } = {}) {
  for (let i = 1; ; i++) {
    try {
      return await queryOnce({ reg, regArgs, timeout });
    } catch (e) {
      if (i >= attempts) throw e;
      await sleep(retryMs * i);
    }
  }
}

/**
 * One read via `reg export` into a named pipe. `reg query` takes ~6 s on this key (large CommerceState values);
 * export takes ~0.1 s. The pipe keeps the export, which includes login tokens, off the disk.
 */
function queryOnce({ reg, regArgs, timeout }) {
  return new Promise((resolve, reject) => {
    const pipe = `\\\\.\\pipe\\rumble-tracker-${process.pid}-${randomUUID()}`;
    // reg.exe opens the pipe twice (a check, then the export); the export is the connection with data
    const received = [];
    let connections = 0;
    let open = 0;
    let exited = null; // { err, stderr } once reg.exe has exited
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      server.close();
      fn(value);
    };
    const done = () => {
      if (settled || !exited || open > 0) return;
      const { err, stderr } = exited;
      if (err) {
        if (keyMissing(err, stderr, connections)) return finish(resolve, {});
        const detail = String(stderr || err.message).split(/\r?\n/).filter(Boolean).pop();
        return finish(reject, new Error(`Could not read the game's saved data (${detail}).`));
      }
      try {
        const data = received.reduce((a, b) => (b.length > a.length ? b : a), Buffer.alloc(0));
        finish(resolve, parse(data.toString('utf16le')));
      } catch (e) {
        // A value caught mid-write counts as a failed read.
        finish(reject, e);
      }
    };
    const server = net.createServer((socket) => {
      if (++connections > 4) return socket.destroy();
      open++;
      const chunks = [];
      socket.on('data', (c) => chunks.push(c));
      socket.on('close', () => {
        open--;
        received.push(Buffer.concat(chunks));
        done();
      });
      socket.on('error', () => {});
    });
    server.on('error', (e) => finish(reject, new Error(`Could not read the game's saved data (${e.message}).`)));
    const timer = setTimeout(() => finish(reject, new Error("Could not read the game's saved data (timed out).")), timeout);
    server.listen(pipe, () => {
      // (reg.exe is stopped a little before the read as a whole is given up)
      const options = { windowsHide: true, timeout: Math.round(timeout * 5 / 6) };
      execFile(reg, [...regArgs, 'export', KEY, pipe, '/y'], options, (err, stdout, stderr) => {
        exited = { err, stderr };
        done();
      });
    });
  });
}

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/**
 * Parses the REG_BINARY values of a .reg export. Where a game patch left an entry there in two versions (…_v6_… and
 * …_v7_…), the higher one is read; of two with the same version (…_v7_h1… and …_v7_h2…), the one named last. A value
 * that is not whole hex of base64 (caught mid-write) throws, which is a failed read. The result's `unmatched` (not
 * listed by Object.entries) names the accounts the save has entries of but none for the collection: a game patch
 * that renamed them.
 */
export function parse(text) {
  const result = {}, versions = {}, accounts = new Set();
  const named = [];
  for (const line of text.replace(/\\\r?\n\s*/g, '').split(/\r?\n/)) {
    const m = REG_LINE.exec(line);
    if (m) named.push(m);
  }
  // (by name, so which of two with one version is read doesn't depend on the order the export lists them in)
  const key = (m) => `${m[1]} ${m[2]}`;
  named.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  for (const [, account, entry, hexList] of named) {
    accounts.add(account);
    const hex = hexList.replace(/,/g, '');
    const kind = Object.keys(WANTED).find((k) => WANTED[k].test(entry));
    if (!kind) continue;
    const version = Number(/_v(\d+)_h\d+$/.exec(entry)[1]), seen = (versions[account] ??= {});
    if (version < (seen[kind] ?? 0)) continue;
    seen[kind] = version;
    if (hex.length % 2) throw new Error(`The save's ${kind} value is cut off.`);
    // The value is null-terminated base64 of a protobuf message.
    const b64 = Buffer.from(hex, 'hex').toString('latin1').replace(/\0+$/, '');
    if (b64.length % 4 || !BASE64.test(b64)) throw new Error(`The save's ${kind} value is not whole.`);
    (result[account] ??= {})[kind] = Buffer.from(b64, 'base64');
  }
  Object.defineProperty(result, 'unmatched', { value: [...accounts].filter((a) => !result[a]?.units) });
  return result;
}
