// The words the tracker's programs say to each other, in one place. The window program (desktop/window.ps1) talks
// to the page it shows about closing, and to the launcher (desktop/launcher/window.cjs) about what happened to the
// window and the tray icon. The window program is handed these when it is started (RT_TALK); the launcher uses them
// here; the page can't load the launcher's files, so it has the four words it uses in web/scripts/lib/constants.js
// (CLOSE_TALK), and a test holds those equal to these.
'use strict';
const { createHash } = require('node:crypto');

// Between the window and its page, when the close button is pressed (web/scripts/closing.js answers).
//   window -> page   ask     may the window close?
//   page -> window   close   yes, close now
//                    asking  the page is asking the player what closing should do: stop waiting for an answer
//                    stay    the player canceled: the window stays
// A page that has answered nothing after CLOSE_WAIT ms (it is still loading, or stuck) lets the window close.
const PAGE = { ask: 'close?', close: 'close', asking: 'asking', stay: 'stay' };
const CLOSE_WAIT = 1500;

// Between the window program and the launcher, a line each.
//   window -> launcher   closed           the player closed the window
//                        quit             Quit the tracker, from the tray icon's menu
//                        shutdown         Windows is signing out or shutting down
//                        gameOn, gameOff  whether Warcraft Rumble runs, sent when that changes
//                        noWebview        WebView2 can't run, followed by why: how to install it is shown instead
//                        noWebviewClosed  that was closed: the tracker stops
//   launcher -> window   show             open the window, or bring it to the front
// The server's own watcher of the game, which runs where there is no window program (from source) or when that one
// stops reporting, says gameOn and gameOff too (server/platform/windows/watch.mjs).
const WINDOW = { closed: 'closed', quit: 'quit', shutdown: 'shutdown', gameOn: 'game 1', gameOff: 'game 0',
  noWebview: 'no-webview', noWebviewClosed: 'no-webview-closed', show: 'show',
  problem: 'problem' };

/**
 * Hears a program's output a line at a time: onLine(line) for each whole line, trimmed, however the output arrives
 * in pieces. (`stream` is the program's output, as child_process gives it.)
 */
function eachLine(stream, onLine) {
  let rest = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk) => {
    rest += chunk;
    for (let end = rest.indexOf('\n'); end >= 0; end = rest.indexOf('\n')) {
      const line = rest.slice(0, end).trim();
      rest = rest.slice(end + 1);
      onLine(line);
    }
  });
}

/** What the window program is handed (RT_TALK), as JSON. */
const talkForScripts = () => JSON.stringify({ page: PAGE, window: WINDOW, closeWait: CLOSE_WAIT });

/**
 * Whose a tracker is, as it says it to anyone who asks on this PC: a short hash of the Windows user's profile folder
 * and one of the exe's path. Never a name or a path.
 */
function ownerOf(home, exe) {
  const hash = (text) => createHash('sha256').update(String(text).toLowerCase()).digest('hex').slice(0, 16);
  return { user: hash(home), exe: hash(exe) };
}

const XML_SIGNS = { lt: '<', gt: '>', amp: '&', quot: '"', apos: '\'' };
/**
 * Why a script failed, as one line for the log: the first error message in what it wrote to its error output, or ''.
 * Windows PowerShell writes that as XML (CLIXML) when it was given the script encoded, each line of the report in an
 * element of its own, and as plain text otherwise. A line the report wrapped ends in a space.
 */
function errorLine(output) {
  let text = String(output ?? '');
  text = text.replace(/^#< CLIXML\s*/, '');
  if (text.startsWith('<Objs')) {
    text = [...text.matchAll(/<S S="Error">([\s\S]*?)<\/S>/g)].map(([, line]) => line
      .replace(/&(lt|gt|amp|quot|apos);/g, (_, name) => XML_SIGNS[name])
      .replace(/_x([0-9A-Fa-f]{4})_/g, (_, code) => String.fromCharCode(parseInt(code, 16)))).join('');
  }
  let message = '';
  for (const line of text.split(/\r?\n/)) {
    if (!message && !line.trim()) continue;
    message += line;
    if (!line.endsWith(' ')) break;
  }
  // (the report starts with the name of the command that failed, which says nothing to the one reading the log)
  return message.trim().replace(/^[A-Za-z]+-[A-Za-z]+ : /, '').slice(0, 300);
}

module.exports = { PAGE, WINDOW, CLOSE_WAIT, eachLine, errorLine, ownerOf, talkForScripts };
