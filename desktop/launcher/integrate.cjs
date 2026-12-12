// The launcher's part for Windows integration: the Start menu shortcut that gives notifications the tracker's name
// and icon, and the rumble-tracker: link (desktop/integration.ps1 writes both). What was done is noted with the exe's
// place, its version and where the script put the shortcut: while none of those change, the shortcut is there and
// the registry still holds this exe's link, the next starts leave everything as it is (the script takes a moment to
// run, and up to a minute on a share). The link is read at every start, as a cleaner, another copy of the tracker or a
// hand can change it. The shortcut is looked for where the script says it put it: Windows' Programs folder is not
// always the one under %APPDATA% (Folder Redirection moves it). A part of the launcher (desktop/launcher.cjs) that the
// tests load by itself.
'use strict';
const fs = require('node:fs');

// The page's tabs (web/scripts/lib/constants.js, TABS: a test holds them equal), which a link may name.
const TABS = ['collection', 'army', 'armory', 'grid', 'calendar', 'pvp', 'progress'];

/** The command the rumble-tracker: link runs for `exe`: the exe, given the link (which may name a tab). */
const linkCommand = (exe) => `"${exe}" "%1"`;

/** The value of the key's (Default) in the text `reg query <key> /ve` prints, or null. */
const defaultOf = (out) => /^\s*\(Default\)\s+REG_(?:EXPAND_)?SZ\s+(.*?)\s*$/m.exec(String(out || ''))?.[1] ?? null;

/** The tab a link such as rumble-tracker:open?tab=calendar names, or '' for any other (the last one used opens). */
function tabOfLink(link) {
  const tab = /^rumble-tracker:open\?tab=([a-z]+)\/?$/.exec(String(link || ''))?.[1];
  return TABS.includes(tab) ? tab : '';
}

/** The link among the arguments the exe was started with (Windows hands it over as one), or null. */
const linkInArgs = (args) => args.find((a) => /^rumble-tracker:/i.test(a)) ?? null;

/** The note as it was written, or null (none yet, cut off, or not what was written). */
function readStamp(file) {
  try {
    const note = JSON.parse(fs.readFileSync(file, 'utf8'));
    return note && typeof note === 'object' ? note : null;
  } catch {
    return null;
  }
}

/**
 * Writes the integration unless it is there as it was left. Resolves when that is done.
 *   stamp        the file of the note (integration.json)
 *   exe, version, afterUpdate   this exe's place and version, and whether it started right after an update
 *   run()        runs the script and resolves to { err, out, stderr }; `out` is its lines: shortcut,
 *                shortcut-at <path>, protocol and icon, for what it did
 *   notify(what) tells the window who notifications are from ({ appId } or { launch })
 *   say(line)    a line for the log
 *   exists(file) whether a file is there
 *   readLink()   resolves to the command the registry holds for the rumble-tracker: link, or null when it has none
 *   errorLine(stderr)  the one line of what the script wrote to standard error (the launcher's, from the log's rules)
 */
async function integrate({ stamp, exe, version, afterUpdate, run, notify, say, exists = fs.existsSync,
  readLink = async () => null,
  errorLine = (s) => String(s || '').trim(),
  aumid = 'razingo.RumbleCollectionTracker', launch = 'rumble-tracker:open' }) {
  const saved = readStamp(stamp);
  if (saved && saved.exe === exe && saved.version === version && typeof saved.shortcut === 'string' && exists(saved.shortcut)
    && await readLink().catch(() => null) === linkCommand(exe)) {
    notify({ appId: aumid });
    notify({ launch });
    return;
  }
  const { err, out, stderr } = await run();
  const lines = String(out || '').split(/\r?\n/).map((l) => l.trim());
  const done = new Set(lines);
  const shortcut = lines.find((l) => l.startsWith('shortcut-at '))?.slice('shortcut-at '.length).trim();
  // (a name and an icon on a toast that opens nothing when it is clicked are worse than a plain one: both or neither)
  if (done.has('shortcut') && done.has('protocol')) {
    notify({ appId: aumid });
    notify({ launch });
  }
  if (done.has('shortcut') && shortcut && done.has('protocol') && (!afterUpdate || done.has('icon'))) {
    try {
      fs.writeFileSync(stamp, JSON.stringify({ exe, version, shortcut }));
    } catch {
      // it is done again at the next start
    }
  }
  const problems = errorLine(stderr);
  if (err || problems) say(`Windows integration: ${problems || `exit ${err.code}`}`);
}

module.exports = { integrate, linkCommand, tabOfLink, linkInArgs, defaultOf, TABS };
