// The launcher's part that keeps to one tracker at a time (desktop/launcher/start.cjs): the ports, looked at with
// small servers standing in for a tracker and for another program, and the lock of a start that is under way, in a
// temporary folder with made-up process ids.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import start from '../desktop/launcher/start.cjs';
import talk from '../desktop/talk.cjs';
import { TASKLIST } from '../server/platform/windows/system.mjs';
import { scratchDir, freePort } from './helpers.mjs';

const REPO = 'someone/a-tracker';
/** A server on a port of its own that answers every request with `answer(req, res)`. Resolves to { port, close }. */
function serve(answer) {
  return new Promise((resolve) => {
    const server = http.createServer(answer);
    server.listen(0, '127.0.0.1', () => resolve({ port: server.address().port,
      close: () => new Promise((done) => { server.close(done); server.closeAllConnections(); }) }));
  });
}
const tracker = (repo = REPO, seen = []) => serve((req, res) => {
  seen.push(`${req.method} ${req.url} ${req.headers['content-type'] || ''}`.trim());
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ repo }));
});
const otherProgram = () => serve((req, res) => res.end('<html>hello</html>'));
const scratch = () => scratchDir('rt-start-');

test('a port is told apart: this tracker, another program, or free', async () => {
  const [mine, theirs, web, free] = [await tracker(), await tracker('someone/else'), await otherProgram(), await freePort()];
  try {
    assert.equal(await start.probe(mine.port, REPO), 'tracker');
    assert.equal(await start.probe(theirs.port, REPO), 'other', 'a tracker of another repository is another program');
    assert.equal(await start.probe(web.port, REPO), 'other');
    assert.equal(await start.probe(free, REPO), 'free');
    assert.equal(await start.canListen(free), true);
    assert.equal(await start.canListen(web.port), false);
  } finally {
    await Promise.all([mine.close(), theirs.close(), web.close()]);
  }
});

test('a running tracker\'s port is found wherever it is in the range, else the first port that is free', async () => {
  const [mine, web, free, free2] = [await tracker(), await otherProgram(), await freePort(), await freePort()];
  try {
    assert.deepEqual(await start.findPort([free, web.port, mine.port], REPO), { running: true, port: mine.port });
    assert.deepEqual(await start.findPort([web.port, free, free2], REPO), { running: false, port: free });
    assert.deepEqual(await start.findPort([web.port], REPO), { running: false, port: null }, 'every port is taken');
  } finally {
    await Promise.all([mine.close(), web.close()]);
  }
});

test('a running tracker is asked to show its window, and a line says when it didn\'t', async () => {
  const seen = [];
  const mine = await tracker(REPO, seen);
  const refuses = await serve((req, res) => {
    res.writeHead(403);
    res.end();
  });
  // (a tracker that is closing says so: server/http/basics.mjs)
  const closing = await serve((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ stopping: true }));
  });
  const said = [];
  try {
    assert.equal(await start.askRunningToShow(mine.port, (line) => said.push(line)), 'shown');
    assert.deepEqual(seen, ['POST /api/show-window application/json']);
    assert.deepEqual(said, []);
    assert.equal(await start.askRunningToShow(refuses.port, (line) => said.push(line)), 'no answer');
    assert.match(said[0], /didn't show its window \(HTTP 403\)/);
    assert.equal(await start.askRunningToShow(await freePort(), (line) => said.push(line)), 'no answer');
    assert.match(said[1], /didn't answer/);
    assert.equal(await start.askRunningToShow(closing.port, (line) => said.push(line)), 'stopping');
  } finally {
    await Promise.all([mine.close(), refuses.close(), closing.close()]);
  }
});

test('a process is the tracker when it runs under the tracker\'s name', { skip: process.platform !== 'win32' && 'Windows only' }, () => {
  const name = path.basename(process.execPath);
  assert.equal(start.trackerRuns(process.pid, TASKLIST, name), true);
  assert.equal(start.trackerRuns(process.pid, TASKLIST, 'RumbleTracker-NoSuch.exe'), false, 'another program has that id now');
  // (4194300 is above the ids Windows gives out)
  assert.equal(start.trackerRuns(4194300, TASKLIST, name), false, 'no such process');
  assert.equal(start.trackerRuns(process.pid, path.join(os.tmpdir(), 'no-tasklist.exe'), name), true, 'not told: taken as it');
});

test('a second start does not go on while a first one is under way, and can ask it to show its window', () => {
  const s = scratch();
  try {
    const running = new Set([111, 222]);
    const lock = (pid) => start.startLock({ dir: s.at('launcher'), pid, isTracker: (other) => running.has(other) });
    const first = lock(111), second = lock(222);
    // a request left for a start that ended is not for this one
    fs.mkdirSync(s.at('launcher'));
    fs.writeFileSync(s.at('launcher', 'show'), '');
    assert.equal(first.take(), true);
    assert.equal(fs.readFileSync(s.at('launcher', 'starting.lock'), 'utf8'), '111');
    assert.equal(first.showAsked(), false);

    assert.equal(second.take(), false);
    assert.equal(second.other, 111);
    second.askToShow();
    assert.equal(first.showAsked(), true);
    assert.equal(first.showAsked(), false, 'the request is taken once');
    // only the start that holds the lock lets go of it
    second.drop();
    assert.equal(fs.existsSync(s.at('launcher', 'starting.lock')), true);
    first.drop();
    assert.equal(fs.existsSync(s.at('launcher', 'starting.lock')), false);
    assert.equal(second.take(), true);
    assert.equal(first.take(), false);
  } finally {
    s.cleanup();
  }
});

test('a lock left by a start that ended is taken over', () => {
  const s = scratch();
  try {
    const dir = s.at('launcher');
    fs.mkdirSync(dir);
    const take = (left, isTracker) => {
      fs.writeFileSync(path.join(dir, 'starting.lock'), left);
      const lock = start.startLock({ dir, pid: 333, isTracker });
      return [lock.take(), fs.readFileSync(path.join(dir, 'starting.lock'), 'utf8')];
    };
    assert.deepEqual(take('999', () => false), [true, '333'], 'its process is gone, or is another program now');
    assert.deepEqual(take('not a number', () => true), [true, '333']);
    assert.deepEqual(take('333', () => true), [true, '333'], 'this start\'s own id, from an earlier process of that id');
    assert.deepEqual(take('999', () => true), [false, '999']);
    // nowhere to leave a lock (its folder can't be made): the start goes on without one
    fs.writeFileSync(s.at('a-file'), 'x');
    const nowhere = start.startLock({ dir: s.at('a-file', 'launcher'), pid: 333, isTracker: () => true });
    assert.equal(nowhere.take(), true);
    nowhere.askToShow();
    assert.equal(nowhere.showAsked(), false);
    nowhere.drop();
  } finally {
    s.cleanup();
  }
});

test('a port that is slow to answer is asked once more before it is taken for another program', async () => {
  let asked = 0;
  const slow = await serve((req, res) => {
    // (the first ask gets no answer in time; the second one does)
    if (++asked === 1) return;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ repo: REPO }));
  });
  try {
    assert.equal(await start.probe(slow.port, REPO, 100), 'silent');
    assert.equal(await start.probe(slow.port, REPO, 100), 'tracker');
  } finally {
    await slow.close();
  }
});

test('one tracker per data folder: a second is told who holds it, and a lock left by one that is gone is taken over', () => {
  const s = scratch();
  try {
    const running = new Set([111]);
    const lock = (pid, port) => start.trackerLock({ dir: s.at('data'), pid, port, isTracker: (p) => running.has(p) });
    const first = lock(111, 8765);
    assert.equal(first.take(), null);
    assert.deepEqual(JSON.parse(s.read('data', 'tracker.lock')), { pid: 111, port: 8765 });
    assert.deepEqual(lock(222, 8766).take(), { pid: 111, port: 8765 });
    lock(222, 8766).drop(); // (not its own: left alone)
    assert.equal(s.has('data', 'tracker.lock'), true);
    running.delete(111); // the first one ended without letting go
    const second = lock(222, 8766);
    assert.equal(second.take(), null);
    assert.deepEqual(JSON.parse(s.read('data', 'tracker.lock')), { pid: 222, port: 8766 });
    second.moveTo(8770); // (the server's port was taken at the last moment: launcher/run.cjs, portTaken)
    assert.deepEqual(JSON.parse(s.read('data', 'tracker.lock')), { pid: 222, port: 8770 });
    lock(333, 8771).moveTo(8772); // (not its own: left alone)
    assert.deepEqual(JSON.parse(s.read('data', 'tracker.lock')), { pid: 222, port: 8770 });
    second.drop();
    assert.equal(s.has('data', 'tracker.lock'), false);
    // a damaged lock holds nothing
    s.file('data/tracker.lock', '{ cut');
    assert.equal(lock(333, 1).take(), null);
  } finally {
    s.cleanup();
  }
});

// what a tracker answers without the key: whose it is is two short hashes
const ME = { version: '0.7.17', user: 'aaaa', exe: 'eeee' };
const answering = (appVersion, owner) => serve((req, res) => {
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ repo: REPO, appVersion, ...(owner ? { owner } : {}) }));
});
const QUIT = 'Quit it from the tray first, then start this one.';

test('a tracker is handed over to only when it is this user\'s, of this version and from this exe', async () => {
  const same = await answering('0.7.17', { user: 'aaaa', exe: 'eeee' });
  const other = await answering('0.7.12', { user: 'aaaa', exe: 'eeee' });
  const copy = await answering('0.7.17', { user: 'aaaa', exe: 'ffff' });
  const before = await answering('0.7.16');
  try {
    assert.equal(await start.refusalAt(same.port, REPO, ME), null);
    assert.equal(await start.refusalAt(other.port, REPO, ME), `Rumble Collection Tracker 0.7.12 is already running. ${QUIT}`);
    assert.equal(await start.refusalAt(copy.port, REPO, ME),
      `Rumble Collection Tracker 0.7.17 is already running from another folder. ${QUIT}`);
    assert.equal(await start.refusalAt(before.port, REPO, ME),
      `Rumble Collection Tracker 0.7.16 is already running. ${QUIT} If you don't see it in your tray, another user of this PC `
      + 'is running it.');
    // of two that run, the one to hand over to is taken
    assert.deepEqual(await start.findPort([other.port, same.port], REPO, ME), { running: true, port: same.port });
    assert.deepEqual(await start.findPort([copy.port, other.port], REPO, ME), { running: true, port: copy.port });
  } finally {
    await Promise.all([same.close(), other.close(), copy.close(), before.close()]);
  }
});

test('another Windows user\'s tracker is passed by, as any other program is', async () => {
  const theirs = await answering('0.7.17', { user: 'bbbb', exe: 'eeee' });
  const free = await freePort();
  try {
    assert.equal(await start.probe(theirs.port, REPO, undefined, ME), 'other');
    assert.deepEqual(await start.findPort([theirs.port, free], REPO, ME), { running: false, port: free });
  } finally {
    await theirs.close();
  }
});

test('the tracker says whose it is without the key, as hashes and never as names or paths', async () => {
  const { startTracker } = await import('./tracker-server.mjs');
  const tracker = await startTracker({ key: 'k'.repeat(32) });
  try {
    const answer = await fetch(`${tracker.base}/api/report`).then((r) => r.text());
    const { owner } = JSON.parse(answer);
    assert.match(owner.user, /^[0-9a-f]{16}$/);
    assert.match(owner.exe, /^[0-9a-f]{16}$/);
    assert.notEqual(owner.user, owner.exe);
    for (const part of [os.homedir(), process.execPath, path.basename(os.homedir())]) {
      assert.ok(!answer.toLowerCase().includes(part.toLowerCase()), 'no path or name');
    }
    // the launcher works out the same two for itself
    const mine = talk.ownerOf(os.homedir(), process.execPath);
    assert.deepEqual(owner, mine);
  } finally {
    await tracker.stop();
  }
});

test('a running tracker is told which tab to show when a notification was clicked', async () => {
  const bodies = [];
  const mine = await serve((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      bodies.push(body);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{}');
    });
  });
  try {
    await start.askRunningToShow(mine.port, () => {}, 'calendar');
    await start.askRunningToShow(mine.port, () => {});
    assert.deepEqual(bodies.map((b) => JSON.parse(b)), [{ tab: 'calendar' }, {}]);
  } finally {
    await mine.close();
  }
});
