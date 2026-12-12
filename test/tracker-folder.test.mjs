// The tracker's folder: finding it at a start, which is the launcher's talk with the user about where the files are
// and the move (locate in desktop/launcher/folder.cjs), run here in a temporary folder with real files and with the
// pop-ups answered by the test; and what Settings checks before it notes a move (server/storage.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import launcher from '../desktop/launcher/folder.cjs';
import { noteMove } from '../server/storage.mjs';
import { restoreBackup, writeDailyBackup, listDailyBackups } from '../server/backup.mjs';
import { scratchDir, DESKTOP } from './helpers.mjs';

/** A temporary folder that stands for the disk: `roaming` and `local` in it are the two places Windows gives. */
function scratch() {
  const s = scratchDir('rt-storage-');
  const noteFile = s.at('roaming', 'RumbleTracker', 'location.json');
  return { ...s, noteFile,
    note: () => JSON.parse(fs.readFileSync(noteFile, 'utf8')),
    setNote: (note) => s.file('roaming/RumbleTracker/location.json', JSON.stringify(note)) };
}
/** Runs `body` with a scratch folder that goes again afterwards. */
async function inScratch(body) {
  const s = scratch();
  try {
    await body(s);
  } finally {
    s.cleanup();
  }
}

/**
 * A start: the launcher finds its folder, with the pop-ups answered in turn by `answers` (a function among them is
 * called for its answer). Resolves to what locate said, with the pop-ups shown, the windows that asked to wait and
 * the lines for the log.
 */
async function start(s, answers = [], more = {}) {
  const [shown, waits, said] = [[], [], []];
  const left = [...answers];
  const result = await launcher.locate({
    noteDir: s.at('roaming', 'RumbleTracker'), defaultHome: s.at('local', 'RumbleTracker'), suggest: s.at('local'),
    ask: async (kind, head, text, env = {}) => {
      shown.push({ kind, head, text, ...env });
      if (!left.length) throw new Error(`A pop-up nobody answers: ${head}`);
      const answer = left.shift();
      return typeof answer === 'function' ? answer() : answer; // (one that does something first)
    },
    wait: (head) => {
      const w = { head, closed: false };
      waits.push(w);
      return { close: () => { w.closed = true; } };
    },
    say: (line) => said.push(line),
    useOldLog: (file) => said.push(`old log: ${file}`),
    ...more,
  });
  assert.deepEqual(left, [], 'every answer was asked for');
  assert.ok(waits.every((w) => w.closed), 'no window that asks to wait stays open');
  assert.ok(!fs.existsSync(`${s.noteFile}.tmp`), 'the note is written whole');
  return { ...result, shown, waits, said };
}
/** Has fs fail at `method` for the paths `when` picks, as a file in use or a disk in trouble would. */
function failing(t, method, when, code = 'EIO') {
  const real = fs[method];
  return t.mock.method(fs, method, (p, ...more) => {
    if (when(path.resolve(String(p)))) throw Object.assign(new Error(`${code}: made up for the test`), { code });
    return real(p, ...more);
  });
}
/** Has the disk say that only `bytes` are free. */
const roomLeft = (t, bytes) => t.mock.method(fs, 'statfsSync', () => ({ bavail: bytes, bsize: 1 }));

test('the tracker makes a folder of its own in the one picked', () => {
  assert.equal(launcher.homeIn('D:\\Games'), 'D:\\Games\\RumbleTracker');
  assert.equal(launcher.homeIn('D:\\Games\\'), 'D:\\Games\\RumbleTracker');
  assert.equal(launcher.homeIn('D:\\Games\\rumbletracker'), 'D:\\Games\\rumbletracker', 'a folder already named so is used as it is');
});

test('the launcher\'s own pop-up uses up the hidden start, and says what was pressed', () => {
  // (PowerShell is started hidden, and Windows hides the first window shown: a window nobody sees can't be answered)
  const popup = fs.readFileSync(path.join(DESKTOP, 'popup.ps1'), 'utf8');
  assert.match(popup, /ShowWindow\(\$f\.Handle, 0\)\r?\n[^\n]*\r?\n[^\n]*\$f\.ShowDialog\(\)/);
  // the launcher takes anything but "ok" and "cancel" as the pop-up not having been shown (launcher-popup.test.mjs)
  assert.match(popup, /\$said = 'cancel'/);
  assert.match(popup, /\[Console\]::Out\.Write\(\$said\)\s*$/);
});

test('a first start asks where the files go, and uses the folder picked', () => inScratch(async (s) => {
  const first = await start(s, [`ok ${s.at('games')}`]);
  assert.equal(first.folder, s.at('games', 'RumbleTracker'));
  assert.deepEqual(first.shown.map((p) => [p.kind, p.RT_FOLDER, p.RT_PROBLEM]), [['ask', s.at('local'), '']]);
  assert.doesNotMatch(first.shown[0].text, /moved there/, 'a new tracker has no files to move');
  assert.deepEqual(s.note(), { folder: first.folder });
  assert.deepEqual(first.waits, [], 'nothing is moved');
  // from then on the note is followed, and nothing is asked
  fs.mkdirSync(s.at('games', 'RumbleTracker', 'data'));
  assert.equal((await start(s)).folder, first.folder);
}));

test('Cancel at the first start: the tracker does not start, says so, and nothing is noted or made', () => inScratch(async (s) => {
  assert.deepEqual(await start(s, ['cancel']).then((r) => [r.folder, r.stop]), [null,
    'The tracker did not start, because no folder was picked. Nothing was made or changed. Start RumbleTracker.exe again to pick one.']);
  assert.deepEqual(fs.readdirSync(s.dir), []);
}));

test('a folder the tracker can\'t use is asked about again, with the reason', () => inScratch(async (s) => {
  s.file('blocker.txt');
  const noteDir = s.at('roaming', 'RumbleTracker');
  const r = await start(s, ['ok Games', `ok ${noteDir}`, `ok ${s.at('blocker.txt', 'a')}`, 'ok', `ok ${s.at('fine', 'deep')}`]);
  assert.deepEqual(r.shown.map((p) => p.RT_FOLDER), [s.at('local'), 'Games', noteDir, s.at('blocker.txt', 'a'), ''],
    'the question starts where the last answer was');
  const problems = r.shown.map((p) => p.RT_PROBLEM);
  assert.equal(problems[0], '');
  assert.match(problems[1], /whole path/);
  assert.match(problems[2], /uses that folder itself/);
  assert.match(problems[3], /can't write/);
  assert.equal(problems[4], 'Pick a folder.');
  assert.equal(r.folder, s.at('fine', 'deep', 'RumbleTracker'));
  // a folder refused leaves nothing behind; the one taken is made, as the tracker could write to it
  assert.deepEqual(s.files(), ['blocker.txt', 'roaming/RumbleTracker/location.json']);
  assert.ok(fs.existsSync(r.folder));
}));

test('a folder of other files, and a network folder, are not taken as the tracker\'s at the first start', () => inScratch(async (s) => {
  // (Uninstall removes a folder named RumbleTracker with all that is in it, so one that is no tracker's is not used)
  s.file('mine/RumbleTracker/holiday.jpg');
  const r = await start(s, [`ok ${s.at('mine')}`, String.raw`ok \\server\share\games`, `ok ${s.at('fine')}`]);
  assert.match(r.shown[1].RT_PROBLEM, /already has files in it that are not the tracker's/);
  assert.match(r.shown[2].RT_PROBLEM, /network folder can't be used/);
  assert.equal(r.folder, s.at('fine', 'RumbleTracker'));
  assert.deepEqual(fs.readdirSync(s.at('mine', 'RumbleTracker')), ['holiday.jpg'], 'what was there is as it was');
}));

test('the first start since there is a choice copies the data and the window\'s data into the one folder', () => inScratch(async (s) => {
  for (const f of ['roaming/RumbleTracker/names.json', 'roaming/RumbleTracker/backups/b.json',
    'roaming/RumbleTracker/gamedata/minis.json', 'local/RumbleTracker/app/v1/main.mjs', 'local/RumbleTracker/window/old.txt',
    'local/RumbleTracker/webview2/cache']) s.file(f);
  const r = await start(s, [`ok ${s.at('picked')}`]);
  assert.equal(r.folder, s.at('picked', 'RumbleTracker'));
  assert.match(r.shown[0].text, /The files it has now are moved there\./);
  assert.deepEqual(r.waits.map((w) => w.head), ['Moving the tracker\'s files']);
  assert.deepEqual(r.said, [`old log: ${s.at('roaming', 'RumbleTracker', 'tracker.log')}`]);
  assert.deepEqual(s.files(), ['picked/RumbleTracker/data/backups/b.json', 'picked/RumbleTracker/data/gamedata/minis.json',
    'picked/RumbleTracker/data/names.json', 'picked/RumbleTracker/webview2/cache', 'roaming/RumbleTracker/location.json']);
  assert.ok(!fs.existsSync(s.at('local', 'RumbleTracker')),
    'the old folder is gone, with its unpacked program and what an earlier version left');
  assert.deepEqual(s.note(), { folder: r.folder });
}));

test('into the usual place, the data is copied and what is already there stays', () => inScratch(async (s) => {
  for (const f of ['roaming/RumbleTracker/names.json', 'local/RumbleTracker/app/v1/main.mjs',
    'local/RumbleTracker/webview2/cache']) s.file(f);
  const r = await start(s, [`ok ${s.at('local')}`]);
  assert.equal(r.folder, s.at('local', 'RumbleTracker'));
  assert.deepEqual(s.files(), ['local/RumbleTracker/app/v1/main.mjs', 'local/RumbleTracker/data/names.json',
    'local/RumbleTracker/webview2/cache', 'roaming/RumbleTracker/location.json']);
}));

test('a first move that can\'t be done stops the start, and the question is asked again at the next one', (t) => inScratch(async (s) => {
  for (const f of ['roaming/RumbleTracker/names.json', 'local/RumbleTracker/webview2/cache']) s.file(f);
  const before = s.files();
  const broken = failing(t, 'cpSync', (p) => p.endsWith('names.json'));
  const r = await start(s, [`ok ${s.at('picked', 'deep')}`]);
  broken.mock.restore();
  assert.equal(r.folder, null);
  assert.match(r.stop, /could not be moved to .*picked.*\. A file couldn't be copied.*\n\nThey are where they were\. Start/s);
  assert.match(r.said.join('\n'), /failed: EIO/, 'why is in the log');
  assert.deepEqual(s.files(), before, 'the files are where they were, and there is no note');
  assert.ok(!fs.existsSync(s.at('picked')), 'the folders made for the pick are gone');
  // the next start asks again, and a first move that was cut off while copying goes on without the question
  s.setNote({ moving: { legacy: true, from: s.at('local', 'RumbleTracker'), to: s.at('picked', 'RumbleTracker'), prepared: true } });
  s.file('picked/RumbleTracker/data/names.json', 'half');
  const again = await start(s);
  assert.equal(again.folder, s.at('picked', 'RumbleTracker'));
  assert.equal(fs.readFileSync(s.at('picked', 'RumbleTracker', 'data', 'names.json'), 'utf8'), 'x');
  assert.deepEqual(s.files(), ['picked/RumbleTracker/data/names.json', 'picked/RumbleTracker/webview2/cache',
    'roaming/RumbleTracker/location.json']);
}));

test('a move that can\'t be finished leaves the files where they were, whole, and nothing half copied', (t) => inScratch(async (s) => {
  for (const f of ['old/RumbleTracker/data/names.json', 'old/RumbleTracker/data/state/a.json',
    'old/RumbleTracker/app/v1/main.mjs', 'old/RumbleTracker/webview2/cache', 'old/mine.txt']) s.file(f);
  const [old, to] = [s.at('old', 'RumbleTracker'), s.at('new', 'RumbleTracker')];
  // as Settings notes a move: with the folders it made for it
  const asked = () => {
    fs.mkdirSync(to, { recursive: true });
    s.setNote({ folder: old, moveTo: to, made: [to, s.at('new')] });
  };
  const before = [...s.files(), 'roaming/RumbleTracker/location.json'];
  const stayed = (r, why) => {
    assert.equal(r.folder, old, 'the tracker goes on in the folder it has');
    assert.deepEqual(r.shown.map((p) => [p.kind, p.head]), [['message', 'The files were not moved']]);
    assert.match(r.shown[0].text, why);
    assert.ok(r.shown[0].text.endsWith(`\n\nThey are where they were, in ${old}.`));
    assert.deepEqual(s.files(), before);
    assert.ok(!fs.existsSync(s.at('new')), 'the folders made for the move are gone');
    assert.deepEqual(s.note(), { folder: old });
  };
  // no room where the files go (the room is needed on the same disk too): nothing is copied
  asked();
  const full = roomLeft(t, 2);
  const noRoom = await start(s, ['ok']);
  full.mock.restore();
  stayed(noRoom, /^The files need 0\.0 GB, and only 0\.0 GB is free there\. Pick a folder on a drive with more room\./);
  assert.deepEqual(noRoom.waits, []);
  // one that can't be copied: the copies made before it go again
  asked();
  const broken = failing(t, 'cpSync', (p) => p.endsWith('state'));
  const cut = await start(s, ['ok']);
  broken.mock.restore();
  stayed(cut, /^A file couldn't be copied, perhaps because another program has it open/);
  assert.match(cut.said.join('\n'), /Copying the files to .* failed: EIO/);
  // a leftover of a move that was cut off while copying is written over; then the old files go
  s.setNote({ folder: old, moving: { from: old, to } });
  s.file('new/RumbleTracker/data/names.json', 'half');
  const done = await start(s);
  assert.equal(done.folder, to);
  assert.equal(fs.readFileSync(path.join(to, 'data', 'names.json'), 'utf8'), 'x');
  assert.deepEqual(s.files(), ['new/RumbleTracker/data/names.json', 'new/RumbleTracker/data/state/a.json',
    'new/RumbleTracker/webview2/cache', 'old/mine.txt', 'roaming/RumbleTracker/location.json'],
  'the folder it was in keeps what else it holds');
  assert.deepEqual(s.note(), { folder: to });
}));

test('the window\'s data may be left behind when it can\'t be copied: the rest is moved all the same', (t) => inScratch(async (s) => {
  for (const f of ['old/RumbleTracker/data/names.json', 'old/RumbleTracker/webview2/cache']) s.file(f);
  s.setNote({ folder: s.at('old', 'RumbleTracker'), moveTo: s.at('new', 'RumbleTracker') });
  failing(t, 'cpSync', (p) => p.endsWith('webview2'), 'EBUSY');
  const r = await start(s);
  assert.equal(r.folder, s.at('new', 'RumbleTracker'));
  assert.deepEqual(s.files(), ['new/RumbleTracker/data/names.json', 'roaming/RumbleTracker/location.json']);
}));

test('a file of the window that goes away while the files are counted does not stop a move', async (t) => {
  // (the window's browser writes its Preferences anew as it closes: listed, then gone, then there again)
  const files = ['old/RumbleTracker/data/names.json', 'old/RumbleTracker/webview2/Default/Preferences',
    'old/RumbleTracker/webview2/Default/History'];
  await inScratch(async (s) => {
    for (const f of files) s.file(f);
    s.setNote({ folder: s.at('old', 'RumbleTracker'), moveTo: s.at('new', 'RumbleTracker') });
    const gone = failing(t, 'statSync', (p) => p === s.at('old', 'RumbleTracker', 'webview2', 'Default', 'Preferences'), 'ENOENT');
    const r = await start(s);
    gone.mock.restore();
    assert.equal(r.folder, s.at('new', 'RumbleTracker'));
    assert.ok(fs.existsSync(s.at('new', 'RumbleTracker', 'data', 'names.json')));
  });
  // any other trouble with a file is still an error: the move is not begun
  await inScratch(async (s) => {
    for (const f of files) s.file(f);
    s.setNote({ folder: s.at('old', 'RumbleTracker'), moveTo: s.at('new', 'RumbleTracker') });
    const denied = failing(t, 'statSync', (p) => p === s.at('old', 'RumbleTracker', 'webview2', 'Default', 'Preferences'), 'EPERM');
    const r = await start(s, ['ok']);
    denied.mock.restore();
    assert.equal(r.folder, s.at('old', 'RumbleTracker'));
    assert.match(r.said.join('\n'), /The move to .* could not begin: EPERM/);
    assert.deepEqual(r.waits, []);
    assert.ok(!fs.existsSync(s.at('new')));
  });
});

test('a folder in use: a new tracker takes over the data found, one with data of its own sets it aside', () => inScratch(async (s) => {
  const found = () => {
    for (const f of ['there/RumbleTracker/app/v0/main.mjs', 'there/RumbleTracker/webview2/cache',
      'there/RumbleTracker/data/gamedata/minis.json', 'there/RumbleTracker/data/state/a.json',
      'there/RumbleTracker/data/backups/rumble-tracker-backup-2026-01-01.json']) s.file(f);
    s.file('there/RumbleTracker/data/names.json', '{"accounts":{"1":"Found"}}');
    s.file('there/RumbleTracker/data/settings.json', '{"closeWindow":"tray"}');
  };
  /** The first start of a tracker that has data from before there was a choice, picking the folder in use. */
  const withOwnData = (day) => {
    fs.rmSync(s.noteFile, { force: true });
    s.file('roaming/RumbleTracker/names.json', '{"accounts":{"1":"Own"}}');
    return start(s, [`ok ${s.at('there')}`], { now: () => new Date(Date.UTC(2026, 10, day, 12)) });
  };
  const home = s.at('there', 'RumbleTracker');
  // a new tracker: what the tracker makes again by itself goes, the data and the backups stay
  found();
  assert.equal((await start(s, [`ok ${s.at('there')}`])).folder, home);
  assert.deepEqual(s.files('there/'), ['there/RumbleTracker/data/backups/rumble-tracker-backup-2026-01-01.json',
    'there/RumbleTracker/data/names.json', 'there/RumbleTracker/data/settings.json']);
  // a tracker with data of its own: the data found becomes one more backup, which Import backup reads
  found();
  s.file('there/RumbleTracker/data/backups/rumble-tracker-backup-2026-11-23.json', 'found');
  s.file('roaming/RumbleTracker/backups/rumble-tracker-backup-2026-11-23.json', 'own');
  const own = await withOwnData(24);
  assert.equal(own.folder, home);
  const kept = path.join(home, 'data', 'backups', 'pre_existing', 'found-2026-11-24T12-00-00-000Z.json');
  assert.ok(own.said.includes(`The data found in ${home} was set aside as ${kept}`));
  const files = { names: {}, settings: {}, plans: { kept: 1 } };
  assert.deepEqual(restoreBackup(files, JSON.parse(fs.readFileSync(kept, 'utf8'))), ['names', 'settings']);
  assert.deepEqual(files, { names: { accounts: { 1: 'Found' } }, settings: { closeWindow: 'tray' }, plans: { kept: 1 } });
  // of what was found only the backups stay, in a folder of their own; its own files come in, and a backup of its
  // own of a day that one found there has too stays its own
  assert.deepEqual(s.files('there/'), [
    'there/RumbleTracker/data/backups/pre_existing/found-2026-11-24T12-00-00-000Z.json',
    'there/RumbleTracker/data/backups/pre_existing/rumble-tracker-backup-2026-01-01.json',
    'there/RumbleTracker/data/backups/pre_existing/rumble-tracker-backup-2026-11-23.json',
    'there/RumbleTracker/data/backups/rumble-tracker-backup-2026-11-23.json',
    'there/RumbleTracker/data/names.json']);
  const backups = path.join(home, 'data', 'backups');
  assert.equal(fs.readFileSync(path.join(backups, 'rumble-tracker-backup-2026-11-23.json'), 'utf8'), 'own');
  assert.equal(fs.readFileSync(path.join(backups, 'pre_existing', 'rumble-tracker-backup-2026-11-23.json'), 'utf8'), 'found');
  assert.match(fs.readFileSync(path.join(home, 'data', 'names.json'), 'utf8'), /Own/);
  // a second take-over keeps what the first set aside, under the same name too
  await withOwnData(26);
  assert.equal(fs.readFileSync(path.join(backups, 'pre_existing', 'rumble-tracker-backup-2026-11-23.json'), 'utf8'), 'found');
  assert.equal(fs.readFileSync(path.join(backups, 'pre_existing',
    '2026-11-26T12-00-00-000Z-rumble-tracker-backup-2026-11-23.json'), 'utf8'), 'own');
  // the daily backups' clean-up leaves the ones set aside, and they are not listed as daily ones
  s.file('there/RumbleTracker/data/backups/rumble-tracker-backup-2026-11-23.json', 'own');
  await writeDailyBackup(backups, { names: {} }, { now: new Date(2026, 10, 25, 12) });
  assert.ok(fs.existsSync(kept) && fs.existsSync(path.join(backups, 'pre_existing', 'rumble-tracker-backup-2026-01-01.json')));
  assert.deepEqual((await listDailyBackups(backups)).map((b) => b.day), ['2026-11-25', '2026-11-23']);
  // a folder with nothing of a tracker's in it (the exe's own, say) is left as it is
  fs.rmSync(s.at('roaming'), { recursive: true });
  s.file('plain/RumbleTracker/RumbleTracker.exe');
  assert.equal((await start(s, [`ok ${s.at('plain')}`])).folder, s.at('plain', 'RumbleTracker'));
  assert.deepEqual(s.files('plain/'), ['plain/RumbleTracker/RumbleTracker.exe']);
}));

test('the tracker\'s folder is not there: it is asked about, and not made again', () => inScratch(async (s) => {
  const home = s.at('gone', 'RumbleTracker');
  s.setNote({ folder: home });
  // Try again while it is still gone, then Quit
  const quit = await start(s, ['ok 0', 'ok 2']);
  assert.equal(quit.folder, null);
  assert.deepEqual(quit.shown.map((p) => [p.kind, p.head, p.RT_BUTTONS]),
    Array(2).fill(['message', 'The tracker\'s folder can\'t be reached', 'Try again|Pick a folder|Quit']));
  assert.ok(quit.shown[0].text.includes(`keeps its files in ${home}`));
  assert.ok(!fs.existsSync(s.at('gone')), 'asking does not make it');
  assert.deepEqual(s.note(), { folder: home }, 'the note stays as it is');
  // Try again once it is back (its disk was connected)
  const connect = () => {
    fs.mkdirSync(path.join(home, 'data'), { recursive: true });
    return 'ok 0';
  };
  assert.equal((await start(s, [connect])).folder, home);
  assert.equal((await start(s)).folder, home, 'and a folder that is there is not asked about');
  // Pick a folder: Cancel there goes back to the question; a tracker's folder found in the one picked is used
  fs.rmSync(s.at('gone'), { recursive: true });
  for (const f of ['else/RumbleTracker/data/names.json', 'else/RumbleTracker/data/state/a.json', 'else/RumbleTracker/app/v0/x']) s.file(f);
  const picked = await start(s, ['ok 1', 'cancel', 'ok 1', `ok ${s.at('else')}`]);
  assert.equal(picked.folder, s.at('else', 'RumbleTracker'));
  assert.deepEqual(picked.shown.map((p) => p.kind), ['message', 'ask', 'message', 'ask']);
  assert.doesNotMatch(picked.shown[1].text, /moved there/, 'files in another place stay as they are');
  assert.deepEqual(s.files('else/'), ['else/RumbleTracker/data/names.json']);
  assert.deepEqual(s.note(), { folder: picked.folder });
  // the same folder picked again: the tracker starts empty in it
  fs.rmSync(s.at('else'), { recursive: true });
  assert.equal((await start(s, ['ok 1', `ok ${s.at('else')}`])).folder, picked.folder);
}));

test('a folder the tracker can\'t use is refused by Settings, and a noted move that fails is undone', (t) => inScratch(async (s) => {
  const noteDir = s.at('roaming', 'RumbleTracker');
  const storage = { folder: s.at('now', 'RumbleTracker'), note: s.noteFile };
  s.file('now/RumbleTracker/data/names.json');
  s.setNote({});
  s.file('taken/RumbleTracker/other.txt');
  // the folders made for a try go again when they are empty; a folder with something in it stays
  s.file('made/mine.txt');
  const tried = launcher.checkTarget(s.at('made', 'a'), storage);
  assert.equal(tried.home, s.at('made', 'a', 'RumbleTracker'));
  assert.ok(fs.existsSync(tried.home), 'made for the try');
  tried.undo();
  assert.deepEqual(fs.readdirSync(s.at('made')), ['mine.txt']);
  await assert.rejects(noteMove(storage, 'Games'), /whole path/);
  // a folder so deep that the tracker's own files would not fit below it (Windows stops at 260 characters)
  await assert.rejects(noteMove(storage, `${s.at('now')}\\${'d'.repeat(200)}`), /characters long, and \d+ is the most/);
  await assert.rejects(noteMove(storage, s.at('now')), /already there/);
  await assert.rejects(noteMove(storage, s.at('now', 'RumbleTracker', 'data')), /outside the one/);
  await assert.rejects(noteMove(storage, s.at('roaming')), /uses that folder itself/);
  await assert.rejects(noteMove(storage, s.at('taken')), /already has files/);
  // a folder that can't be written to: the note's own file stands where the tracker's folder would go
  await assert.rejects(noteMove(storage, path.join(noteDir, 'location.json', 'x')), /uses that folder itself|can't write/);
  assert.deepEqual(s.note(), {}, 'nothing is noted for a folder refused');
  // no room there (the note can't be written, here): the folders made for the try go again, the new one above too
  await assert.rejects(noteMove({ ...storage, note: s.at('no', 'such', 'location.json') }, s.at('deep', 'er')));
  assert.ok(!fs.existsSync(s.at('deep')));
  // a folder that will do: the move is noted for the next start, with what an earlier move left to remove
  const clear = [s.at('before', 'RumbleTracker', 'data', 'in-use.json')];
  s.setNote({ folder: storage.folder, clear });
  assert.equal(await noteMove(storage, s.at('games')), s.at('games', 'RumbleTracker'));
  const made = [s.at('games', 'RumbleTracker'), s.at('games')];
  assert.deepEqual(s.note(), { folder: storage.folder, moveTo: s.at('games', 'RumbleTracker'), made, clear });
  // a move that then can't be done takes the folders made for it away again, and no folder of the user's (a note
  // changed by hand may name some)
  fs.mkdirSync(s.at('mine'));
  s.setNote({ ...s.note(), made: [...made, s.at('now'), s.at('mine'), 'C:\\', 'x', 7] });
  failing(t, 'cpSync', () => true);
  const r = await start(s, ['ok']);
  assert.equal(r.folder, storage.folder);
  assert.ok(!fs.existsSync(s.at('games')) && fs.existsSync(path.join(storage.folder, 'data', 'names.json')));
  assert.ok(fs.existsSync(s.at('mine')), 'a folder the tracker\'s folder is not in stays, empty or not');
}));

test('what a move left behind: nothing of the new copy is removed, and the folders it was in go once empty', (t) => inScratch(async (s) => {
  // old files still to remove where the tracker now moves back to: they are the new copy from then on
  for (const f of ['a/RumbleTracker/webview2/cache', 'c/RumbleTracker/data/in-use.json']) s.file(f);
  s.file('a/RumbleTracker/data/names.json', 'left behind');
  s.file('b/RumbleTracker/data/names.json', 'mine now');
  const [a, b] = [s.at('a', 'RumbleTracker'), s.at('b', 'RumbleTracker')];
  s.setNote({ folder: b, moveTo: a,
    clear: [path.join(a, 'data', 'names.json'), path.join(a, 'webview2'), s.at('c', 'RumbleTracker', 'data', 'in-use.json')] });
  assert.equal((await start(s)).folder, a);
  assert.deepEqual(s.files(), ['a/RumbleTracker/data/names.json', 'a/RumbleTracker/webview2/cache', 'roaming/RumbleTracker/location.json']);
  assert.equal(fs.readFileSync(path.join(a, 'data', 'names.json'), 'utf8'), 'mine now');
  assert.ok(!fs.existsSync(b) && !fs.existsSync(s.at('c', 'RumbleTracker')));
  assert.deepEqual(s.note(), { folder: a });
}).then(() => inScratch(async (s) => {
  // files that were in use go at a later start: so do their data folder and the tracker's old folder, once empty
  for (const f of ['old/RumbleTracker/data/tracker.log', 'old/mine.txt', 'kept/RumbleTracker/data/names.json',
    'other/RumbleTracker/data/in-use.json', 'other/RumbleTracker/data/gone.json']) s.file(f);
  const kept = s.at('kept', 'RumbleTracker');
  const gone = [s.at('old', 'RumbleTracker', 'data', 'tracker.log'), s.at('other', 'RumbleTracker', 'data', 'gone.json'),
    path.join(kept, 'window')];
  s.setNote({ folder: kept, clear: gone });
  // (one of them is still in use at this start: it stays on the list)
  const busy = failing(t, 'rmSync', (p) => p === gone[1], 'EBUSY');
  const first = await start(s);
  busy.mock.restore();
  assert.equal(first.folder, kept);
  assert.deepEqual(first.said, [`Still to remove, as they are in use: ${gone[1]}`]);
  assert.deepEqual(s.note(), { folder: kept, clear: [gone[1]] });
  assert.ok(!fs.existsSync(s.at('old', 'RumbleTracker')) && fs.existsSync(s.at('old')), 'the folder it was made in stays');
  assert.deepEqual((await start(s)).said, []);
  assert.deepEqual(s.files(), ['kept/RumbleTracker/data/names.json', 'old/mine.txt', 'other/RumbleTracker/data/in-use.json',
    'roaming/RumbleTracker/location.json']);
  assert.deepEqual(s.note(), { folder: kept });
})).then(() => inScratch(async (s) => {
  // backups added to a folder that was there go again when the move can't be finished; what was there stays
  for (const f of ['own/RumbleTracker/data/backups/rumble-tracker-backup-2026-11-23.json', 'own/RumbleTracker/data/names.json']) s.file(f);
  s.file('there/RumbleTracker/data/backups/pre_existing/rumble-tracker-backup-2026-11-23.json', 'found');
  s.setNote({ folder: s.at('own', 'RumbleTracker'), moving: { from: s.at('own', 'RumbleTracker'), to: s.at('there', 'RumbleTracker') } });
  failing(t, 'cpSync', (p) => p.endsWith('names.json'));
  assert.equal((await start(s, ['ok'])).folder, s.at('own', 'RumbleTracker'));
  assert.deepEqual(s.files('there/'), ['there/RumbleTracker/data/backups/pre_existing/rumble-tracker-backup-2026-11-23.json']);
  assert.equal(s.files('own/').length, 2);
})));

test('a move that is not done leaves no copies: those of a cut-off try go, the backups found there stay', (t) => inScratch(async (s) => {
  for (const f of ['old/RumbleTracker/data/names.json', 'old/RumbleTracker/data/backups/mine.json',
    'old/RumbleTracker/webview2/cache', 'new/RumbleTracker/data/names.json', 'new/RumbleTracker/data/backups/mine.json',
    'new/RumbleTracker/data/backups/pre_existing/theirs.json']) s.file(f);
  s.setNote({ folder: s.at('old', 'RumbleTracker'), moving: { from: s.at('old', 'RumbleTracker'), to: s.at('new', 'RumbleTracker') } });
  roomLeft(t, 0);
  assert.equal((await start(s, ['ok'])).folder, s.at('old', 'RumbleTracker'));
  assert.deepEqual(s.files('new/'), ['new/RumbleTracker/data/backups/pre_existing/theirs.json']);
  assert.equal(s.files('old/').length, 3, 'where the files come from, all stay');
}));

test('a note changed by hand names no folder that is not a whole path, and lists nothing outside the tracker\'s folders', async (t) => {
  // a folder that is no whole path is no folder, and a note that is no note names none: the tracker asks, as at a
  // first start. So it does for a move without a folder to move from (but the first, from before the choice).
  const to = path.join('E:', path.sep, 'RumbleTracker');
  const noFolder = [...[7, true, ['D:\\x'], { a: 1 }, 'Games', ''].map((folder) => ({ folder, moveTo: folder })),
    null, 7, 'text', [1], { moveTo: to }, { moving: { from: 'D:\\Games\\RumbleTracker', to } }];
  for (const note of noFolder) {
    await inScratch(async (s) => {
      s.setNote(note);
      const r = await start(s, ['cancel']);
      assert.deepEqual([r.folder, r.shown.map((p) => p.kind)], [null, ['ask']], JSON.stringify(note));
    });
  }
  await inScratch(async (s) => {
    for (const f of ['home/RumbleTracker/data/names.json', 'home/RumbleTracker/data/old.log', 'docs/mine.txt',
      'home/RumbleTracker/Saves/mine.txt']) s.file(f);
    const home = s.at('home', 'RumbleTracker');
    // what is listed to remove: a list, and of it only whole paths right in a RumbleTracker folder or its data folder
    // (a folder the player made in it is not what a move leaves)
    s.setNote({ folder: home, clear: path.join(home, 'data', 'names.json') });
    assert.equal((await start(s)).folder, home);
    assert.deepEqual(s.note(), { folder: home });
    s.setNote({ folder: home, clear: [path.join(home, 'data', 'old.log'), s.dir, s.at('docs'), s.at('docs', 'mine.txt'), home,
      'data', 7, null, path.join(home, 'Saves', 'mine.txt')] });
    assert.equal((await start(s)).folder, home);
    assert.deepEqual(s.files(), ['docs/mine.txt', 'home/RumbleTracker/Saves/mine.txt', 'home/RumbleTracker/data/names.json',
      'roaming/RumbleTracker/location.json']);
    // a move that names no whole paths is no move; the folders made for one are a list of whole paths, or none
    s.setNote({ folder: home, moving: { from: 7, to: home }, made: 'E:\\' });
    const r = await start(s);
    assert.deepEqual([r.folder, r.waits, s.note()], [home, [], { folder: home }]);
    s.setNote({ folder: home, moving: { from: home, to: s.at('to', 'RumbleTracker'), made: 'text' } });
    failing(t, 'cpSync', () => true);
    assert.equal((await start(s, ['ok'])).folder, home);
    assert.ok(!fs.existsSync(s.at('to', 'RumbleTracker')));
  });
});

test('a folder others can change, or on a drive outside this PC, is warned of in words', async () => {
  const { riskOf, folderRisk } = await import('../desktop/launcher/folder-risk.cjs').then((m) => m.default);
  const home = 'D:/RumbleTracker';
  assert.equal(riskOf(home, { type: 'Fixed', subst: false, others: [] }), null);
  assert.equal(riskOf(home, null), null, 'a look that failed warns of nothing');
  assert.match(riskOf(home, { type: 'Fixed', others: ['NT AUTHORITY/Authenticated Users', 'BUILTIN/Users'] }),
    /^Other Windows users of this PC can change the files in D:\/RumbleTracker \(Authenticated Users, Users\)\. Your data/);
  assert.match(riskOf(home, { type: 'Fixed', others: 'BUILTIN/Users' }), /\(Users\)/, 'one name alone, as JSON may give it');
  assert.match(riskOf(home, { type: 'Network', others: [] }), /is on a network drive\. .*anyone who can change that folder/);
  assert.match(riskOf(home, { type: 'Removable' }), /is on a removable drive/);
  assert.match(riskOf(home, { type: 'Fixed', subst: true }), /is on a drive made with subst/);
  assert.equal(await folderRisk(home, async () => 'not json'), null);
  assert.match(await folderRisk(home, async (script, env) => {
    assert.equal(env.RT_FOLDER, home);
    return '{"type":"Network","subst":false,"others":[]}';
  }), /network drive/);
});

test('at the first start, a folder others can change is warned of: another one is picked, or it is kept', async () => {
  await inScratch(async (s) => {
    const shared = s.at('shared');
    const risk = async (home) => (home.startsWith(shared) ? 'Others can change it.' : null);
    // pick another: the question again, and nothing made in the first stays
    const r = await start(s, [`ok ${s.at('shared', 'deep')}`, 'ok 0', `ok ${s.at('mine')}`], { risk });
    assert.equal(r.folder, s.at('mine', 'RumbleTracker'));
    assert.deepEqual(r.shown.map((p) => [p.kind, p.RT_BUTTONS]), [['ask', undefined],
      ['message', 'Pick another folder|Use it anyway'], ['ask', undefined]]);
    assert.equal(fs.existsSync(s.at('shared', 'deep')), false, 'what was made for the first pick goes');
    assert.deepEqual(s.note(), { folder: r.folder });
  });
  await inScratch(async (s) => {
    const risk = async () => 'Others can change it.';
    const r = await start(s, [`ok ${s.at('shared')}`, 'ok 1'], { risk });
    assert.deepEqual(s.note(), { folder: r.folder, riskOk: [r.folder] }, 'kept: the answer is noted');
  });
});

test('after a start, the folder is warned of once, and kept or moved by the player\'s answer', () => inScratch(async (s) => {
  const home = s.at('shared', 'RumbleTracker');
  fs.mkdirSync(home, { recursive: true });
  s.setNote({ folder: home });
  const asked = [];
  const the = (answers) => ({ noteDir: s.at('roaming', 'RumbleTracker'), suggest: s.at('local'),
    risk: async (h) => (h.startsWith(s.at('shared')) ? 'Others can change it.' : null),
    ask: async (kind, head, text, env = {}) => {
      asked.push([kind, head, env.RT_BUTTONS]);
      return answers.shift();
    } });
  assert.equal(await launcher.warnIfShared(the(['cancel']), home), 'later', 'closed: it comes again');
  assert.deepEqual(s.note(), { folder: home });
  assert.equal(await launcher.warnIfShared(the(['ok 1']), home), 'kept');
  assert.deepEqual(s.note(), { folder: home, riskOk: [home] });
  asked.length = 0;
  assert.equal(await launcher.warnIfShared(the([]), home), 'kept');
  assert.deepEqual(asked, [], 'not asked again for that folder');
  // pick another: the move is noted, and the launcher restarts for it
  s.setNote({ folder: home });
  assert.equal(await launcher.warnIfShared(the(['ok 0', `ok ${s.at('mine')}`]), home), 'move');
  assert.equal(s.note().moveTo, s.at('mine', 'RumbleTracker'));
  assert.equal(await launcher.warnIfShared(the([]), home), 'fine', 'nothing more while a move waits');
  // a folder nobody else can change: nothing to say
  s.setNote({ folder: s.at('mine', 'RumbleTracker') });
  assert.equal(await launcher.warnIfShared(the([]), s.at('mine', 'RumbleTracker')), 'fine');
}));
