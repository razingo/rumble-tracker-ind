// The window program (desktop/window.ps1, which shows the window and holds the tray icon): keeping it running, and
// hearing what it reports. A part of the launcher (desktop/launcher.cjs) that the tests load by itself: what starts
// the program, and what is done about each thing it reports, are handed to it.
//
// The program writes one line for each thing it reports, and is told on its input to open the window or bring it to
// the front. The words of both are in desktop/talk.cjs (WINDOW), which the program is handed too.
'use strict';
const { WINDOW, eachLine, errorLine } = require('../talk.cjs');

// A program that stops more than this often within RESTART_SPAN is not started again: it can't run. Stops further
// apart, as weeks apart in a tracker that sits in the tray, are each one-off, and it is started again every time.
const MAX_RESTARTS = 3;
const RESTART_SPAN = 10 * 60 * 1000;

/**
 * Returns { open(show), pid(), show() } for the window program. A request to show the window while the program is
 * being started again is kept: it then starts with the window.
 * `start(show)` starts it and returns the program as child_process.spawn gives it, with its input, output and error
 * output as pipes; with `show` the window opens right away. `on` says what is done about what it reports:
 * closed(), quit(reason), game(running), cantStart(message), and gaveUp() once it has stopped more than MAX_RESTARTS
 * times within RESTART_SPAN. `quitting()` is whether the tracker is stopping, when the program is left stopped. `say`
 * gets the lines for the log; `now()` is the time.
 */
function keepWindow({ start, on, quitting, say = console.log, now = Date.now }) {
  let program = null; // the window program while it runs
  let stops = []; // when it stopped, within RESTART_SPAN
  let ending = false; // it stopped, and what it wrote last is still being read
  let showOnRestart = false; // a request to show the window while it was not running, for when it is back

  function open(show) {
    const child = start(show);
    program = child;
    let err = '';
    eachLine(child.stdout, (line) => {
      if (line === WINDOW.closed) on.closed();
      else if (line === WINDOW.quit) on.quit('Quit from the tray');
      else if (line === WINDOW.shutdown) on.quit('Windows is signing out or shutting down');
      // Whether the game runs, for the server (server/platform/windows/watch.mjs).
      else if (line === WINDOW.gameOn || line === WINDOW.gameOff) on.game(line === WINDOW.gameOn);
      // Without WebView2 the window program shows how to install it, and closing that stops the tracker.
      else if (line === WINDOW.noWebviewClosed) on.quit('Closed the pop-up about installing WebView2');
      else if (line.startsWith(`${WINDOW.problem} `)) {
        say(`Window: error in the window program: ${line.slice(WINDOW.problem.length).trim()}`);
      } else if (line.startsWith(WINDOW.noWebview)) say(`Window: WebView2 can't run (${line.slice(WINDOW.noWebview.length).trim()})`);
    });
    child.stdin.on('error', () => {}); // the window program has ended
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (c) => { if (err.length < 4000) err += c; });
    // Without the window program there's no window or tray icon, so the tracker says so and stops.
    child.on('error', (e) => {
      program = null;
      say(`Window: the program could not start (${e.message})`);
      on.cantStart('The tracker\'s window and tray icon could not start. Restart the PC, then start the tracker again.');
    });
    child.on('exit', () => {
      program = null;
      ending = true;
    });
    // Decided once all it wrote was read ('close', not 'exit'): Quit in the tray ends it right after its last line.
    child.on('close', (code) => {
      program = null;
      ending = false;
      const msg = errorLine(err);
      if (code || msg) say(`The window and tray icon stopped (${code}): ${msg}`);
      if (quitting()) return;
      // started again, so the tracker isn't left running without its tray icon: without opening the window, unless
      // that was asked for meanwhile
      stops = [...stops.filter((t) => now() - t < RESTART_SPAN), now()];
      const show = showOnRestart;
      showOnRestart = false;
      if (stops.length <= MAX_RESTARTS) open(show);
      else on.gaveUp();
    });
  }

  return {
    /** Starts the window program; `show` opens the window right away. */
    open,
    /** The window program's process ID while it runs, else null (the pop-ups show on its window's screen). */
    pid: () => program?.pid ?? null,
    /** Opens the window or brings it to the front. */
    show() {
      if (program) program.stdin.write(`${WINDOW.show}\n`);
      else if (ending && !quitting()) showOnRestart = true;
      else say('Window: asked to open, but the window program isn\'t running');
    },
  };
}

module.exports = { keepWindow, MAX_RESTARTS, RESTART_SPAN };
