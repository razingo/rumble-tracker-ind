// The tracker's log (tracker.log in the data folder): what console.log and its like write, a line with the time each.
// A part of the launcher (desktop/launcher.cjs) that the tests load by itself.
//
// A start's lines wait until this start has its own log (open), so they are in the log of the start they belong to,
// and nothing is written into the data folder while it may be moved. A start that ends before that (it hands over to
// a running tracker, or can't go on) adds them to the log that is there (flush): the one of the folder it knows, or
// the one of the data folder from before there was a choice (useOld).
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// The tracker can run for weeks in the tray, so the log is rotated once it passes MAX_LOG. At most two files of about
// MAX_LOG each are kept.
const MAX_LOG = 2 * 1024 * 1024;
const MAX_LINE = 4000;
// The log may be attached to a bug report, so its lines carry no Windows user name: the home folder is written as ~,
// and the name as <user> where it is a folder of another path. Only whole folder names count, so a word that happens
// to be the name, or a folder that only starts with it, stays as it is.
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const HOME_FOLDER = os.homedir();
const USER_NAME = (() => { try { return os.userInfo().username; } catch { return ''; } })();
function withoutUserName(line, home = HOME_FOLDER, user = USER_NAME) {
  let s = line;
  const end = '(?=[\\\\/]|$|["\'\\s:;,)])'; // where a folder's name ends
  for (const h of home ? [home, home.replace(/\\/g, '/')] : []) s = s.replace(new RegExp(escapeRe(h) + end, 'gi'), '~');
  if (user) s = s.replace(new RegExp(`(?<=[\\\\/])${escapeRe(user)}${end}`, 'gi'), '<user>');
  return s;
}

/**
 * A log: { write(...what), use(file), useOld(file), open(), drop(), flush() }. `home` and `user` are what its lines
 * leave out, `now()` gives the time of a line, and the log is rotated once it passes `max` bytes.
 */
function createLog({ home = HOME_FOLDER, user = USER_NAME, now = () => new Date(), max = MAX_LOG } = {}) {
  let file = null; // the log's file, once the tracker's folder is known
  let old = null; // the log of the data folder from before there was a choice, when files were found there
  let early = []; // the lines that wait
  let opened = false;
  let bytes = null; // bytes in the current log; read from disk on the first write
  const log = {
    /** The log's file: the tracker's folder is known. Lines still wait until open(). */
    use(to) { file = to; },
    /** The log a start that ends early adds its lines to when it has none of its own. */
    useOld(to) { old = to; },
    /**
     * This start's own log begins: the one that was there is kept as tracker.previous.log beside it. Called only by
     * the instance that runs (not when handing over to a running one), and when the log has grown past its size.
     */
    open() {
      try {
        fs.renameSync(file, path.join(path.dirname(file), 'tracker.previous.log'));
      } catch {
        // first start
      }
      bytes = 0;
      opened = true;
    },
    /** Nothing of this start is written: another start is under way, which may be moving the folder the log is in. */
    drop() {
      early = [];
      old = null;
      file = null;
    },
    /** When the tracker ends: the lines that still wait are added to the log that is there. */
    flush() {
      try {
        if ((file || old) && early.length) fs.appendFileSync(file || old, early.join(''));
      } catch {
        // nowhere to write
      }
    },
    /** Writes one line, as console.log does: text as it is, an error with its stack, anything else as JSON. */
    write(...a) {
      let line = withoutUserName(a.map((x) => (typeof x === 'string' ? x : x instanceof Error ? x.stack : JSON.stringify(x)))
        .join(' '), home, user);
      if (line.length > MAX_LINE) line = `${line.slice(0, MAX_LINE)}… (${line.length - MAX_LINE} more characters)`;
      let text = `${now().toISOString()} ${line}\n`;
      if (!file || !opened) return void early.push(text);
      text = early.join('') + text;
      early = [];
      try {
        if (bytes === null) {
          try {
            bytes = fs.statSync(file).size;
          } catch {
            bytes = 0;
          }
        }
        const size = Buffer.byteLength(text);
        if (bytes + size > max) log.open();
        fs.appendFileSync(file, text);
        bytes += size;
      } catch {
        // nowhere to write
      }
    },
  };
  return log;
}

module.exports = { createLog, withoutUserName, MAX_LOG, MAX_LINE };
