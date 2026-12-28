// Entry point of RumbleTracker.exe (Node.js single executable application), built by tools/build-release.mjs.
//
// Everything the tracker keeps is in one folder named RumbleTracker: in %LOCALAPPDATA% unless the user picked
// another place, on the first start or in Settings. In it: data (the user's data and what is read from the game), app
// (the program's files) and the window's WebView2 data. A note in %APPDATA%\RumbleTracker says where the folder is.
// The app's files are embedded as one asset and unpacked per version to the folder's app; a CommonJS helper imports
// the server from there (a single executable cannot import ES modules from disk).
//
// The exe has no console. The page opens in a window of its own: desktop/window.ps1 shows it with WebView2 (Windows'
// embeddable Chromium) and holds the tray icon too. Without WebView2 it only shows how to install it, and closing that
// stops the tracker. Output goes to tracker.log; start-up errors are shown in a message box.
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile, execFileSync, spawn } = require('node:child_process');
const { createRequire } = require('node:module');
const { setTimeout: sleep } = require('node:timers/promises');
const { pathToFileURL } = require('node:url');
const sea = require('node:sea');
// The launcher's parts (desktop/launcher). An exe starts from one file: tools/join-launcher.mjs puts them into it.
// The tracker's folder:
const { FOLDER_NAME, locate: findFolder, warnIfShared, readNote } = require('./launcher/folder.cjs');
const { folderRisk } = require('./launcher/folder-risk.cjs');
// Its own pop-ups, and how PowerShell is given a script:
const { createPopups, lockedDown, LOCKED, psArgs, PS_RUN_FILE } = require('./launcher/popup.cjs');
const { freshExePath } = require('./launcher/fresh-exe.cjs');
const integration = require('./launcher/integrate.cjs');
const throwaway = require('./launcher/throwaway.cjs');
// The look, which the pop-ups and the window are handed (RT_LOOK), and the folder pickers' rules (RT_PICKER):
const { lookForScripts } = require('./look.cjs');
const { pickerForScripts } = require('./picker.cjs');
// The words the window program says to the page and to the launcher (RT_TALK):
const { talkForScripts, errorLine, ownerOf } = require('./talk.cjs');
// The program's own files, unpacked from this exe and replaced by an update:
const update = require('./launcher/update.cjs');
// One tracker at a time: the ports, and the lock of a start that is under way:
const start = require('./launcher/start.cjs');
// The window program, kept running:
const { keepWindow } = require('./launcher/window.cjs');
// The log:
const { createLog } = require('./launcher/log.cjs');
// The order of a start, and stopping (with a roll back after a failed update) when it fails:
const { runStart, portTaken, createStop, TRY_AGAIN } = require('./launcher/run.cjs');
// The ports it may use, from RUMBLE_PORT and RUMBLE_FIRST_PORT:
const { portsFrom } = require('./launcher/ports.cjs');
// The variables only tests and source runs set, taken out of the environment before anything reads it, and the time
// zone the tracker set itself, taken out for the window:
const { clearTestSwitches, withoutOwnZone } = require('./launcher/env.cjs');

const TITLE = 'Rumble Collection Tracker';
// First free port from 8765 to 8784; RUMBLE_PORT forces one, RUMBLE_FIRST_PORT moves the range (launcher/ports.cjs)
// The common name PORT is not read, as another program's shell may set it. The variables that only the tests of the
// window scripts set, those that point the server at another data folder, repository, Python or game folder (for
// source runs), and those the launcher sets itself for what it starts, are not passed on from outside.
clearTestSwitches(process.env);
const PORTS = portsFrom(process.env);
let PORT = PORTS[0];
// (the window is opened with a key made for this start, which the API wants back: server/guard.mjs)
const KEY = require('node:crypto').randomBytes(16).toString('hex');
let PAGE = `http://127.0.0.1:${PORT}/?k=${KEY}`;
const usePort = (p) => {
  PORT = p;
  PAGE = `http://127.0.0.1:${p}/?k=${KEY}`;
  folderLock?.moveTo(p); // (once this tracker holds its folder: a port taken at the last moment, see startServer)
};
// A click on a notification starts the exe with its link (rumble-tracker:open?tab=calendar). Its text can come from
// outside (any web page may open such a link), so when there is a link it is the only argument that counts, and only
// the tab it names is taken from it: no flag can be passed along in it.
const LINK = integration.linkInArgs(process.argv.slice(2)); // (the one place the arguments are read as they are)
const LINK_TAB = integration.tabOfLink(LINK);
const ARGV = LINK ? [] : process.argv.slice(2);
const args = new Set(ARGV);
// --background (used by Start with Windows) starts with only the tray icon
const NO_WINDOW = args.has('--background');
// --after-update=<pid>:<port>: started by an app update; waits for the old instance (pid) to stop
const afterUpdate = (() => {
  const m = /^--after-update=(\d+):(\d+)$/.exec(ARGV.find((a) => a.startsWith('--after-update=')) || '');
  return m ? { pid: Number(m[1]), port: Number(m[2]) } : null;
})();
// The first thing a version started by an update does: it says it runs, and the old one stops only then
// (launcher/update.cjs). Before anything else, as anything else may fail; a failure after this is rolled back below.
const RUN_NOTES = path.join(os.tmpdir(), 'RumbleTracker-launcher');
if (afterUpdate) update.sayItRuns(RUN_NOTES, afterUpdate.pid);
// --restart=<pid>: started by the tracker itself, to move its files (Settings); waits for that instance (pid) to stop
const restartOf = Number(/^--restart=(\d+)$/.exec(ARGV.find((a) => a.startsWith('--restart=')) || '')?.[1]) || null;
const LOCAL = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
const ROAMING = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
const DEFAULT_HOME = path.join(LOCAL, FOLDER_NAME);
// The note of where the tracker's folder is, and the folder that held the data before there was a choice.
const NOTE_DIR = path.join(ROAMING, FOLDER_NAME);
const NOTE = path.join(NOTE_DIR, 'location.json');
let HOME = DEFAULT_HOME; // the tracker's folder: unpacked app, the window's WebView2 data and, in data, the rest
let DATA = null; // set once the folder is known (useHome)
let APP_DIR = null; // this version's unpacked files (set by main)
let APP_INDEX = null; // and their list, with each file's checksum
let APP_VERSION = ''; // and their version
// The window's and the integration's compiled helpers, in the user's own temporary folder (desktop/helpers.ps1)
const HELPERS_CACHE = path.join(os.tmpdir(), 'RumbleTracker-helpers');
let host = null; // server/host.mjs, loaded by main before the server starts

process.title = TITLE;

// Logging (launcher/log.cjs): console.log and its like write to tracker.log in the data folder. A start's lines wait
// until this start has its own log (log.open, in main), so nothing is written into the data folder while it may be
// moved; a start that ends before that adds them to the log that is there.
const log = createLog();
for (const level of ['log', 'info', 'warn', 'error']) console[level] = log.write;
process.on('exit', log.flush);
function useHome(home) {
  HOME = home;
  DATA = path.join(home, 'data');
  fs.mkdirSync(DATA, { recursive: true });
  log.use(path.join(DATA, 'tracker.log'));
}
// A tracker that has its folder knows its log from the start; one that still asks for it, once it has it.
// (a whole path only, as soundNote asks of the note further down; no note yet, or its folder is not there: none)
const noted = readNote(NOTE)?.folder;
if (typeof noted === 'string' && path.isAbsolute(noted) && fs.existsSync(path.join(noted, 'data'))) useHome(noted);

// PowerShell helpers
const SYSTEM32 = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
const POWERSHELL = path.join(SYSTEM32, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
/** Starts a program that goes on by itself when this one ends. */
const startApart = (file, args) => spawn(file, args, { detached: true, stdio: 'ignore' });

/**
 * Shows a start-up error in a pop-up, then exits; with `rollback`, right after an app update, the previous version is
 * put back and started instead (launcher/run.cjs). The reason is left for it in RESTORED (see showRestored).
 */
const fatal = createStop({
  afterUpdate, pid: process.pid,
  hasPrevious: () => update.hasPrevious(process.execPath),
  restore: (startArgs) => update.restorePrevious({ target: process.execPath, args: startArgs, start: startApart }).unref(),
  leaveReason: (message) => {
    fs.mkdirSync(LAUNCHER_TEMP, { recursive: true });
    fs.writeFileSync(RESTORED, message);
  },
  forgetReason: () => fs.rmSync(RESTORED, { force: true }),
  show: (head, text) => popups.show('message', head, text),
  exit: (code) => process.exit(code),
  say: (line) => console.log(line),
});

/** In the previous version, started again after a new one could not start: says so, with the new one's reason. */
function showRestored() {
  let why = '';
  try {
    why = fs.readFileSync(RESTORED, 'utf8').trim();
    fs.rmSync(RESTORED, { force: true });
  } catch {
    // no reason was left
  }
  // (the new version's own advice was to start it again: here the previous one runs, so that part is left out)
  const said = why.replace(TRY_AGAIN, '').trim();
  popups.show('message', 'The tracker was not updated', 'The new version could not start, so the previous version was '
    + `restored and started again.${said ? `\n\nWhat the new version said: ${said}` : ''}\n\nYou can try the update `
    + 'again later.');
}

/** Opens an address with the program Windows has for it (here, Windows' snipping overlay). */
function shellOpen(url) {
  execFile(path.join(SYSTEM32, 'rundll32.exe'), ['url.dll,FileProtocolHandler', url], { windowsHide: true }, () => {});
}

// The window and the tray icon (desktop/window.ps1)

// It is kept running, and what it reports is passed on (launcher/window.cjs). Started here: `show` opens the window
// right away.
const windowProgram = keepWindow({
  start: (show) => spawn(POWERSHELL, psArgs(PS_RUN_FILE), {
    windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...withoutOwnZone(process.env), RT_SCRIPT: freshScript('desktop/window.ps1'), RT_HELPERS: freshScript('desktop/helpers.ps1'),
      RT_TITLE: TITLE, RT_AUMID: AUMID,
      RT_LOOK: lookForScripts(), RT_TALK: talkForScripts(), RT_PAGE: PAGE, RT_DATA: DATA, RT_EXE: process.execPath,
      RT_PARENT: String(process.pid), RT_GAME: 'WarcraftRumble', RT_LIB: path.join(APP_DIR, 'desktop', 'webview2'),
      RT_PROFILE: path.join(HOME, 'webview2'), RT_FONT: path.join(APP_DIR, 'desktop', 'LilitaOne-Regular.ttf'),
      RT_FONT_TEXT: path.join(APP_DIR, 'desktop', 'Nunito-SemiBold.ttf'),
      RT_CACHE: HELPERS_CACHE,
      RT_SHOW: show ? '1' : '' },
  }),
  on: {
    closed: () => host.windowClosed(),
    quit: (reason) => quitFromTray(reason),
    game: (running) => host.reportGame(running),
    // Without the window program there's no window or tray icon, so the tracker says so and stops.
    cantStart: (message) => fatal(message),
    // (the tracker goes on without its tray icon, and no longer hears from it whether the game runs)
    gaveUp: () => host.gameWatchFailed(),
  },
  quitting: () => quitting,
});
/** Opens the window or brings it to the front. */
const showWindow = () => windowProgram.show();

// Starting up
// This tracker's repository, as its server names it.
const OWN_REPO = 'razingo/rumble-tracker-ind';

// This start's version and whose it is, as a running tracker says them (worked out when first asked).
let self = null;
const me = () => (self ||= { version: update.indexOf(appBlob()).version, ...ownerOf(os.homedir(), process.execPath) });
/** What is at a port: 'tracker' (this tracker already runs there), 'free' or 'other'. */
const probe = (port = PORT) => start.probe(port, OWN_REPO, undefined, me());
/** A running tracker's port, else the first usable port: { running, port }. */
const findPort = () => start.findPort(PORTS, OWN_REPO, me());

// Where the tracker keeps its files: asked on the first start, moved when the answer changes

// The launcher's own pop-ups (desktop/popup.ps1): the question of where the files go, the wait while they are moved,
// and messages. They are needed before the program's files are unpacked, so the script and the title's font are in
// the exe beside those files, and are written to the temporary folder to be run.
const LAUNCHER_TEMP = path.join(os.tmpdir(), 'RumbleTracker-launcher');
// Why a new version could not start, left for the previous version that is started again (see fatal).
const RESTORED = path.join(LAUNCHER_TEMP, 'restored.txt');
const POPUP_ASSETS = { script: 'popup.ps1', font: 'LilitaOne-Regular.ttf', textFont: 'Nunito-SemiBold.ttf' };
const sha256 = (bytes) => require('node:crypto').createHash('sha256').update(bytes).digest('hex');
let popupDir = null;
/**
 * The pop-ups' script and fonts, in a folder of the temporary folder named by their checksums, so another version's
 * are never used. Each is checked right before a pop-up runs and written again when it differs; a script that can't
 * be made right is not run (Windows' own pop-up shows instead).
 */
function popupSources() {
  const assets = Object.fromEntries(Object.entries(POPUP_ASSETS).map(([k, name]) => [k, Buffer.from(sea.getAsset(name))]));
  popupDir ??= path.join(LAUNCHER_TEMP, `popup-${sha256(Buffer.concat(Object.values(assets))).slice(0, 12)}`);
  const files = {};
  for (const [k, bytes] of Object.entries(assets)) {
    const file = path.join(popupDir, POPUP_ASSETS[k]);
    let same = false;
    try {
      same = sha256(fs.readFileSync(file)) === sha256(bytes);
      if (!same) {
        fs.mkdirSync(popupDir, { recursive: true });
        fs.writeFileSync(`${file}.${process.pid}.tmp`, bytes);
        fs.renameSync(`${file}.${process.pid}.tmp`, file);
        same = true;
      }
    } catch {
      try {
        fs.mkdirSync(popupDir, { recursive: true });
        fs.writeFileSync(file, bytes);
        same = true;
      } catch {
        // not written (a security program holds it)
      }
    }
    files[k] = same ? file : '';
  }
  return files;
}

/** Shows words in Notepad, which needs no PowerShell and is allowed where scripts are not. */
function openNote(head, text) {
  try {
    const file = path.join(LAUNCHER_TEMP, 'message.txt');
    fs.mkdirSync(LAUNCHER_TEMP, { recursive: true });
    fs.writeFileSync(file, `${head}\n\n${text}\n`.replace(/\n/g, '\r\n'));
    startApart(path.join(SYSTEM32, 'notepad.exe'), [file]).on('error', () => {}).unref();
  } catch (e) {
    console.log(`The message could not be shown: ${e.message}`);
  }
}

/** Whether PowerShell is locked down here. A test build can be told to answer that it is, to try the message. */
function isLockedDown() {
  if (sea.getAssetKeys().includes('test-build') && process.env.RUMBLE_TEST_LOCKED) return Promise.resolve(true);
  return lockedDown((args, options) => new Promise((resolve) => {
    try {
      execFile(POWERSHELL, args, options, (err, out) => resolve({ err, out }));
    } catch (err) {
      resolve({ err });
    }
  }));
}

/** The pop-ups (launcher/popup.cjs), run with PowerShell. */
const popups = createPopups({
  run: (args, options) => new Promise((resolve) => {
    execFile(POWERSHELL, args, options, (err, out) => resolve(out));
  }),
  start: (args, options) => spawn(POWERSHELL, args, options),
  files: popupSources,
  // (RT_OWNER: the window program, whose window's screen the pop-ups show on)
  env: () => ({ ...process.env, RT_TITLE: TITLE, RT_EXE: process.execPath, RT_LOOK: lookForScripts(),
    RT_PICKER: pickerForScripts(), RT_OWNER: String(windowProgram.pid() ?? '') }),
  say: (line) => console.log(line),
  note: openNote,
});

// One start at a time (launcher/start.cjs): the lock is kept beside the pop-ups' files.
const startLock = start.startLock({ dir: LAUNCHER_TEMP,
  isTracker: (pid) => start.trackerRuns(pid, path.join(SYSTEM32, 'tasklist.exe')) });
const SHOW_REQUEST_LATE = 3000; // ms after the start, when a request to show the window is looked for once more
/** Whether this start may go on: false when another one is under way. The lock goes when this start ends. */
function takeStartLock() {
  if (!startLock.take()) return false;
  process.on('exit', startLock.drop);
  return true;
}
/**
 * Brings the pop-up of the start that is under way to the front: the window of a PowerShell that start runs, so no
 * other window with the tracker's name is taken for it.
 */
const SHOW_START_QUESTION = `$shell = New-Object -ComObject WScript.Shell
$own = Get-CimInstance Win32_Process -Filter "ParentProcessId = $([int]$env:RT_STARTING) AND Name = 'powershell.exe'"
foreach ($p in $own) { if ($shell.AppActivate([int]$p.ProcessId)) { break } }`;
function showStartQuestion() {
  try {
    execFileSync(POWERSHELL, psArgs(SHOW_START_QUESTION),
      { windowsHide: true, timeout: 15000, stdio: 'ignore', env: { ...process.env, RT_STARTING: String(startLock.other) } });
  } catch {
    // it stays where it is
  }
}

/**
 * Finds the tracker's folder (launcher/folder.cjs): as noted, or asked for on the first start; a move asked for in
 * Settings is done there, before anything uses the files. Returns false when the tracker should not start.
 */
/** Runs a PowerShell script with more environment, and resolves to what it printed. */
const runScript = (script, env) => new Promise((resolve) => {
  execFile(POWERSHELL, psArgs(script), { windowsHide: true, timeout: 30000, env: { ...process.env, ...env } },
    (err, out) => resolve(out));
});
/** The warning that others can change the folder `home`, or null (launcher/folder-risk.cjs). */
const riskOf = (home) => folderRisk(home, runScript);

async function locate() {
  const { folder, stop } = await findFolder({ noteDir: NOTE_DIR, defaultHome: DEFAULT_HOME, suggest: LOCAL,
    ask: popups.show, wait: popups.wait, say: (line) => console.log(line), useOldLog: log.useOld, risk: riskOf });
  if (stop) fatal(stop);
  if (!folder) return false;
  useHome(folder);
  return true;
}

// One tracker per data folder (launcher/start.cjs): the lock is kept in the data folder while this one runs.
let folderLock = null;
/** null when this tracker now holds its data folder, else { pid, port } of the tracker that does. */
function holdFolder() {
  folderLock = start.trackerLock({ dir: DATA, port: PORT,
    isTracker: (pid) => start.trackerRuns(pid, path.join(SYSTEM32, 'tasklist.exe')) });
  const holder = folderLock.take();
  if (!holder) process.on('exit', folderLock.drop);
  return holder;
}

/** Waits up to 20 s for the server to answer, checking often, as the window opens only once it does. */
async function waitForServer() {
  const until = Date.now() + 20000;
  while (Date.now() < until) {
    if (await probe() === 'tracker') return true;
    await sleep(25);
  }
  return false;
}

/**
 * Asks the running instance to show its window (unless started in the background), and exits. One that is closing
 * says so: this start then goes on, and waits for it to end (launcher/run.cjs).
 */
async function handOver() {
  console.log(`Already running${NO_WINDOW ? '' : ': showing its window'}`);
  if (!NO_WINDOW && await askToShow() === 'stopping') return 'stopping';
  process.exit(0);
}

/** Waits up to 30 s for the tracker at `port` to end (it was closing): whether it did. */
async function waitForEnd(port) {
  const until = Date.now() + 30000;
  while (Date.now() < until) {
    if (await probe(port) !== 'tracker') return true;
    await sleep(250);
  }
  return false;
}

/** Asks the running tracker for its window (POST /api/show-window). */
const askToShow = () => start.askRunningToShow(PORT, console.log, LINK_TAB);

const appBlob = () => Buffer.from(sea.getAsset('app.bin'));
/**
 * Unpacks the app this exe carries (once per version) and returns { dir, python, index }. When its Python has to be
 * unpacked too, which takes a while, a pop-up says so meanwhile.
 */
function unpack() {
  let close = null;
  try {
    return update.unpack(appBlob(), path.join(HOME, 'app'), { slow: () => {
      ({ close } = popups.wait('Getting the tracker ready', 'Unpacking the program\'s files. The first start of a new version '
        + 'can take a minute.'));
    } });
  } finally {
    close?.();
  }
}
/**
 * The path of one of the app's scripts, checked against its checksum right before it runs: one changed since the start
 * is written again from the exe (launcher/update.cjs).
 */
const freshScript = (rel) => update.freshFile(APP_DIR, APP_INDEX, appBlob(), rel);

/** Waits up to 30 s for a process to stop. */
/**
 * Waits up to 2 minutes for the instance this one takes over from to stop (after an update it finishes its last read
 * of the game first, which can take a while while the game runs). One still running after that keeps running: the
 * start then finds it on its port and hands over to it.
 */
async function waitForExit(pid) {
  for (let i = 0; i < 600; i++) {
    try {
      process.kill(pid, 0);
    } catch {
      return;
    }
    await sleep(200);
  }
  console.log(`The tracker before (process ${pid}) did not stop within 2 minutes, so it keeps running`);
}

// App updates
// The server downloads and verifies the new exe (server/update/appupdate.mjs), and it is swapped in for this one
// (launcher/update.cjs) and started: it waits for this instance to stop.
const applyUpdate = async ({ exe, version, sha256 }) => update.updateTo({ target: await runningExe(), exe, version, sha256,
  args: [`--after-update=${process.pid}:${PORT}`], start: startApart,
  // (one that ends without saying it runs is given up on at once: launcher/update.cjs)
  runs: (child) => update.waitForRun(RUN_NOTES, process.pid, { child }) });

/**
 * Where this exe is now: it may have been moved while it runs, and process.execPath is where it started. Asked right
 * before an update and an uninstall, which act on the exe's own files (launcher/fresh-exe.cjs).
 */
async function runningExe() {
  const now = await freshExePath({ pid: process.pid, started: process.execPath, script: freshScript('desktop/fresh-exe.ps1'),
    run: (args, options) => new Promise((resolve) => { execFile(POWERSHELL, args, options, (err, out) => resolve({ err, out })); }) });
  if (now.toLowerCase() !== process.execPath.toLowerCase()) console.log('The exe was moved while it ran: it is now at its new place');
  return now;
}

/** Quit from the tray, or Windows shutting down. As with Quit on the page, the scan and writes finish first. */
let quitting = false;
function quitFromTray(reason) {
  quitting = true;
  if (!host?.quit(reason)) {
    console.log(reason);
    process.exit(0);
  }
  setTimeout(() => process.exit(0), 20000).unref(); // in case the server can't finish
}

/**
 * Uninstall in Settings: desktop/uninstall.ps1 waits for the tracker to stop, then removes it from this PC. It's
 * started through cmd's start, so it outlives the tracker even when a job ends the tracker's child processes with it
 * (a plain detached child didn't survive that). cmd itself is not started detached: it would have no console then,
 * and Windows would open one, in view, for PowerShell.
 */
async function uninstall() {
  console.log('Uninstalling');
  const exe = await runningExe();
  spawn(path.join(SYSTEM32, 'cmd.exe'), ['/d', '/c', 'start', '""', '/b', POWERSHELL, ...psArgs(PS_RUN_FILE)], {
    stdio: 'ignore', windowsHide: true,
    env: { ...process.env, RT_SCRIPT: freshScript('desktop/uninstall.ps1'), RT_PARENT: String(process.pid),
      RT_EXE: exe, RT_HOME: HOME, RT_NOTE: NOTE_DIR,
      RT_LOCAL: DEFAULT_HOME, RT_TITLE: TITLE },
  }).unref();
  quitFromTray('Uninstall from Settings');
}

/**
 * Warns once when the tracker's folder is one others can change, after the start so it slows nothing down; a move to
 * another folder is done by a restart (launcher/folder.cjs, warnIfShared).
 */
async function warnShared() {
  try {
    const done = await warnIfShared({ noteDir: NOTE_DIR, suggest: LOCAL, ask: popups.show, risk: riskOf }, HOME);
    if (done !== 'fine') console.log(`The tracker's folder can be changed by others: ${done}`);
    if (done === 'move') restart();
  } catch (e) {
    console.log(`Looking at who can change the tracker's folder failed: ${e.message}`);
  } finally {
    host?.setLauncherAsking(false);
  }
}

/** Says, at each start from a temporary folder (or from inside a zip), to keep the exe where it will stay. */
async function warnThrowAway() {
  try {
    await popups.show('message', throwaway.WARNING.head, throwaway.WARNING.text);
  } finally {
    host?.setLauncherAsking(false);
  }
}

/** Stops the tracker and starts it again, which waits for this instance to stop (to move its files, see locate). */
function restart() {
  console.log('Restarting');
  spawn(process.execPath, [`--restart=${process.pid}`], { detached: true, stdio: 'ignore' }).unref();
  quitFromTray('Restart to move the files');
}

/**
 * An error nothing caught, before the server is loaded, goes to the log. Once the server runs, its own handler notes
 * them in Report a problem as well (server/main.mjs), and this one is taken away.
 */
const noteUnexpected = (e) => console.log(`Unexpected error: ${e?.stack || e}`);

/**
 * Loads the server from the unpacked files, connected through server/host.mjs. The first start reads the game data
 * from the game install before the server finishes loading and serves a progress page meanwhile, so this returns as
 * soon as the port answers. Resolves to null once it answers, or to why it did not start.
 */
async function startServer(app) {
  const load = createRequire(path.join(app.dir, 'launcher-helper.cjs'))(path.join(app.dir, 'import.cjs'));
  // (what went wrong goes to the log; the pop-up says what to do)
  const why = (e) => {
    console.log(`The server failed to load: ${e?.stack || e}`);
    return `The tracker could not start. ${TRY_AGAIN}`;
  };
  try {
    host = (await load(pathToFileURL(path.join(app.dir, 'server', 'host.mjs')).href)).host;
  } catch (e) {
    return why(e);
  }
  host.attach({
    // (storage: the tracker's folder and the note that names it; null when RUMBLE_DATA_DIR fixes the data folder)
    options: { port: PORT, key: KEY, dataDir: DATA, storage: { folder: HOME, note: NOTE } },
    applyUpdate,
    restart,
    takeScreenshot: () => shellOpen('ms-screenclip:'),
    showWindow,
    uninstall,
    // (a port taken at the last moment, by another program or a start at the same time: server/listen.mjs)
    portTaken: (port) => portTaken(startSteps, port),
  });
  let failed = null;
  load(pathToFileURL(path.join(app.dir, 'server', 'main.mjs')).href).catch((e) => { failed = why(e); });
  const answered = await waitForServer();
  if (answered) process.off('uncaughtException', noteUnexpected);
  if (!failed && !answered) console.log(`The page at ${PAGE.replace(/[?]k=.*/, "")} did not answer within 20 s`);
  return failed || (answered ? null : `The tracker started but its window couldn't load. ${TRY_AGAIN}`);
}

/** The start, in the order launcher/run.cjs keeps (and a port taken at the last moment: portTaken). */
const startSteps = {
  onWindows: process.platform === 'win32', title: TITLE, ports: PORTS, stop: fatal, say: (line) => console.log(line),
  lockedDown: isLockedDown,
  refuseLocked: () => {
    console.log('Stopped: Windows PowerShell is locked down on this PC');
    openNote(LOCKED.head, LOCKED.text);
    process.exit(1);
  },
  waitForOld: async () => { if (afterUpdate || restartOf) await waitForExit(afterUpdate?.pid || restartOf); },
  findPort, usePort, handOver, waitForEnd,
  refusal: (port) => start.refusalAt(port, OWN_REPO, me()),
  // (Start with Windows has no one at the screen to tell: the log has it)
  refuse: (why) => {
    if (!NO_WINDOW) return fatal(why);
    console.log(`Stopped: ${why}`);
    process.exit(1);
  },
  takeLock: takeStartLock,
  whileLocked: () => {
    // (nothing is written to the log: the other start may be moving the folder it is in)
    log.drop();
    if (!NO_WINDOW) startLock.askToShow();
    showStartQuestion();
  },
  locate,
  holdFolder,
  answers: async (port) => await start.probeTwice(port, OWN_REPO, me()) === 'tracker',
  openLog: () => log.open(), // (this start's own log begins: it is the instance that runs)
  unpack: () => {
    const app = unpack();
    APP_DIR = app.dir;
    APP_INDEX = app.index;
    APP_VERSION = app.index.version;
    // (the game-data build finds the exe's Python there: tools/gamedata/build.mjs)
    if (app.python) process.env.RT_PYTHON = app.python;
    console.log(`${TITLE} ${app.index.version}, unpacked in ${app.dir}`);
    process.on('uncaughtException', noteUnexpected);
    return app;
  },
  startServer,
  started: () => {
    startLock.drop();
    // after the server, not alongside it: starting both at once slows each of them down
    windowProgram.open(!NO_WINDOW || startLock.showAsked());
    // (a second start that saw the lock just before it went may leave its request a moment later)
    setTimeout(() => { if (startLock.showAsked()) showWindow(); }, SHOW_REQUEST_LATE);
    // (started by a click on a notification that names a tab, with no tracker running: it opens on that tab)
    if (LINK_TAB) host?.requestTab(LINK_TAB);
    if (args.has('--restored')) showRestored();
    update.removeLeftovers(process.execPath); // (the previous exe, kept since an update, and a rolled-back one)
    // (the page holds back its pop-up of a new version until this has looked, and asked when it has to)
    host?.setLauncherAsking(true);
    if (throwaway.isThrowAway(process.execPath)) {
      // Start with Windows, the shortcut and the link would point into a folder Windows clears: they are left alone
      console.log(`Running from a place Windows clears (${process.execPath}): Windows integration is left alone`);
      setTimeout(warnThrowAway, INTEGRATE_DELAY);
    } else {
      // not needed right away, so it doesn't slow down the window opening
      setTimeout(integrate, INTEGRATE_DELAY);
      setTimeout(warnShared, INTEGRATE_DELAY);
    }
  },
};
const main = () => runStart(startSteps);

// Windows integration
// The Start menu shortcut gives notifications the tracker's name and icon (app ID AUMID). Clicking one opens a
// rumble-tracker: link, which starts this exe with no argument (the link's text is not passed on), and the second start
// asks the running tracker to show its window.
const AUMID = 'razingo.RumbleCollectionTracker';
const INTEGRATE_DELAY = 5000; // ms after the start
// (what is noted and when it is done again: launcher/integrate.cjs)
const INTEGRATION_STAMP = () => path.join(HOME, 'integration.json');
const runIntegration = () => {
  // (the script runs from its file, checked right before: no script text is passed along)
  const env = { ...process.env, RT_SCRIPT: freshScript('desktop/integration.ps1'), RT_EXE: process.execPath,
    RT_AUMID: AUMID, RT_TITLE: TITLE, RT_REFRESH: afterUpdate ? '1' : '', RT_HELPERS: freshScript('desktop/helpers.ps1'),
    RT_CACHE: HELPERS_CACHE };
  return new Promise((resolve) => {
    const options = { windowsHide: true, timeout: 60000, env };
    execFile(POWERSHELL, psArgs(PS_RUN_FILE), options, (err, out, stderr) => resolve({ err, out, stderr }));
  });
};
// The command the registry holds for the rumble-tracker: link, or null (read with reg.exe, which is quick)
const readLink = () => new Promise((resolve) => {
  const key = 'HKCU\\Software\\Classes\\rumble-tracker\\shell\\open\\command';
  execFile(path.join(SYSTEM32, 'reg.exe'), ['query', key, '/ve'], { windowsHide: true, timeout: 10000 }, (err, out) => {
    resolve(err ? null : integration.defaultOf(out));
  });
});
function integrate() {
  // (notifications wait for this to be done or to have failed, 90 seconds at most: server/notifications/runner.mjs)
  host.setNotificationIdentity({ pending: true });
  integration.integrate({ stamp: INTEGRATION_STAMP(), exe: process.execPath, version: APP_VERSION, afterUpdate, run: runIntegration,
    notify: (what) => host.setNotificationIdentity(what), say: (line) => console.log(line), errorLine, aumid: AUMID, readLink })
    .catch((e) => console.log(`Windows integration: ${e.message}`))
    .finally(() => host.setNotificationIdentity({ pending: false }));
}

main().catch((e) => {
  console.log(`Start failed: ${e?.stack || e}`);
  fatal(`The tracker could not start. ${TRY_AGAIN}`);
});
