// The launcher's part that keeps to one tracker at a time (desktop/launcher/start.cjs): the ports, looked at with
// small servers standing in for a tracker and for another program, and the lock of a start that is under way, in a
// temporary folder with made-up process ids.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import start from '../desktop/launcher/start.cjs';
import { TASKLIST } from '../server/platform/windows/system.mjs';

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
/** A port nothing listens on. */
const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => {
    const { port } = s.address();
    s.close(() => resolve(port));
  });
});
function scratch() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rt-start-'));
  return { dir, at: (...rel) => path.join(dir, ...rel), cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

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
  const said = [];
  try {
    await start.askRunningToShow(mine.port, (line) => said.push(line));
    assert.deepEqual(seen, ['POST /api/show-window application/json']);
    assert.deepEqual(said, []);
    await start.askRunningToShow(refuses.port, (line) => said.push(line));
    assert.match(said[0], /didn't show its window \(HTTP 403\)/);
    await start.askRunningToShow(await freePort(), (line) => said.push(line));
    assert.match(said[1], /didn't answer/);
  } finally {
    await Promise.all([mine.close(), refuses.close()]);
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
