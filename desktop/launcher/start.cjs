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

// How long a port may take to answer: a tracker that is busy (a scan, a backup, a PC waking up) may be slow, so a
// port that says nothing in the first wait is asked once more, for longer, before it is taken for another program's.
const PROBE_MS = 3000;
const SLOW_PROBE_MS = 10000;

/**
 * What a port answers to GET /api/report: { report } (what it said, when that is JSON), or { state }: 'free', 'other',
 * or 'silent' (it took the connection but said nothing within `wait` ms).
 */
function ask(port, wait) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/api/report', headers: { host: `localhost:${port}` }, timeout: wait }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { if (body.length < 65536) body += c; });
      res.on('end', () => {
        try {
          resolve({ report: JSON.parse(body) });
        } catch {
          resolve({ state: 'other' });
        }
      });
    });
    let silent = false;
    req.on('timeout', () => {
      silent = true;
      req.destroy(new Error('timeout'));
    });
    req.on('error', (e) => resolve({ state: silent ? 'silent' : e.code === 'ECONNREFUSED' ? 'free' : 'other' }));
  });
}

/**
 * What is at a port: 'tracker' (a tracker of the repository `repo` answers there), 'free', 'other' or 'silent'. With
 * `me` (this start's { version, user, exe }), another Windows user's tracker is 'other'. One that doesn't say whose it
 * is (an earlier version) is a tracker.
 */
async function probe(port, repo, wait = PROBE_MS, me = null) {
  const { report, state } = await ask(port, wait);
  if (state) return state;
  if (report?.repo !== repo) return 'other';
  return me && report.owner && report.owner.user !== me.user ? 'other' : 'tracker';
}

/**
 * Why this start can't hand over to the tracker at `port`, in words for the player, or null when it can: it is of this
 * version and from this exe (or it no longer answers).
 */
async function refusalAt(port, repo, me) {
  const { report } = await ask(port, PROBE_MS);
  if (report?.repo !== repo) return null;
  const { appVersion, owner } = report;
  if (owner && appVersion === me.version && owner.exe === me.exe) return null;
  const running = `Rumble Collection Tracker${appVersion ? ` ${appVersion}` : ''} is already running`;
  const elsewhere = owner && appVersion === me.version ? ' from another folder' : '';
  const unseen = owner ? '' : ' If you don\'t see it in your tray, another user of this PC is running it.';
  return `${running}${elsewhere}. Quit it from the tray first, then start this one.${unseen}`;
}

/** probe, with a port that is silent asked once more for longer: then it is 'tracker', 'free' or 'other'. */
async function probeTwice(port, repo, me = null) {
  const first = await probe(port, repo, PROBE_MS, me);
  if (first !== 'silent') return first;
  const again = await probe(port, repo, SLOW_PROBE_MS, me);
  return again === 'silent' ? 'other' : again;
}

/** Whether the port can be bound (Windows may reserve ranges, e.g. for Hyper-V). */
function canListen(port) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once('error', () => resolve(false));
    s.listen(port, '127.0.0.1', () => s.close(() => resolve(true)));
  });
}

/**
 * A running tracker's port among `ports`, else the first usable one: { running, port } (port null when none is). With
 * more than one running, one that can be handed over to (see refusalAt) is taken first.
 */
async function findPort(ports, repo, me = null) {
  const states = await Promise.all(ports.map((p) => probeTwice(p, repo, me)));
  const running = ports.filter((p, i) => states[i] === 'tracker');
  if (me && running.length > 1) {
    for (const port of running) if (!await refusalAt(port, repo, me)) return { running: true, port };
  }
  if (running.length) return { running: true, port: running[0] };
  for (const [i, p] of ports.entries()) if (states[i] === 'free' && await canListen(p)) return { running: false, port: p };
  return { running: false, port: null };
}

/**
 * Asks the tracker at `port` to show its window (POST /api/show-window). Resolves to 'shown', 'stopping' (it is
 * closing: server/http/basics.mjs) or 'no answer'; `say` gets a line when it didn't show it. A `tab` (a notification's
 * link names one) is the tab the page is to open.
 */
function askRunningToShow(port, say = console.log, tab = '') {
  return new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port, path: '/api/show-window', method: 'POST', timeout: 5000,
      headers: { host: `localhost:${port}`, 'content-type': 'application/json' } }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (d) => { body += d; });
      res.on('end', () => {
        if (res.statusCode !== 200) {
          say(`The running tracker didn't show its window (HTTP ${res.statusCode})`);
          return resolve('no answer');
        }
        let answer = null;
        try {
          answer = JSON.parse(body);
        } catch {
          // an earlier version's answer, or none: it showed it
        }
        resolve(answer?.stopping ? 'stopping' : 'shown');
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', (e) => {
      say(`The running tracker didn't answer: ${e.message}`);
      resolve('no answer');
    });
    req.end(JSON.stringify(tab ? { tab } : {}));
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

/**
 * One tracker per data folder: the one that runs leaves its process id and port in `dir` (tracker.lock) for as long as
 * it runs. Two trackers on one folder would write over each other's files; a second one, on another port (a busy
 * first one that did not answer in time, or a port set by hand), is kept from that. `isTracker(pid)` tells a process
 * that runs and is the tracker; a lock left by one that is gone is taken over.
 */
function trackerLock({ dir, pid = process.pid, port, isTracker }) {
  const file = path.join(dir, 'tracker.lock');
  const read = () => {
    try {
      const v = JSON.parse(fs.readFileSync(file, 'utf8'));
      return Number.isInteger(v?.pid) ? v : null;
    } catch {
      return null;
    }
  };
  return {
    /** The tracker that holds the folder, as { pid, port }, or null when this one now does. */
    take() {
      const held = read();
      if (held && held.pid !== pid && isTracker(held.pid)) return held;
      try {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(file, JSON.stringify({ pid, port }));
      } catch {
        // nowhere to leave it: this one goes on without
      }
      return null;
    },
    /** Notes another port for this tracker when the folder is its own (its first port was taken at the last moment). */
    moveTo(next) {
      if (read()?.pid !== pid) return;
      try {
        fs.writeFileSync(file, JSON.stringify({ pid, port: next }));
      } catch {
        // the port it started with stays noted
      }
    },
    /** Lets the folder go, when it is this tracker's. */
    drop() {
      if (read()?.pid !== pid) return;
      try {
        fs.rmSync(file);
      } catch {
        // gone already
      }
    },
  };
}

/** What a tracker that holds the folder and does not answer gets said. */
const NOT_ANSWERING = 'Another RumbleTracker is already using this folder but is not answering. Quit it from the tray, '
  + 'or end RumbleTracker.exe in Task Manager, then start again.';

module.exports = { probe, refusalAt, probeTwice, canListen, findPort, askRunningToShow, trackerRuns, startLock, trackerLock,
  NOT_ANSWERING, SLOW_PROBE_MS };
