// The launcher's own pop-ups (desktop/popup.ps1): the question of where the files go, the wait while they are moved,
// and messages. A part of the launcher (desktop/launcher.cjs) that the tests load by itself: what runs PowerShell is
// handed in, so a test answers in its place.
'use strict';

/** PowerShell's arguments for a script given as text. */
const psArgs = (script) => ['-NoProfile', '-NonInteractive', '-Sta', '-ExecutionPolicy', 'Bypass', '-EncodedCommand',
  Buffer.from(script, 'utf16le').toString('base64')];
// A longer script than a command line holds (32767 characters): a short command reads the file in RT_SCRIPT and runs
// it, which an execution policy set by an administrator doesn't block (as it would -File).
const PS_RUN_FILE = '. ([ScriptBlock]::Create([IO.File]::ReadAllText($env:RT_SCRIPT)))';

// When the tracker's own pop-up can't be shown (its script can't be written or run), Windows' own are: a message box,
// and for the question of where the files go, the same words in a message box and then Windows' folder picker. A
// message with three buttons has them as Yes, No and Cancel, each named in the text.
const PLAIN_POPUP = `Add-Type -AssemblyName System.Windows.Forms
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$text = $env:RT_HEAD + [Environment]::NewLine + [Environment]::NewLine + $env:RT_TEXT
$box = [System.Windows.Forms.MessageBox]
if ($env:RT_KIND -eq 'ask') {
  if ($env:RT_PROBLEM) { $text = $env:RT_PROBLEM + [Environment]::NewLine + [Environment]::NewLine + $text }
  if ($box::Show($text, $env:RT_TITLE, 'OKCancel', 'Question') -ne 'OK') { [Console]::Out.Write('cancel'); exit }
  $d = New-Object System.Windows.Forms.FolderBrowserDialog
  $d.Description = 'The tracker makes a folder named RumbleTracker in the folder you pick.'
  $d.SelectedPath = $env:RT_FOLDER
  [Console]::Out.Write($(if ($d.ShowDialog() -eq 'OK') { 'ok ' + $d.SelectedPath } else { 'cancel' }))
} elseif ($env:RT_BUTTONS) {
  $names = $env:RT_BUTTONS.Split('|')
  $text += [Environment]::NewLine
  $text += [Environment]::NewLine + 'Yes: ' + $names[0] + [Environment]::NewLine + 'No: ' + $names[1]
  $text += [Environment]::NewLine + 'Cancel: ' + $names[2]
  $answer = $box::Show($text, $env:RT_TITLE, 'YesNoCancel', 'Warning')
  [Console]::Out.Write($(if ($answer -eq 'Yes') { 'ok 0' } elseif ($answer -eq 'No') { 'ok 1' } else { 'ok 2' }))
} else {
  [void]$box::Show($text, $env:RT_TITLE, 'OK', 'Warning')
  [Console]::Out.Write('ok')
}`;

// What is told in Notepad, as it needs no PowerShell: that PowerShell is locked down (so there is no window, no tray
// icon and no pop-up), and that neither pop-up could be shown for the question of the folder.
const LOCKED = { head: 'Rumble Collection Tracker can\'t run on this PC', text: 'Windows PowerShell is locked down here '
  + '(Constrained Language mode, AppLocker or a code integrity policy), or it can\'t start. The tracker needs it for its '
  + 'window, tray icon and messages.\n\nThis is usually set on work or school PCs. Ask the PC\'s administrator, or use the '
  + 'tracker on another PC.' };
const NOT_ASKED = { head: 'Rumble Collection Tracker could not show its question', text: 'The tracker needs to ask where to '
  + 'keep its files, but Windows did not show the question, so it has stopped. Restart the PC and start RumbleTracker.exe '
  + 'again. If it keeps happening, report it on the tracker\'s GitHub page.' };
const MODE_CHECK = '$ExecutionContext.SessionState.LanguageMode';

/**
 * Whether PowerShell is locked down: its language mode is not the full one, or it will not start. `run(args, options)`
 * runs it and resolves to { err, out }. One that is only slow (stopped at the time limit) is not taken for locked.
 */
async function lockedDown(run) {
  const { err, out } = await run(psArgs(MODE_CHECK), { windowsHide: true, timeout: 30000 });
  const mode = String(out || '').trim();
  if (mode) return mode !== 'FullLanguage';
  return !err?.killed;
}

// How long a wait goes on before its pop-up shows
const WAIT_SHOWN_AFTER = 1500;

/**
 * The pop-ups, as { show, wait }. Handed in:
 *   run(args, options)    runs PowerShell to its end and resolves to what it wrote
 *   start(args, options)  starts PowerShell and returns the process (for the wait, which is closed from here)
 *   files()               where the script and the fonts are: { script, font, textFont }
 *   env()                 the environment every pop-up gets (with the title and the exe)
 *   say(line)             a line for the log
 *   note(head, text)      shows the words in Notepad, for when no pop-up can be shown
 */
function createPopups({ run, start, files, env, say = () => {}, note = () => {} }) {
  /** What starts a pop-up of a kind (ask, wait or message): PowerShell's arguments and options. */
  function startOf(kind, head, text, more = {}) {
    const { script, font, textFont } = files();
    return [psArgs(PS_RUN_FILE), { windowsHide: true, env: { ...env(), RT_SCRIPT: script, RT_FONT: font,
      RT_FONT_TEXT: textFont, RT_KIND: kind, RT_HEAD: head, RT_TEXT: text, ...more } }];
  }
  const said = async (args, options) => String(await run(args, options) || '').trim();

  /**
   * Shows a pop-up and resolves to what was pressed once it is closed: "ok" (with the folder for ask, with the
   * button's number for a message with RT_BUTTONS) or "cancel". If the tracker's own pop-up says neither, it was not
   * shown, and Windows' own is. When that one says neither too, the words are shown in Notepad and the pop-up counts
   * as closed ("cancel").
   */
  async function show(kind, head, text, more = {}) {
    const [args, options] = startOf(kind, head, text, more);
    const out = await said(args, options);
    if (/^(ok|cancel)\b/.test(out)) return out;
    say('The tracker\'s own pop-up could not be shown; Windows\' own is');
    const plain = await said(psArgs(PLAIN_POPUP), options);
    if (/^(ok|cancel)\b/.test(plain)) return plain;
    say('Windows\' own pop-up could not be shown either; its words are in Notepad');
    const words = kind === 'ask' ? NOT_ASKED : { head, text };
    note(words.head, words.text);
    return 'cancel';
  }

  /**
   * Shows the pop-up that asks to wait, once `after` ms have gone by: a wait that is over sooner shows nothing, rather
   * than a pop-up that flashes. It stays until the `close` returned is called. (`now` is the time, for the tests.)
   */
  function wait(head, text, { after = WAIT_SHOWN_AFTER, now = Date.now } = {}) {
    const [args, options] = startOf('wait', head, text, { RT_SHOW_AT: String(now() + after) });
    const shown = start(args, { ...options, stdio: 'ignore' });
    return { close: () => shown.kill() };
  }

  return { show, wait };
}

module.exports = { createPopups, lockedDown, LOCKED, psArgs, PS_RUN_FILE, PLAIN_POPUP, WAIT_SHOWN_AFTER };
