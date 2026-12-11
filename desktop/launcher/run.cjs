// The order of a start, and what is done when a start fails: a part of the launcher (desktop/launcher.cjs) that the
// tests load by itself. Every step and everything a step does to the PC are handed in, so the tests play a start, a
// tracker that already runs, and a new version that fails right after an app update, without starting anything.
'use strict';

const { NOT_ANSWERING } = require('./start.cjs');

/** What a pop-up says to do after a start that failed for no reason the player can fix. */
const TRY_AGAIN = 'Start RumbleTracker.exe again. If it keeps happening, report it on the tracker\'s GitHub page.';

/**
 * Why no port could be had: `ports` are those the tracker may use. One port is one set with RUMBLE_PORT, which only a
 * developer does, so it is named.
 */
const portsTaken = (ports) => (ports.length === 1
  ? `Another program uses port ${ports[0]} (set with RUMBLE_PORT), so the tracker can't start. Close that program or pick `
    + 'another port.'
  : `Other programs are using every port the tracker can use (${ports[0]}-${ports[ports.length - 1]}). Restart the PC, then `
    + 'start the tracker again.');

/**
 * What stops the tracker when it can't start: stop(message, { rollback }). It says why in a pop-up, then ends the
 * process. With `rollback` the new version failed right after an app update (`afterUpdate`, { pid, port } of the
 * version that updated, or null), and the previous exe is still there (`hasPrevious()`): that one is put back and
 * started instead, and this one ends at once without a pop-up. The previous version says what happened once it runs
 * (--restored), with the reason left for it (`leaveReason(message)`; `forgetReason()` takes it back when the previous
 * version could not be put back after all). Handed in too: `restore(args)` puts the previous exe back and starts it
 * with those arguments, `show(head, text)` resolves once the pop-up is closed, `exit(code)`, `say(line)` and `pid`,
 * this process's id.
 */
function createStop({ afterUpdate, hasPrevious, restore, leaveReason, forgetReason, show, exit, say, pid }) {
  return function stop(message, { rollback = false } = {}) {
    say(`Stopped: ${message}`);
    if (rollback && afterUpdate && hasPrevious()) {
      try {
        leaveReason(message);
      } catch {
        // the previous version then says it without the reason
      }
      try {
        restore([`--after-update=${pid}:${afterUpdate.port}`, '--restored']);
        say('App update: the new version failed to start; the previous version was restored');
        return exit(1);
      } catch (e) {
        say(`App update: could not restore the previous version: ${e.message}`);
        forgetReason();
      }
    }
    return show('The tracker stopped', message).then(() => exit(1));
  };
}

/** What to tell the player when the program's files could not be unpacked: the cause, where they can act on it. */
const unpackWords = (e) => {
  if (e?.code === 'ENOSPC') return 'The tracker couldn\'t unpack its files: the disk is full. Free some space and start it again.';
  if (['EPERM', 'EBUSY', 'EACCES'].includes(e?.code)) {
    return 'The tracker couldn\'t unpack its files: a security program or another program blocked them. Start it again, '
      + 'and allow RumbleTracker.exe in that program if it keeps happening.';
  }
  return 'The tracker couldn\'t unpack its files. Download RumbleTracker.exe again from the tracker\'s GitHub Releases and '
    + 'start that one.';
};

/**
 * Starts the tracker, a step at a time. Resolves to how the start ended: 'running', or why it ended early ('not on
 * Windows', 'locked down', 'handed over', 'no port', 'another start', 'no folder', 'folder in use', 'unpack failed',
 * 'server failed', 'other tracker').
 * Handed in:
 *   onWindows          whether this is Windows, where the tracker runs
 *   title, ports       the tracker's name, and the ports it may use
 *   lockedDown()       whether PowerShell is locked down on this PC (asked while the start goes on)
 *   refuseLocked()     says so without PowerShell, and ends this process
 *   waitForOld()       waits for the instance this one takes over from (after an update or a restart), if any
 *   findPort()         { running, port }: a tracker's port when one runs already, else the first free one (or none)
 *   usePort(port)      this start uses that port
 *   refusal(port)      why the tracker at that port can't be handed over to (another version, another exe), or null
 *   refuse(why)        says so and ends this start
 *   handOver()         asks the tracker that runs to show its window, and ends this process; resolves (and this
 *                      process goes on) only to 'stopping', when that tracker is closing
 *   waitForEnd(port)   waits up to 30 s for the tracker at that port to end: whether it did
 *   takeLock()         whether this start may go on: false when another start is under way
 *   whileLocked()      what is done when another start is under way (that one is brought to the front)
 *   locate()           finds the tracker's folder (asking on a first start); false when the tracker is not to start
 *   holdFolder()       null when this tracker now holds its data folder, else { pid, port } of the one that does
 *   answers(port)      whether a tracker answers at that port (asked for a while: it may be busy)
 *   openLog()          this start's own log begins
 *   unpack()           unpacks the program's files and returns { dir, index }; throws when it can't
 *   startServer(app)   resolves to null once the server answers, or to why it did not start
 *   started(app)       what follows a start: the window, the Windows integration
 *   stop(message, { rollback })   as createStop gives it
 *   say(line)          writes a line to the log (what went wrong in detail, where the pop-up says it plainly)
 * A step that fails after the folder is found may be a new version's fault, so its stop asks for a roll back; one
 * before that is not (another program holds the ports, say).
 */
async function runStart(s) {
  if (!s.onWindows) {
    s.stop(`${s.title} runs on Windows only.`);
    return 'not on Windows';
  }
  const locked = s.lockedDown();
  await s.waitForOld();
  for (let looked = 1; ; looked++) {
    const found = await s.findPort();
    if (found.running) {
      const went = await handOverTo(s, found.port, looked);
      if (went) return went;
      continue;
    }
    if (!found.port) {
      s.stop(portsTaken(s.ports));
      return 'no port';
    }
    s.usePort(found.port);
    break;
  }
  if (!s.takeLock()) {
    s.whileLocked();
    return 'another start';
  }
  // (before the first pop-up or the window, which both need PowerShell)
  if (await locked) {
    s.refuseLocked();
    return 'locked down';
  }
  if (!await s.locate()) return 'no folder';
  // another tracker runs on this folder (on another port): it shows its window, or, when it says nothing, the player
  // is told how to end it
  for (let looked = 1; ; looked++) {
    const holder = s.holdFolder();
    if (!holder) break;
    if (holder.port && await s.answers(holder.port)) {
      const went = await handOverTo(s, holder.port, looked);
      if (went) return went;
      continue;
    }
    s.stop(NOT_ANSWERING);
    return 'folder in use';
  }
  s.openLog();
  let app;
  try {
    app = s.unpack();
  } catch (e) {
    s.say(`Unpacking failed: ${e.message}`);
    s.stop(unpackWords(e), { rollback: true });
    return 'unpack failed';
  }
  const failed = await s.startServer(app);
  if (failed) {
    s.stop(failed, { rollback: true });
    return 'server failed';
  }
  s.started(app);
  return 'running';
}

/** Times a start waits for a tracker that is closing before it gives up on it. */
const CLOSING_WAITS = 2;

/**
 * Hands over to the tracker at `port`, the `looked`th time one was found. A tracker that is closing (its data is still
 * being written) is waited for: resolves to null when this start goes on, else to how it ended.
 */
async function handOverTo(s, port, looked) {
  s.usePort(port);
  const why = await s.refusal(port);
  if (why) {
    s.refuse(why);
    return 'other tracker';
  }
  if (await s.handOver() !== 'stopping') return 'handed over';
  s.say(`The tracker at port ${port} is closing, so this start waits for it to end`);
  if (looked <= CLOSING_WAITS && await s.waitForEnd(port)) return null;
  s.stop(NOT_ANSWERING);
  return 'folder in use';
}

/**
 * The server's port (`port`) was taken between findPort and its listen, by another program or a second start at the
 * same moment (server/listen.mjs). The ports are looked over again: a tracker that now runs is shown (or waited for
 * while it closes), else the next free port is used. Resolves to that port, or to null when this start ends here (the
 * steps are runStart's).
 */
async function portTaken(s, port) {
  s.say(`Port ${port} was taken while the tracker started`);
  for (let looked = 1; ; looked++) {
    const found = await s.findPort();
    if (found.running) {
      if (await handOverTo(s, found.port, looked)) return null;
      continue;
    }
    if (!found.port) {
      s.stop(portsTaken(s.ports));
      return null;
    }
    s.usePort(found.port);
    return found.port;
  }
}

module.exports = { runStart, portTaken, createStop, portsTaken, TRY_AGAIN, NOT_ANSWERING };
