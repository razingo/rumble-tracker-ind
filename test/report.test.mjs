// Error reports and the error log (server/report.mjs): what is left out of them and how errors are worded.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clean, createErrorLog, briefError } from '../server/report.mjs';

test('reports leave out personal details', () => {
  const s = clean('mail me at someone@example.com, save 0123456789abcdef0123456789abcdef, token eyJhbGciOiJI.eyJzdWIiOiIx.sig');
  assert.ok(!s.includes('someone@example.com'));
  assert.ok(!s.includes('0123456789abcdef0123456789abcdef'));
  assert.ok(!s.includes('eyJhbGciOiJI'));
  assert.match(s, /<email>.*<id>.*<token>/);
});

test('the error log counts repeats and cleans messages', () => {
  const log = createErrorLog();
  log.add('scan', 'failed for a@b.co');
  log.add('scan', 'failed for a@b.co');
  const [e] = log.list();
  assert.equal(e.count, 2);
  assert.equal(e.message, 'failed for <email>');
  log.clear();
  assert.equal(log.list().length, 0);
});

test('one source that keeps failing does not push out the other errors', () => {
  const log = createErrorLog();
  log.add('data file', 'names.json was damaged');
  for (let i = 0; i < 100; i++) log.add('page', `failed ${i}`);
  const list = log.list();
  assert.equal(list.filter((e) => e.source === 'page').length, 10, 'the newest ten of the page');
  assert.equal(list.at(-1).message, 'failed 99');
  assert.ok(list.some((e) => e.source === 'data file'), 'the server\'s own error is still there');
});

test('a failed program\'s error is told with its reason, in one line', () => {
  const failed = new Error('extract_reward_icons.py failed:\nTraceback (most recent call last):\n  File "x.py", line 3\n'
    + 'ValueError: no such bundle\n');
  assert.equal(briefError(failed), 'extract_reward_icons.py failed: ValueError: no such bundle');
  assert.equal(briefError(new Error('The game is being updated.')), 'The game is being updated.');
  assert.equal(briefError(new Error('')), 'unknown error');
});

test('reports name no Windows user, and leave words that only look like one', () => {
  const me = { home: 'C:\\Users\\Data', userName: 'Data' };
  assert.equal(clean('Data folder: C:\\Users\\Data\\AppData\\Roaming, game data read', me),
    'Data folder: ~\\AppData\\Roaming, game data read');
  assert.equal(clean('reading D:/Games/data/Warcraft Rumble', me), 'reading D:/Games/<user>/Warcraft Rumble');
  assert.equal(clean('C:\\Users\\Data2\\x', me), 'C:\\Users\\Data2\\x');
});

// ---- the report's facts (server/report-facts.mjs) ----
import os from 'node:os';
import path from 'node:path';
import { diagnostics, summaryLine } from '../server/report.mjs';
import { pathKind, pcFacts, ago, localText, utcText, parseWebView2, startLine } from '../server/report-facts.mjs';
import { createContext } from '../server/context.mjs';

const HOME = 'C:\\Users\\Zoe Marsh';
const ME = { home: HOME, env: { TEMP: `${HOME}\\AppData\\Local\\Temp`, LOCALAPPDATA: `${HOME}\\AppData\\Local` } };

test('a place is told by its kind, never by its path', () => {
  const kind = (p) => pathKind(p, ME);
  assert.equal(kind('C:\\Users\\Zoe Marsh\\Downloads\\RumbleTracker.exe'), 'Downloads');
  assert.equal(kind('C:\\Users\\Zoe Marsh\\OneDrive\\Desktop\\RumbleTracker.exe'), 'OneDrive');
  assert.equal(kind('C:\\Users\\Zoe Marsh\\AppData\\Local\\Temp\\Temp1_RumbleTracker.zip\\RumbleTracker.exe'), 'inside a zip');
  assert.equal(kind('C:\\Users\\Zoe Marsh\\AppData\\Local\\Temp\\x\\RumbleTracker.exe'), 'temp');
  assert.equal(kind('C:\\Users\\Zoe Marsh\\Desktop\\a.exe'), 'Desktop');
  assert.equal(kind('C:\\Users\\Zoe Marsh\\Games\\a.exe'), 'your user folder');
  assert.equal(kind('C:\\Program Files\\Rumble\\a.exe'), 'Program Files');
  assert.equal(kind('\\\\server\\share\\a.exe'), 'a network share');
  assert.equal(kind('D:\\Games\\RumbleTracker\\RumbleTracker.exe'), 'another place');
  assert.equal(kind(''), 'unknown');
});

test('times are told with an offset and as a length ago, in any time zone', () => {
  const at = Date.parse('2026-12-12T13:03:22.456Z');
  assert.equal(localText(at, 60), '2026-12-12 14:03:22 (UTC+01:00)');
  assert.equal(localText(at, -330), '2026-12-12 07:33:22 (UTC-05:30)');
  assert.equal(localText(at, 0), '2026-12-12 13:03:22 (UTC+00:00)');
  assert.equal(utcText(at), '2026-12-12 13:03:22 UTC');
  assert.equal(ago(at - 4 * 60000, at), '4 min ago');
  assert.equal(ago(at - 30000, at), 'just now');
  assert.equal(ago(at - 3 * 3600000, at), '3 h ago');
  assert.equal(ago(at - 5 * 86400000, at), '5 days ago');
  assert.equal(parseWebView2('\n    pv    REG_SZ    120.0.2210.91\n'), '120.0.2210.91');
  assert.equal(parseWebView2('ERROR: The system was unable to find the specified registry key'), null);
});

test('the report has a summary, the time with its offset, the newest error first and says if it still happens', () => {
  const now = Date.parse('2026-12-12T13:00:00Z');
  const iso = (min) => new Date(now - min * 60000).toISOString();
  const errors = [
    { source: 'backup', message: 'old trouble', count: 1, first: iso(300), last: iso(300) },
    { source: 'reading the save', message: 'save locked', count: 3, first: iso(60), last: iso(4) },
  ];
  const scan = { lastScan: iso(2), lastError: 'Could not read' };
  const d = diagnostics({ appVersion: '0.8.0', errors, scan, now, offsetMin: 120, pc: ['Program: the standalone exe, in Downloads'] });
  const lines = d.about.split('\n');
  assert.equal(lines[0], 'Summary: 2 errors, newest 4 min ago, last read failed');
  assert.equal(lines[1], 'Report made: 2026-12-12 15:00:00 (UTC+02:00)');
  assert.ok(lines.includes('Program: the standalone exe, in Downloads'));
  assert.equal(d.errors[0],
    '- [reading the save] save locked (x3, first 2026-12-12 12:00:00 UTC, last 2026-12-12 12:56:00 UTC; still happening)');
  assert.match(d.errors[1], /^- \[backup\] old trouble \(2026-12-12 08:00:00 UTC; not seen since 5 h ago\)$/);
  assert.equal(summaryLine({ errors: [], scan: { lastScan: iso(2), lastError: null }, now }), 'no errors, last read ok 2 min ago');
});

test('a report names no Windows user and no full path', async () => {
  // a PC whose user is Zoe Marsh: the exe, the tracker's folder and the game are all in places that carry the name
  const root = path.join(os.tmpdir(), 'zoe-report-test');
  const ctx = createContext({ root, data: path.join(ME.home, 'OneDrive', 'RumbleTracker'), appVersion: '0.8.0' });
  ctx.errorLog.add('server', `failed in ${os.homedir()}\\Downloads\\RumbleTracker.exe`);
  const pc = await pcFacts(ctx, { home: ME.home, env: ME.env, exe: `${ME.home}\\Downloads\\RumbleTracker.exe`,
    gameFolder: 'D:\\Games\\Warcraft Rumble', webview2: '120.0.1', now: Date.now() });
  const d = diagnostics({ appVersion: '0.8.0', errors: ctx.errorLog.list(), pc, scan: ctx.scan, accounts: 1 });
  const text = `${d.about}\n${d.errors.join('\n')}`;
  assert.ok(!text.includes('Zoe') && !text.includes(os.homedir()), 'the home folder is in the report');
  const pcText = pc.join('\n');
  for (const secret of ['Zoe', 'Marsh', 'Users', 'C:\\', 'D:\\', 'Games']) assert.ok(!pcText.includes(secret), `"${secret}" in the facts`);
  assert.match(pcText, /standalone exe|run from source/);
  assert.match(pcText, /Tracker's folder: OneDrive/);
  assert.match(pcText, /Game: found, in another place, /);
  assert.match(pcText, /Settings not at their start: none/);
  assert.match(pcText, /Locale: \S+/);
});

test('the log gets the first sight of each distinct error, and the start line says where the exe is', () => {
  const lines = [];
  const log = createErrorLog({ log: (l) => lines.push(l) });
  log.add('page', 'x is undefined');
  log.add('page', 'x is undefined');
  log.add('backup', 'disk full');
  assert.deepEqual(lines, ['Error noted [page]: x is undefined', 'Error noted [backup]: disk full']);
  const line = startLine({ version: '0.8.0', exe: `${ME.home}\\Downloads\\RumbleTracker.exe`, standalone: true, gameFound: true,
    home: ME.home, env: ME.env });
  assert.match(line, /^Started: version 0\.8\.0, \S+ \S+ \S+, exe in Downloads, game found$/);
  assert.ok(!line.includes('Zoe'));
});
