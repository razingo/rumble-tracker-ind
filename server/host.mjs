// The connection between RumbleTracker.exe's launcher (desktop/launcher.cjs) and the server, which run in the same
// process. The launcher loads this module and calls attach() before it starts the server; when the tracker runs from
// source nothing attaches, and the server works on its own.
//
// The launcher passes in its start-up options, the window program's reports (the window was closed, whether the
// game runs, Quit from the tray or Windows shutting down) and the app ID notifications are sent under. It shows the
// window, installs downloaded updates, opens Windows' snipping overlay, restarts and uninstalls the tracker for the
// server.

import { TABS } from '../web/scripts/lib/constants.js';

/**
 * A host, with nothing attached. The running tracker uses the one below (`host`); a test makes its own, so the tests
 * that attach one don't leave it attached for the next, and `reset()` puts a host back to where it started.
 */
export function createHost() {
  let launcher = null;
  let quitHandler = null;
  let game = { running: null, failed: false, listeners: [] };
  let identity = { appId: null, launch: null, pending: false };
  let shownTab = { tab: '', n: 0, at: 0 }; // the tab the last click on a notification asked the page to open
  let windowClosedListener = null;

  const host = {
    /** Forgets everything attached or reported, as at the start (for tests). */
    reset() {
      launcher = null;
      quitHandler = null;
      game = { running: null, failed: false, listeners: [] };
      identity = { appId: null, launch: null, pending: false };
      shownTab = { tab: '', n: 0, at: 0 };
      windowClosedListener = null;
      this.launcherAsking = false;
    },

    /**
     * Called by the launcher with { options: { port, dataDir, storage: { folder, note } | null }, applyUpdate,
     * takeScreenshot, showWindow, restart, uninstall, portTaken }.
     */
    attach(hooks) { launcher = hooks; },

    /** Whether the server runs inside RumbleTracker.exe. */
    get attached() { return !!launcher; },
    get options() { return launcher?.options || {}; },

    // Quit, from the tray or because Windows is signing out or shutting down.
    onQuit(fn) { quitHandler = fn; },
    /** Returns false when the server isn't running yet, so there is nothing to save. */
    quit(reason) {
      if (!quitHandler) return false;
      quitHandler(reason);
      return true;
    },

    // Whether Warcraft Rumble runs, as reported by the tray icon's process.
    reportGame(running) {
      if (running === game.running) return;
      game.running = running;
      for (const fn of game.listeners) fn.change(running);
    },
    /** The tray icon stopped or couldn't start, so it can't report any more. */
    gameWatchFailed() {
      game.failed = true;
      for (const fn of game.listeners) fn.failed();
    },
    /** change(running) on each new report, failed() if the reports stop. A report made earlier is passed on at once. */
    onGame(change, failed) {
      game.listeners.push({ change, failed });
      if (game.failed) failed();
      else if (game.running !== null) change(game.running);
    },

    // The user closed the window (desktop/window.ps1), once the page agreed (web/scripts/closing.js).
    windowClosed() { windowClosedListener?.(); },
    onWindowClosed(fn) { windowClosedListener = fn; },

    // While the launcher looks at the tracker's folder after the start, and asks about it in a pop-up of its own when
    // it has to (the folder warning), the page holds back its own pop-up of a new version, so the two don't come at
    // once.
    launcherAsking: false,
    setLauncherAsking(on) { this.launcherAsking = !!on; },

    // The app ID notifications are sent under and the link a click opens, once the launcher has registered them.
    setNotificationIdentity(next) { identity = { ...identity, ...next }; },
    notificationIdentity() { return identity; },
    /** A click on a notification names a tab: the page opens it (the state's showTab). Anything else is left out. */
    requestTab(tab) {
      if (!TABS.includes(tab)) return false;
      Object.assign(shownTab, { tab, n: shownTab.n + 1, at: Date.now() });
      return true;
    },
    showTab() { return { ...shownTab }; },

    // What only the launcher can do.
    /** Installs the exe at `exe` and restarts the tracker; rejects with a message for the player. */
    async applyUpdate(update) {
      if (!launcher) throw new Error('This copy of the tracker can\'t install updates by itself.');
      return launcher.applyUpdate(update);
    },
    takeScreenshot() { launcher?.takeScreenshot(); },
    /** Opens the window or brings it to the front. */
    showWindow() { launcher?.showWindow(); },
    /**
     * The port was taken before the server could open it: the launcher looks over its ports again. Resolves to the port
     * to try next, or to null when the launcher took over (it showed the tracker that runs, or said no port is free).
     */
    async portTaken(port) { return launcher?.portTaken ? launcher.portTaken(port) : null; },
    /** Stops the tracker and starts it again (to move its files, server/storage.mjs). */
    restart() { launcher?.restart(); },
    /** Stops the tracker and removes it from this PC (desktop/uninstall.ps1). */
    uninstall() { launcher?.uninstall(); },
  };
  return host;
}

/** The host of the running tracker. */
export const host = createHost();
