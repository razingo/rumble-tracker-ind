// The launcher's part for the program's own files (desktop/launcher/update.cjs): unpacking the app an exe carries, as
// the build packs it (tools/pack-app.mjs), and replacing the exe with a newer one, with the way back. In temporary
// folders, with small files for the app and the exes, and a stand-in for what starts a program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import update from '../desktop/launcher/update.cjs';
import { packApp } from '../tools/pack-app.mjs';
import { createHash } from 'node:crypto';
import { scratchDir } from './helpers.mjs';

const sum = (text) => createHash('sha256').update(text).digest('hex');

const scratch = () => scratchDir('rt-update-');
const APP = [['package.json', Buffer.from('{"version":"1.2.3"}')], ['server/main.mjs', Buffer.from('export const a = 1;\n')],
  ['web/fonts/a.woff2', Buffer.from([0, 1, 2, 250, 251, 252])]];
/** A blob with its index changed by `change(index)`: one the build would not make. */
function altered(blob, change) {
  const length = blob.readUInt32LE(0);
  const index = JSON.parse(blob.subarray(4, 4 + length).toString('utf8'));
  const rest = change(index, blob.subarray(4 + length)) || blob.subarray(4 + length);
  const indexBuf = Buffer.from(JSON.stringify(index));
  const head = Buffer.alloc(4);
  head.writeUInt32LE(indexBuf.length);
  return Buffer.concat([head, indexBuf, rest]);
}
/** What starts a program, standing in: it notes what it was asked to start, and the program starts or fails to. */
function starter(fails = null) {
  const started = [];
  const start = (file, args) => {
    const child = new EventEmitter();
    child.unref = () => { child.unrefed = true; };
    started.push({ file, args, child });
    setImmediate(() => (fails ? child.emit('error', new Error(fails)) : child.emit('spawn')));
    return child;
  };
  return { start, started };
}
const quiet = () => {};

test('the app the build packs is unpacked whole, into a folder of its version', () => {
  const s = scratch();
  try {
    const { blob, index, bytes } = packApp(APP, '1.2.3');
    assert.equal(bytes, APP.reduce((sum, [, buf]) => sum + buf.length, 0));
    const app = update.unpack(blob, s.at('app'));
    assert.equal(app.dir, s.at('app', `1.2.3-${index.hash.slice(0, 12)}`));
    assert.deepEqual(app.index, index);
    for (const [rel, buf] of APP) assert.deepEqual(fs.readFileSync(path.join(app.dir, ...rel.split('/'))), buf, rel);
    assert.equal(fs.readFileSync(path.join(app.dir, '.complete'), 'utf8'), `1.2.3 ${index.hash}\n`);
    assert.deepEqual(fs.readdirSync(s.at('app')), [path.basename(app.dir)], 'nothing else is left beside it');
  } finally {
    s.cleanup();
  }
});

test('a file of the program that was changed on the disk since is unpacked again, even at the same size', () => {
  const s = scratch();
  try {
    const first = update.unpack(packApp(APP, '1.2.3').blob, s.at('app'));
    fs.writeFileSync(path.join(first.dir, 'server', 'main.mjs'), 'export const a = 2;\n'); // (the same length)
    assert.equal(fs.statSync(path.join(first.dir, 'server', 'main.mjs')).size, APP[1][1].length);
    update.unpack(packApp(APP, '1.2.3').blob, s.at('app'));
    assert.equal(fs.readFileSync(path.join(first.dir, 'server', 'main.mjs'), 'utf8'), 'export const a = 1;\n');
  } finally {
    s.cleanup();
  }
});

test('the bundled Python goes into a folder of its own, which versions with the same Python share', () => {
  const s = scratch();
  try {
    const files = [...APP, ['tools/gamedata/python/python.exe', Buffer.from('MZ-python')],
      ['tools/gamedata/python/Lib/site.py', Buffer.from('# site')]];
    let slow = 0;
    const first = update.unpack(packApp(files, '1.2.3').blob, s.at('app'), { slow: () => slow++ });
    assert.match(path.basename(first.python), /^python-[0-9a-f]{12}$/);
    assert.equal(fs.readFileSync(path.join(first.python, 'python.exe'), 'utf8'), 'MZ-python');
    assert.ok(fs.existsSync(path.join(first.python, 'Lib', 'site.py')));
    assert.ok(!fs.existsSync(path.join(first.dir, 'tools', 'gamedata', 'python')), 'not in the version\'s folder');
    assert.equal(slow, 1, 'the slow part is told of, so the start can say so');
    // a newer version with the same Python keeps it, and does not unpack it again
    const next = update.unpack(packApp([...files, ['web/new.js', Buffer.from('x')]], '1.2.4').blob, s.at('app'),
      { slow: () => slow++ });
    assert.equal(next.python, first.python);
    assert.equal(slow, 1);
    assert.deepEqual(fs.readdirSync(s.at('app')).sort(), [path.basename(next.dir), path.basename(next.python)].sort());
    // its files are checked by their checksums too, at the same size
    fs.writeFileSync(path.join(next.python, 'python.exe'), 'MZ-pythox');
    update.unpack(packApp([...files, ['web/new.js', Buffer.from('x')]], '1.2.4').blob, s.at('app'), { slow: () => slow++ });
    assert.equal(fs.readFileSync(path.join(next.python, 'python.exe'), 'utf8'), 'MZ-python');
    assert.equal(slow, 2);
    // another Python takes a folder of its own, and the one no version uses goes
    const other = update.unpack(packApp([...APP, ['tools/gamedata/python/python.exe', Buffer.from('MZ-newer')]], '1.2.5').blob,
      s.at('app'));
    assert.notEqual(other.python, first.python);
    assert.equal(fs.existsSync(first.python), false);
    // an app without a Python has none
    assert.equal(update.unpack(packApp(APP, '1.2.6').blob, s.at('app')).python, null);
  } finally {
    s.cleanup();
  }
});

test('a file put in the program\'s folder since, as another program could, has it unpacked again', () => {
  const s = scratch();
  try {
    const files = [...APP, ['tools/gamedata/python/python.exe', Buffer.from('MZ-python')]];
    const first = update.unpack(packApp(files, '1.2.3').blob, s.at('app'));
    // (as the window's helpers were kept here before 0.7.14, or a library planted beside a script)
    fs.mkdirSync(path.join(first.dir, 'desktop'));
    fs.writeFileSync(path.join(first.dir, 'desktop', 'window-helpers.dll'), 'MZ');
    fs.writeFileSync(path.join(first.python, 'evil.pth'), 'import x');
    update.unpack(packApp(files, '1.2.3').blob, s.at('app'));
    assert.equal(fs.existsSync(path.join(first.dir, 'desktop', 'window-helpers.dll')), false);
    assert.equal(fs.existsSync(path.join(first.python, 'evil.pth')), false);
  } finally {
    s.cleanup();
  }
});

test('a script is checked right before it runs, and one changed since the start is written again from the exe', () => {
  const s = scratch();
  try {
    const files = [...APP, ['desktop/window.ps1', Buffer.from('# the window\n')]];
    const { blob } = packApp(files, '1.2.3');
    const app = update.unpack(blob, s.at('app'));
    const said = [];
    const file = update.freshFile(app.dir, app.index, blob, 'desktop/window.ps1', (l) => said.push(l));
    assert.equal(file, path.join(app.dir, 'desktop', 'window.ps1'));
    assert.deepEqual(said, [], 'as it was: nothing to do');
    fs.writeFileSync(file, '# changed\n');
    assert.equal(update.freshFile(app.dir, app.index, blob, 'desktop/window.ps1', (l) => said.push(l)), file);
    assert.equal(fs.readFileSync(file, 'utf8'), '# the window\n');
    assert.match(said[0], /desktop\/window\.ps1 had changed since the start/);
    fs.rmSync(file);
    update.freshFile(app.dir, app.index, blob, 'desktop/window.ps1', quiet);
    assert.equal(fs.readFileSync(file, 'utf8'), '# the window\n', 'and one that was removed');
    assert.throws(() => update.freshFile(app.dir, app.index, blob, 'desktop/other.ps1', quiet), /not one of the program/);
  } finally {
    s.cleanup();
  }
});

test('a version is unpacked once, and a newer one takes the older one\'s place', () => {
  const s = scratch();
  try {
    const first = update.unpack(packApp(APP, '1.2.3').blob, s.at('app'));
    // a folder that is complete is used as it is
    assert.equal(update.unpack(packApp(APP, '1.2.3').blob, s.at('app')).dir, first.dir);
    // but one with a file gone, or cut short, is unpacked again
    fs.rmSync(path.join(first.dir, 'package.json'));
    assert.equal(update.unpack(packApp(APP, '1.2.3').blob, s.at('app')).dir, first.dir);
    assert.equal(fs.readFileSync(path.join(first.dir, 'package.json'), 'utf8'), '{"version":"1.2.3"}');
    fs.writeFileSync(path.join(first.dir, 'server', 'main.mjs'), 'cut');
    update.unpack(packApp(APP, '1.2.3').blob, s.at('app'));
    assert.equal(fs.readFileSync(path.join(first.dir, 'server', 'main.mjs'), 'utf8'), 'export const a = 1;\n');
    // the same version with another file in it is another build: a folder of its own
    const other = update.unpack(packApp([...APP, ['extra.txt', Buffer.from('x')]], '1.2.3').blob, s.at('app'));
    assert.notEqual(other.dir, first.dir);
    const next = update.unpack(packApp(APP, '1.2.4').blob, s.at('app'));
    assert.deepEqual(fs.readdirSync(s.at('app')), [path.basename(next.dir)], 'the older folders are removed');
    // a folder a start left half written (it was cut off) is written anew
    fs.rmSync(path.join(next.dir, '.complete'));
    fs.writeFileSync(path.join(next.dir, 'package.json'), 'half');
    assert.equal(update.unpack(packApp(APP, '1.2.4').blob, s.at('app')).dir, next.dir);
    assert.equal(fs.readFileSync(path.join(next.dir, 'package.json'), 'utf8'), '{"version":"1.2.3"}');
  } finally {
    s.cleanup();
  }
});

test('an app with a damaged file is not unpacked, and one stored without deflating is', () => {
  const s = scratch();
  try {
    const { blob, index } = packApp(APP, '1.2.3');
    const damaged = altered(blob, (i) => { i.files[1][3] = '0'.repeat(64); });
    assert.throws(() => update.unpack(damaged, s.at('app')), /The program file is damaged \(server\/main\.mjs\)/);
    assert.equal(s.has('app', `1.2.3-${index.hash.slice(0, 12)}`), false, 'no folder that looks complete');
    const plain = altered(blob, (i) => {
      i.deflated = false;
      return Buffer.concat(APP.map(([, buf]) => buf));
    });
    const app = update.unpack(plain, s.at('plain'));
    assert.deepEqual(fs.readFileSync(path.join(app.dir, 'server', 'main.mjs')), APP[1][1]);
  } finally {
    s.cleanup();
  }
});

test('a rename Windows refuses for a moment is tried again, and any other failure is one at once', (t) => {
  const s = scratch();
  try {
    s.file('from/a.txt', 'x');
    const rename = fs.renameSync;
    let refused = 2;
    t.mock.method(fs, 'renameSync', (from, to) => {
      if (refused-- > 0) throw Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' });
      return rename(from, to);
    });
    const waited = [];
    update.renameWhenFree(s.at('from'), s.at('to'), (ms) => waited.push(ms));
    assert.equal(s.read('to', 'a.txt'), 'x');
    assert.equal(refused, -1, 'two refusals, then it went through');
    assert.deepEqual(waited, [250, 250], 'a pause before each try again');
    let tries = 0;
    t.mock.method(fs, 'renameSync', () => {
      tries++;
      throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
    });
    assert.throws(() => update.renameWhenFree(s.at('nothing'), s.at('to2')), /ENOENT/);
    assert.equal(tries, 1);
  } finally {
    s.cleanup();
  }
});

test('an update puts the new exe in the old one\'s place, keeps the old one beside it, and starts the new one', async () => {
  const s = scratch();
  try {
    const target = s.file('RumbleTracker.exe', 'version 1');
    const exe = s.file('download/RumbleTracker.exe', 'version 2');
    s.file('RumbleTracker.exe.old', 'a version from before');
    const { start, started } = starter();
    assert.equal(update.hasPrevious(target), true);
    await update.updateTo({ target, exe, version: '2.0.0', sha256: sum('version 2'), args: ['--after-update=1:8765'], start, say: quiet });
    assert.equal(s.read('RumbleTracker.exe'), 'version 2');
    assert.equal(s.read('RumbleTracker.exe.old'), 'version 1');
    assert.equal(s.read('download', 'RumbleTracker.exe'), 'version 2', 'the download stays');
    assert.deepEqual(started.map((p) => [p.file, p.args]), [[target, ['--after-update=1:8765']]]);
    assert.equal(started[0].child.unrefed, true, 'the tracker does not wait for the new one');
    // the new one, once it runs, removes what the update left
    update.removeLeftovers(target);
    assert.equal(s.has('RumbleTracker.exe.old'), false);
    assert.equal(update.hasPrevious(target), false);
  } finally {
    s.cleanup();
  }
});

test('an update whose first rename is refused leaves no 100 MB copy beside the exe, and one from before is removed first', async () => {
  const s = scratch();
  try {
    const target = s.file('RumbleTracker.exe', 'version 1');
    const exe = s.file('download/RumbleTracker.exe', 'version 2');
    s.file('RumbleTracker.exe.new', 'half of an update that was cut off');
    // (the exe can't be renamed: a virus scanner or a program has it open in a way Windows does not allow it)
    const refusing = { ...fs, renameSync: (from, to) => {
      if (from === target) throw Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' });
      return fs.renameSync(from, to);
    } };
    const none = starter();
    await assert.rejects(update.updateTo({ target, exe, version: '2.0.0', sha256: sum('version 2'), args: [], start: none.start,
      say: quiet, files: refusing }), /could not be replaced/);
    assert.equal(s.read('RumbleTracker.exe'), 'version 1');
    assert.equal(s.has('RumbleTracker.exe.new'), false, 'the copy that was written is not left');
    assert.equal(s.has('RumbleTracker.exe.old'), false);
    assert.equal(none.started.length, 0);
  } finally {
    s.cleanup();
  }
});

test('a new exe that is not whole in its place after the update is taken for a failed one, and the old one is put back', async () => {
  const s = scratch();
  try {
    const target = s.file('RumbleTracker.exe', 'version 1');
    const exe = s.file('download/RumbleTracker.exe', 'version 2');
    // (a scanner quarantines or cuts the new file the moment it takes its name)
    const cutting = { ...fs, renameSync: (from, to) => {
      fs.renameSync(from, to);
      if (to === target && from.endsWith('.new')) fs.truncateSync(target, 3);
    } };
    const said = [];
    const none = starter();
    await assert.rejects(update.updateTo({ target, exe, version: '2.0.0', sha256: sum('version 2'), args: [], start: none.start,
      say: (line) => said.push(line), files: cutting }), /could not be replaced/);
    assert.equal(s.read('RumbleTracker.exe'), 'version 1', 'the old one is back');
    assert.equal(none.started.length, 0, 'nothing broken is started');
    assert.ok(said.some((line) => /not whole/.test(line)), said.join('|'));
  } finally {
    s.cleanup();
  }
});

test('a download that is not the file that was checked is not installed', async () => {
  const s = scratch();
  try {
    const target = s.file('RumbleTracker.exe', 'version 1');
    const exe = s.file('download/RumbleTracker.exe', 'version 2 but changed');
    const { start, started } = starter();
    await assert.rejects(update.updateTo({ target, exe, version: '2.0.0', sha256: sum('version 2'), args: [], start, say: quiet }),
      /changed before it was installed/);
    assert.equal(s.read('RumbleTracker.exe'), 'version 1');
    assert.equal(s.has('RumbleTracker.exe.old'), false);
    assert.equal(started.length, 0);
  } finally {
    s.cleanup();
  }
});

test('an update that can\'t be made leaves the exe as it was, and says why', async () => {
  const s = scratch();
  try {
    const target = s.file('RumbleTracker.exe', 'version 1');
    const said = [];
    // the new exe is not there to copy
    const none = starter();
    await assert.rejects(update.updateTo({ target, exe: s.at('download', 'missing.exe'), version: '2.0.0', sha256: sum('version 2'),
      args: [],
      start: none.start, say: (line) => said.push(line) }), /could not be replaced\. Download version 2\.0\.0/);
    assert.equal(s.read('RumbleTracker.exe'), 'version 1');
    assert.equal(s.has('RumbleTracker.exe.old'), false);
    assert.equal(none.started.length, 0, 'nothing is started');
    // the new exe can't be started
    const exe = s.file('download/RumbleTracker.exe', 'version 2');
    const broken = starter('spawn UNKNOWN');
    await assert.rejects(update.updateTo({ target, exe, version: '2.0.0', sha256: sum('version 2'), args: [], start: broken.start,
      say: (line) => said.push(line) }), /could not be started\. Download it from GitHub Releases/);
    assert.equal(s.read('RumbleTracker.exe'), 'version 1');
    assert.equal(s.has('RumbleTracker.exe.old'), false);
    assert.equal(said.length, 2, 'each failure is in the log');
    assert.ok(said[0].includes('ENOENT') && said[1].includes('spawn UNKNOWN'), 'with what went wrong');
  } finally {
    s.cleanup();
  }
});

test('a new version that can\'t start puts the previous one back and starts it', () => {
  const s = scratch();
  try {
    const target = s.file('RumbleTracker.exe', 'version 2');
    s.file('RumbleTracker.exe.old', 'version 1');
    s.file('RumbleTracker.exe.failed', 'a failed one from before');
    const { start, started } = starter();
    const child = update.restorePrevious({ target, args: ['--after-update=2:8765', '--restored'], start });
    assert.equal(child, started[0].child);
    assert.equal(s.read('RumbleTracker.exe'), 'version 1');
    assert.equal(s.read('RumbleTracker.exe.failed'), 'version 2');
    assert.equal(s.has('RumbleTracker.exe.old'), false);
    assert.deepEqual([started[0].file, started[0].args], [target, ['--after-update=2:8765', '--restored']]);
    // the previous one, running again, removes the failed one
    update.removeLeftovers(target);
    assert.equal(s.has('RumbleTracker.exe.failed'), false);
    // with no previous exe there is no way back: it throws, and nothing is started
    const alone = starter();
    assert.throws(() => update.restorePrevious({ target, args: [], start: alone.start }));
    assert.equal(alone.started.length, 0);
  } finally {
    s.cleanup();
  }
});

test('the new exe is written whole beside the old one, and a write that fails leaves the old one in place', async () => {
  const s = scratch();
  try {
    const target = s.file('RumbleTracker.exe', 'version 1');
    const exe = s.file('download/RumbleTracker.exe', 'version 2');
    const { start } = starter();
    await update.updateTo({ target, exe, version: '2.0.0', sha256: sum('version 2'), args: [], start, say: quiet });
    assert.equal(s.read('RumbleTracker.exe'), 'version 2');
    assert.equal(s.has('RumbleTracker.exe.new'), false, 'nothing is left beside it');
    // a disk that stops the write: the exe in its place has not been touched, and nothing is left beside it
    const failing = s.file('RumbleTracker2.exe', 'version 1');
    const real = fs.writeFileSync;
    fs.writeFileSync = () => { throw Object.assign(new Error('no space'), { code: 'ENOSPC' }); };
    try {
      await assert.rejects(update.updateTo({ target: failing, exe, version: '2.0.0', sha256: sum('version 2'), args: [], start,
        say: quiet }), /could not be replaced/);
    } finally {
      fs.writeFileSync = real;
    }
    assert.equal(s.read('RumbleTracker2.exe'), 'version 1');
    assert.deepEqual([s.has('RumbleTracker2.exe.new'), s.has('RumbleTracker2.exe.old')], [false, false]);
  } finally {
    s.cleanup();
  }
});

test('an unpack that fails leaves no half written folder, and earlier ones are swept', () => {
  const s = scratch();
  try {
    fs.mkdirSync(s.at('app', '9.9.9-abc.tmp-123'), { recursive: true });
    fs.writeFileSync(s.at('app', '9.9.9-abc.tmp-123', 'half.txt'), 'x');
    const real = fs.writeFileSync;
    fs.writeFileSync = (file, ...rest) => {
      if (String(file).endsWith('main.mjs')) throw Object.assign(new Error('no space'), { code: 'ENOSPC' });
      return real(file, ...rest);
    };
    try {
      assert.throws(() => update.unpack(packApp(APP, '1.2.3').blob, s.at('app')), (e) => e.code === 'ENOSPC');
    } finally {
      fs.writeFileSync = real;
    }
    assert.deepEqual(fs.readdirSync(s.at('app')), [], 'the half folder of this try and the one of an earlier try are gone');
  } finally {
    s.cleanup();
  }
});

test('the old exe stops only once the new one says it runs; one that does not is ended and the old one put back', async () => {
  const s = scratch();
  try {
    const target = s.file('RumbleTracker.exe', 'version 1');
    const exe = s.file('download/RumbleTracker.exe', 'version 2');
    const notes = s.at('notes');
    // a new version that says it runs, as its launcher does first
    const ok = starter();
    const told = update.updateTo({ target, exe, version: '2.0.0', sha256: sum('version 2'), args: [], start: ok.start, say: quiet,
      runs: () => update.waitForRun(notes, 4242, { ms: 1000, every: 5 }) });
    setTimeout(() => update.sayItRuns(notes, 4242), 20);
    await told;
    assert.equal(s.read('RumbleTracker.exe'), 'version 2');
    assert.equal(fs.existsSync(path.join(notes, 'update-runs-4242')), false, 'the note is taken away once read');
    // one that never says so
    fs.writeFileSync(target, 'version 1');
    fs.rmSync(`${target}.old`, { force: true });
    const silent = starter();
    let killed = false;
    const said = [];
    await assert.rejects(update.updateTo({ target, exe, version: '2.0.0', sha256: sum('version 2'), args: [],
      start: (file, args) => {
        const child = silent.start(file, args);
        child.kill = () => { killed = true; };
        return child;
      }, say: (l) => said.push(l), runs: () => update.waitForRun(notes, 4243, { ms: 30, every: 5 }) }),
    /did not start, so this version keeps running/);
    assert.equal(killed, true);
    assert.equal(s.read('RumbleTracker.exe'), 'version 1', 'the old exe is back in its place');
    assert.equal(s.has('RumbleTracker.exe.old'), false);
    assert.match(said.join('\n'), /did not say it runs/);
  } finally {
    s.cleanup();
  }
});

test('a new version that ends without saying it runs is not waited for', async () => {
  const notes = fs.mkdtempSync(path.join(os.tmpdir(), 'rt-notes-'));
  try {
    const child = Object.assign(new EventEmitter(), { exitCode: null, signalCode: null });
    const started = Date.now();
    const waiting = update.waitForRun(notes, 4250, { ms: 60_000, every: 5, child });
    setTimeout(() => child.emit('exit', 1), 20);
    assert.equal(await waiting, false);
    assert.ok(Date.now() - started < 5000, 'given up on when it ends, not after the whole wait');
    // one that said so just before it ended counts as running
    const other = Object.assign(new EventEmitter(), { exitCode: null, signalCode: null });
    update.sayItRuns(notes, 4251);
    other.emit('exit', 0);
    assert.equal(await update.waitForRun(notes, 4251, { ms: 60_000, every: 5, child: other }), true);
    // and one that had already ended before the wait began
    const gone = Object.assign(new EventEmitter(), { exitCode: 1, signalCode: null });
    assert.equal(await update.waitForRun(notes, 4252, { ms: 60_000, every: 5, child: gone }), false);
  } finally {
    fs.rmSync(notes, { recursive: true, force: true });
  }
});
