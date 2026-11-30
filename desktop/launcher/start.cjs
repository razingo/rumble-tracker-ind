// One tracker at a time: finding the port a running tracker answers on, or a free one to start on, and keeping a
// second start from going on while a first one is still under way. A part of the launcher (desktop/launcher.cjs) that
// the tests load by itself: the ports to look at, the folder the lock is kept in and what tells a tracker's process
// from another are handed to it.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const { execFileSync } = require('node:child_process');

/** What is at a port: 'tracker' (a tracker of the repository `repo` answers there), 'free' or 'other'. */
function probe(port, repo) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/api/report', headers: { host: `localhost:${port}` }, timeout: 3000 }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { if (body.length < 65536) body += c; });
      res.on('end', () => {
        try {
          resolve(JSON.parse(body).repo === repo ? 'tracker' : 'other');
        } catch {
          resolve('other');
        }
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', (e) => resolve(e.code === 'ECONNREFUSED' ? 'free' : 'other'));
  });
}

/** Whether the port can be bound (Windows may reserve ranges, e.g. for Hyper-V). */
function canListen(port) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once('error', () => resolve(false));
    s.listen(port, '127.0.0.1', () => s.close(() => resolve(true)));
  });
}

/** A running tracker's port among `ports`, else the first usable one: { running, port } (port null when none is). */
async function findPort(ports, repo) {
  const states = await Promise.all(ports.map((p) => probe(p, repo)));
  const running = ports.find((p, i) => states[i] === 'tracker');
  if (running) return { running: true, port: running };
  for (const [i, p] of ports.entries()) if (states[i] === 'free' && await canListen(p)) return { running: false, port: p };
  return { running: false, port: null };
}

/** Asks the tracker at `port` to show its window (POST /api/show-window); `say` gets a line when it didn't. */
function askRunningToShow(port, say = console.log) {
  return new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port, path: '/api/show-window', method: 'POST', timeout: 5000,
      headers: { host: `localhost:${port}`, 'content-type': 'application/json' } }, (res) => {
      res.resume();
      if (res.statusCode !== 200) say(`The running tracker didn't show its window (HTTP ${res.statusCode})`);
      res.on('end', resolve);
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', (e) => {
      say(`The running tracker didn't answer: ${e.message}`);
      resolve();
    });
    req.end('{}');
  });
}

/**
 * Whether the process `pid` runs and is the tracker: one of the name `exe`, as Windows' tasklist (at `tasklist`)
 * tells it. A process that runs is taken as the tracker when tasklist can't be asked.
 */
function trackerRuns(pid, tasklist, exe = path.basename(process.execPath)) {
  try {
    process.kill(pid, 0);
  } catch {
    return false;
  }
  try {
    const out = execFileSync(tasklist, ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'],
      { windowsHide: true, encoding: 'utf8', timeout: 10000 });
    return out.toLowerCase().includes(exe.toLowerCase());
  } catch {
    return true; // not told: taken as the tracker
  }
}

/**
 * One start at a time: a second one, begun while the first still asks where the files go or moves them, would ask and
 * move too. The first leaves its process id in a file in `dir` (starting.lock) until its server answers; a file left
 * by a start that ended otherwise names a process that is gone, or one that is not the tracker (`isTracker(pid)`).
 * A second start can leave the first a request to show its window (an empty file, show): the first has no server to
 * ask yet, and shows its window once it runs, also when it was started in the background.
 */
function startLock({ dir, pid = process.pid, isTracker }) {
  const file = path.join(dir, 'starting.lock');
  const request = path.join(dir, 'show');
  const lock = {
    other: 0, // the start that is under way, when it is not this one
    /** Leaves the start that is under way the request to show its window. */
    askToShow() {
      try {
        fs.writeFileSync(request, '');
      } catch {
        // nowhere to leave it
      }
    },
    /** Whether the window was asked for that way; the request is taken. */
    showAsked() {
      try {
        fs.rmSync(request);
        return true;
      } catch {
        return false;
      }
    },
    /** Lets the next start go on. Only this start's own lock is removed. */
    drop() {
      try {
        if (Number(fs.readFileSync(file, 'utf8')) === pid) fs.rmSync(file);
      } catch {
        // not there
      }
    },
    /** Whether this start may go on: false when another one is under way (`other` is its process id then). */
    take() {
      for (let i = 0; i < 2; i++) {
        try {
          fs.mkdirSync(dir, { recursive: true });
          fs.writeFileSync(file, String(pid), { flag: 'wx' });
          lock.showAsked(); // (one left for a start that ended is not for this one)
          return true;
        } catch (e) {
          if (e.code !== 'EEXIST') return true; // nowhere to leave it: this start goes on without
          let holder = 0;
          try {
            holder = Number(fs.readFileSync(file, 'utf8'));
          } catch {
            // gone again
          }
          if (holder && holder !== pid && isTracker(holder)) {
            lock.other = holder;
            return false;
          }
          fs.rmSync(file, { force: true });
        }
      }
      return true;
    },
  };
  return lock;
}

module.exports = { probe, canListen, findPort, askRunningToShow, trackerRuns, startLock };
