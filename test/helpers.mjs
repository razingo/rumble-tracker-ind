// Shared test helpers: hand-built save values (written with lib/protobuf.js and the writers below that only tests
// need), and a tracker context in a temporary folder with small made-up game tables (tests don't need the real game
// data).
import http from 'node:http';
import net from 'node:net';
import { after } from 'node:test';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { mkdtempSync, realpathSync, mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, rmSync } from 'node:fs';
import { createContext } from '../server/context.mjs';
import { createTables } from '../server/tables.mjs';
import { createTrackerUpdate } from '../server/update/tracker-update.mjs';
import { loadUserData } from '../server/userdata.mjs';
import { int, embedded, concat, varint } from '../web/scripts/lib/protobuf.js';

/** The repository's folder, and a path in it (from this file's place, not the folder a test runs from). */
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const own = (...rel) => path.join(ROOT, ...rel);
/** The app's desktop folder, and whether the tests run on Windows (the PowerShell tests are skipped elsewhere). */
export const DESKTOP = own('desktop');
export const windows = process.platform === 'win32';

/** A port nothing listens on. */
export const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => {
    const { port } = s.address();
    s.close(() => resolve(port));
  });
});

/**
 * Waits for something done in the background: asks `fn` every `every` ms until it is true, at most `tries` times, and
 * resolves to that answer. When it never comes true the test fails, saying what it waited for, so a wait is a check
 * of its own: a test can't pass for a thing that never happened.
 */
export async function until(fn, { tries = 300, every = 10 } = {}) {
  let ok = await fn();
  for (let i = 1; i < tries && !ok; i++) {
    await new Promise((r) => setTimeout(r, every));
    ok = await fn();
  }
  if (!ok) throw new Error(`Waited ${tries * every} ms, and this never came true: ${String(fn).replace(/\s+/g, ' ')}`);
  return ok;
}

// Save writers only the tests use (the app reads saves and writes only army codes, which need int and embedded).
const eightBytes = (fn, set) => {
  const b = new Uint8Array(8);
  set(new DataView(b.buffer));
  return concat(varint((fn << 3) | 1), b);
};
/** A fixed64 field. */
export const fixed64 = (fn, n) => eightBytes(fn, (v) => v.setBigUint64(0, BigInt(n), true));
/** A double field. */
export const double = (fn, n) => eightBytes(fn, (v) => v.setFloat64(0, n, true));
/** A text field. */
export const string = (fn, s) => embedded(fn, new TextEncoder().encode(s));

export const id = (fn, a, b) => embedded(fn, fixed64(1, a), fixed64(2, b));
export const hexId = (a, b) => a.toString(16).padStart(16, '0') + b.toString(16).padStart(16, '0');

/** A MiniProgressionManagerState value: units [{ a, b, level, xp, xpNeeded, xpLevel, rarity, stars }]. */
export const unitsValue = (units) => Buffer.concat(units.map((u) => embedded(1,
  id(1, u.a, u.b), int(2, u.level ?? 1), int(3, u.xp ?? 0), int(6, u.xpNeeded ?? 10), int(7, u.xpLevel ?? 1),
  int(8, 0), int(10, u.stars ?? 0), embedded(9, int(1, u.talents ?? 0), int(2, u.rarity ?? 0)))));
/** A currencies value: [{ a, b, balance, lifetime }]. */
export const currenciesValue = (list) => Buffer.concat(list.flatMap((c) =>
  [embedded(1, id(1, c.a, c.b), int(2, c.balance)), embedded(4, id(1, c.a, c.b), int(2, c.lifetime ?? c.balance))]));
/** A PvpPlayerRankState value. */
export const pvpValue = ({ season = [1, 2], honor, vp }) => Buffer.concat([embedded(2, fixed64(1, season[0]),
  fixed64(2, season[1])), embedded(3, int(1, honor), int(2, honor)), embedded(4, int(1, vp))]);

/**
 * The made-up game rules (rules.json) every test uses: the server's tests through testContext, the page's through
 * setTables. A field added to rules.json is added here once.
 */
export const RULES = {
  rarities: [{ name: 'Common' }, { name: 'Rare' }, { name: 'Epic' }],
  rarityUpgrade: [{ stars: 5, arcEnergy: 100 }, { stars: 10, arcEnergy: 300, core: 'epicCore' }],
  talentSlotsByRarity: [1, 2, 3],
  xpToNext: { 1: 10, 2: 20, 3: 40 }, maxXpLevel: 4,
  currencyIds: { gold: hexId(1, 2), arcEnergy: 'arc', epicCore: 'core' },
  armySlots: { count: 7, leaderSlot: 0, boostSlot: 6, diamondValorCost: 50,
    tiers: [{ bonus: 0 }, { bonus: 1 }, { bonus: 2 }, { bonus: 3 }] },
};
export const MINIS = [{ slug: 'kobold-miner', name: 'Kobold Miner' }, { slug: 'footmen', name: 'Footmen' }];
export const PVP = { victoryPoints: { base: 80, win: 2, loss: 1 } };

/**
 * A new temporary folder for a test: { dir, at(...rel), file(rel, text), read(...rel), has(...rel), files(rel),
 * cleanup() }.
 * `file` writes a file (and the folders it is in) and returns its path; `files` lists the files under `rel` (a
 * folder, with its slash, or '' for all) by their path from the temporary folder, with / between folders, in order.
 * The folder is named by its full name: where Windows gives the temporary folder in its short form, a program asked
 * about a path names the long one.
 */
export function scratchDir(prefix = 'rt-test-') {
  const dir = realpathSync.native(mkdtempSync(path.join(os.tmpdir(), prefix)));
  const at = (...rel) => path.join(dir, ...rel);
  const file = (rel, text = 'x') => {
    mkdirSync(path.dirname(at(rel)), { recursive: true });
    writeFileSync(at(rel), text);
    return at(rel);
  };
  const files = (rel = '') => (existsSync(at(rel)) ? readdirSync(at(rel), { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile()).map((e) => path.relative(dir, path.join(e.parentPath, e.name)).split(path.sep).join('/')).sort() : []);
  return { dir, at, file, files, read: (...rel) => readFileSync(at(...rel), 'utf8'), has: (...rel) => existsSync(at(...rel)),
    // (Windows lets go of a program's file a moment after the program ended)
    cleanup: () => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) };
}

/** The test account's id as the save names it (every test that needs one takes it from here; a few make their own). */
export const ACC = hexId(1, 1);
/** A time as the tracker's files write it. */
export const iso = (t) => new Date(t).toISOString();

/**
 * Timers that don't keep the test running (a page's own timers are left to run out): replaces setTimeout and
 * setInterval for what the page starts. Returns the function that puts the real ones back.
 */
export function quietTimers() {
  const { setTimeout: realTimeout, setInterval: realInterval } = globalThis;
  globalThis.setTimeout = (...args) => { const t = realTimeout(...args); t.unref?.(); return t; };
  globalThis.setInterval = () => 0;
  return () => Object.assign(globalThis, { setTimeout: realTimeout, setInterval: realInterval });
}

/** A click on an element of a fakePage, as a user's. */
export const click = (el) => el.dispatchEvent(new el.ownerDocument.defaultView.MouseEvent('click', { bubbles: true }));

/**
 * A page for the page's code to run in (jsdom's), made the global window and document as a browser has them, with
 * what else of the window the page's modules use. Resolves to the window. (jsdom is loaded only by the tests that ask
 * for a page.) jsdom has no layout: the window's scroll is stood in.
 */
export async function fakePage(html = '<!doctype html><body></body>', url = 'http://localhost:8765/') {
  const { JSDOM } = await import('jsdom');
  const { window } = new JSDOM(html, { url });
  for (const name of ['window', 'document', 'location', 'history', 'navigator', 'localStorage', 'CSS', 'Event', 'KeyboardEvent']) {
    Object.defineProperty(globalThis, name, { value: window[name], configurable: true, writable: true });
  }
  globalThis.addEventListener = window.addEventListener.bind(window);
  window.scrollTo = (x, y) => { window.scrollX = x; window.scrollY = y; };
  // (jsdom has no dialogs: they only need to open and close, and say so as a browser's do)
  window.HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
  window.HTMLDialogElement.prototype.close = function close(value) {
    if (value !== undefined) this.returnValue = value;
    this.open = false;
    this.dispatchEvent(new window.Event('close'));
  };
  // (closed with the file's tests, so no timer or listener of the page outlives them)
  after(() => window.close());
  return window;
}

/** The page as the tracker serves it: fakePage on the real web/index.html, at the tab `hash` is (none: the start). */
export const realPage = (hash = '#collection') => fakePage(readFileSync(own('web', 'index.html'), 'utf8'), `http://localhost:8765/${hash}`);

/** A server on a port of its own that answers every request with `answer(req, res)`. Resolves to { port, close }. */
export function serve(answer) {
  return new Promise((resolve) => {
    const server = http.createServer(answer);
    server.listen(0, '127.0.0.1', () => resolve({ port: server.address().port,
      close: () => new Promise((done) => { server.close(done); server.closeAllConnections(); }) }));
  });
}

/**
 * Stands in for fetch until the file's tests are done, when the real one comes back (or until the test `owner` is over,
 * when it is given). `answer(url, options)` resolves to the JSON the page is given, or to a whole Response. Returns the
 * requests, as { url, options }, in the order they were made. With `owner` false the real one is never put back, for a
 * page whose timers still ask after the tests.
 */
export function mockFetch(answer, owner = { after }) {
  const real = globalThis.fetch, asked = [];
  globalThis.fetch = async (url, options) => {
    asked.push({ url: String(url), options });
    const got = await answer(String(url), options);
    return got instanceof Response ? got : new Response(JSON.stringify(got ?? {}), { status: 200 });
  };
  // (the real one is put back when the test, or the file, is over)
  if (owner) owner.after(() => { globalThis.fetch = real; });
  return asked;
}

/** A small UnityFS bundle: its table uncompressed, one block (`type` 0 plain, 2 LZ4), one file of `size` at 0. */
export function bundle({ data, u = data.length, type = 0, size = u, blocks = 1, nodes = 1 }) {
  const be32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };
  const be16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16BE(n); return b; };
  const be64 = (n) => { const b = Buffer.alloc(8); b.writeBigInt64BE(BigInt(n)); return b; };
  const info = Buffer.concat([Buffer.alloc(16), be32(blocks), be32(u), be32(data.length), be16(type), be32(nodes),
    be64(0), be64(size), be32(4), Buffer.from('CAB-test\0', 'latin1')]);
  return Buffer.concat([Buffer.from('UnityFS\0', 'latin1'), be32(6), Buffer.from('5.x.x\0', 'latin1'),
    Buffer.from('2022.3\0', 'latin1'), be64(0), be32(info.length), be32(info.length), be32(0), info, data]);
}

/** A folder that looks like the game's: it has the folder the game's files are in. */
export async function fakeGame(dir) {
  const game = path.join(dir, 'Warcraft Rumble');
  await mkdir(path.join(game, 'Data', 'StreamingAssets', 'Bundles'), { recursive: true });
  await writeFile(path.join(game, 'WarcraftRumble.exe'), 'x');
  await writeFile(path.join(game, '.build.info'), 'Branch!STRING:0|Active!DEC:1|Version!STRING:0\nus|1|1.0.0.1\n');
  return game;
}

/**
 * A context in a new temporary folder, with tables and user data loaded. `files` are extra files to create first, as
 * { 'names.json': {...} } in the data folder. Returns { ctx, dir, cleanup() }.
 */
export async function testContext({ files = {}, standalone = false } = {}) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'rumble-ctx-'));
  const root = path.join(dir, 'app'), data = path.join(dir, 'data');
  const gd = path.join(root, 'gamedata');
  await mkdir(gd, { recursive: true });
  await mkdir(path.join(data, 'state'), { recursive: true });
  await mkdir(path.join(root, 'web'), { recursive: true });
  const tables = { 'rules.json': RULES, 'minis.json': { minis: MINIS }, 'pvp.json': PVP,
    'unit_ids.json': { units: { [hexId(0xa, 0xb)]: 'kobold-miner' } },
    'gamedata.json': { gameBuild: '1.0.0.1', dataVersion: '2026-01-01T00:00:00.000Z' } };
  for (const [name, value] of Object.entries(tables)) await writeFile(path.join(gd, name), JSON.stringify(value));
  await writeFile(path.join(root, 'web', 'index.html'), '<!doctype html><title>t</title>');
  for (const [name, value] of Object.entries(files)) await writeFile(path.join(data, name),
    typeof value === 'string' ? value : JSON.stringify(value));
  const ctx = createContext({ root, data, standalone, appVersion: '1.0.0' });
  ctx.tables = createTables(ctx.paths);
  await ctx.tables.load();
  ctx.user = await loadUserData(ctx);
  ctx.appUpdate = createTrackerUpdate(ctx);
  return { ctx, dir, cleanup: () => rm(dir, { recursive: true, force: true }) };
}
