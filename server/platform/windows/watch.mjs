// Whether Warcraft Rumble is running, without starting a process per check. One PowerShell process looks every
// 2 seconds and writes a line when that changes. It exits with the tracker. In the exe the tray icon's process tells
// (desktop/window.ps1 looks the same way, in its own timer), and this watcher is what the tracker falls back on.
// The lines are the window program's words for it, and they are read the way its lines are (desktop/talk.cjs).
import { spawn, execFile } from 'node:child_process';
import { POWERSHELL, TASKLIST, powershellArgs } from './system.mjs';
import { host } from '../../host.mjs';
import { SECOND } from '../../../web/scripts/lib/constants.js';
import talk from '../../../desktop/talk.cjs';

const GAME = 'WarcraftRumble';
const { gameOn: ON, gameOff: OFF } = talk.WINDOW;
export const RESTART_AFTER = 5 * SECOND; // a watcher that stopped is started again after this
export const FAILURES = 3; // this many stops in a row, with no report between them, and it is given up

// (the check itself, a process of the game's name being there in the player's own Windows session, is these few lines
// here and in desktop/window.ps1:
// each runs in a loop of its own kind, and sharing three lines between two scripts would cost more than it saves)
const SCRIPT = `
$parent = [int]$env:RT_PARENT
$session = [System.Diagnostics.Process]::GetCurrentProcess().SessionId
$last = $null
while ($true) {
  try { [System.Diagnostics.Process]::GetProcessById($parent).Dispose() } catch { exit 0 }
  $found = [System.Diagnostics.Process]::GetProcessesByName($env:RT_GAME)
  $now = if (@($found | Where-Object { $_.SessionId -eq $session }).Length) { $env:RT_ON } else { $env:RT_OFF }
  foreach ($p in $found) { $p.Dispose() }
  if ($now -ne $last) {
    [Console]::Out.WriteLine($now)
    [Console]::Out.Flush()
    $last = $now
  }
  Start-Sleep -Seconds 2
}
`;

/** Starts the watching process, or nothing where there is no Windows to ask. */
function startWatcher() {
  if (process.platform !== 'win32') return null;
  const child = spawn(POWERSHELL, powershellArgs(SCRIPT), { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, RT_PARENT: String(process.pid), RT_GAME: GAME, RT_ON: ON, RT_OFF: OFF } });
  child.unref();
  return child;
}

/**
 * The session numbers in tasklist's CSV output (/FO CSV /NH): one line per process, as "Image","PID","Session
 * Name","Session#","Mem". Resolves to the numbers, as strings.
 */
export const sessionsIn = (csv) => String(csv || '').split(/\r?\n/).map((line) => /^"[^"]*","\d+","[^"]*","(\d+)"/.exec(line)?.[1])
  .filter((n) => n !== undefined);

const tasklist = (args) => new Promise((resolve) => {
  execFile(TASKLIST, args, { windowsHide: true, timeout: 10 * SECOND }, (err, out) => resolve(err ? null : out || ''));
});

/** One check with tasklist (used before the watcher has reported, and if it can't run): the game, in this session. */
export async function gameRunningOnce() {
  if (process.platform !== 'win32') return false;
  const [games, own] = await Promise.all([tasklist(['/FI', `IMAGENAME eq ${GAME}.exe`, '/NH', '/FO', 'CSV']),
    tasklist(['/FI', `PID eq ${process.pid}`, '/NH', '/FO', 'CSV'])]);
  const mine = sessionsIn(own)[0];
  // (the session of this process not known: any game counts, as it did)
  return sessionsIn(games).some((s) => mine === undefined || s === mine);
}

/**
 * Starts watching. onChange(running) is called on the first report and on every change. Returns { running() }:
 * the last known state (null before the first report, or when the watcher failed and checks fall back to tasklist).
 * The watcher is restarted if it stops; after FAILURES stops in a row it gives up (onFail(message)).
 * `start()` starts the watching process and `later(fn, ms)` waits (the real ones, unless a test hands in its own).
 */
export function watchGame(onChange, onFail = () => {}, { start = startWatcher, later = setTimeout } = {}) {
  let state = null;
  let failures = 0;
  const open = () => {
    const child = start();
    if (!child) return;
    talk.eachLine(child.stdout, (line) => {
      if (line !== ON && line !== OFF) return;
      failures = 0;
      const running = line === ON;
      if (running !== state) {
        state = running;
        onChange(running);
      }
    });
    // what it says when it fails, for the reason (the start of it is enough)
    let said = '';
    child.stderr?.setEncoding('utf8').on('data', (d) => {
      if (said.length < 20000) said += d;
    });
    let done = false;
    const stopped = (why) => {
      if (done) return; // 'error' and 'exit' can both fire
      done = true;
      state = null;
      if (++failures >= FAILURES) return onFail(`the game watcher stopped (${why})`);
      later(open, RESTART_AFTER);
    };
    child.on('error', (e) => stopped(e.message));
    // ('close', not 'exit': all it wrote has been read by then)
    child.on('close', (code) => {
      const why = talk.errorLine(said);
      stopped(why ? `exit ${code}: ${why}` : `exit ${code}`);
    });
  };
  open();
  return { running: () => state };
}

/**
 * In the exe the tray icon's process reports whether the game runs (host.mjs), so no second process is needed. If
 * those reports stop, the tracker starts its own watcher. Same interface as watchGame. `tray` is where the reports come
 * from and `watch` the tracker's own watcher (the real ones, unless a test hands in its own).
 */
export function watchGameFromTray(onChange, onFail = () => {}, { tray = host.onGame.bind(host), watch = watchGame } = {}) {
  let state = null;
  let own = null;
  tray((running) => {
    if (own) return;
    state = running;
    onChange(running);
  }, () => {
    if (own) return;
    state = null;
    own = watch(onChange, onFail);
  });
  return { running: () => (own ? own.running() : state) };
}
