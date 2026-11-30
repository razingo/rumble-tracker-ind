// The window program (desktop/window.ps1, which shows the window and holds the tray icon): keeping it running, and
// hearing what it reports. A part of the launcher (desktop/launcher.cjs) that the tests load by itself: what starts
// the program, and what is done about each thing it reports, are handed to it.
//
// The program writes one line for each thing it reports: "closed" (the user closed the window), "quit" (Quit the
// tracker, from the tray), "shutdown" (Windows is signing out or shutting down), "game 1" / "game 0" (whether Warcraft
// Rumble runs), "no-webview <reason>" (WebView2 can't run, so it shows how to install it) and "no-webview-closed"
// (that was closed). It is told "show" on its input to open the window or bring it to the front.
'use strict';

const MAX_RESTARTS = 3;

/**
 * Returns { open(show), show() } for the window program.
 * `start(show)` starts it and returns the program as child_process.spawn gives it, with its input, output and error
 * output as pipes; with `show` the window opens right away. `on` says what is done about what it reports:
 * closed(), quit(reason), game(running), cantStart(message), and gaveUp() once it has stopped more often than it is
 * started again. `quitting()` is whether the tracker is stopping, when the program is left stopped. `say` gets the
 * lines for the log.
 */
function keepWindow({ start, on, quitting, say = console.log }) {
  let program = null; // the window program while it runs
  let restarts = 0;

  function open(show) {
    const child = start(show);
    program = child;
    let buf = '';
    let err = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      buf += chunk;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (line === 'closed') on.closed();
        else if (line === 'quit') on.quit('Quit from the tray');
        else if (line === 'shutdown') on.quit('Windows is signing out or shutting down');
        // Whether the game runs, for the server (server/platform/windows/watch.mjs).
        else if (line === 'game 1' || line === 'game 0') on.game(line === 'game 1');
        // Without WebView2 the window program shows how to install it, and closing that stops the tracker.
        else if (line === 'no-webview-closed') on.quit('Closed the pop-up about installing WebView2');
        else if (line.startsWith('no-webview')) say(`Window: WebView2 can't run (${line.slice('no-webview'.length).trim()})`);
      }
    });
    child.stdin.on('error', () => {}); // the window program has ended
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (c) => { if (err.length < 4000) err += c; });
    // Without the window program there's no window or tray icon, so the tracker says so and stops.
    child.on('error', (e) => {
      program = null;
      on.cantStart(`The tracker's window and tray icon could not start: ${e.message}`);
    });
    child.on('exit', (code) => {
      program = null;
      // PowerShell starts redirected error output with an empty "#< CLIXML" header
      const msg = err.replace(/^#< CLIXML\s*/, '').trim();
      if (code || msg) say(`The window and tray icon stopped (${code}): ${msg.slice(0, 1000)}`);
      if (quitting()) return;
      // started again (without opening the window), so the tracker isn't left running without its tray icon
      if (restarts++ < MAX_RESTARTS) open(false);
      else on.gaveUp();
    });
  }

  return {
    /** Starts the window program; `show` opens the window right away. */
    open,
    /** Opens the window or brings it to the front. */
    show() {
      if (program) program.stdin.write('show\n');
      else say('Window: asked to open, but the window program isn\'t running');
    },
  };
}

module.exports = { keepWindow, MAX_RESTARTS };
