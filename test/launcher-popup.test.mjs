// The launcher's part that shows its own pop-ups (desktop/launcher/popup.cjs), with PowerShell stood in for: what it
// is started with, what is taken as an answer, and Windows' own pop-up when the tracker's can't be shown.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import popup from '../desktop/launcher/popup.cjs';

const FILES = { script: 'T:\\popup.ps1', font: 'T:\\title.ttf', textFont: 'T:\\text.ttf' };
/** The pop-ups, with PowerShell writing `outputs` in turn. Returns them with what was run and started. */
function popups(outputs = []) {
  const [ran, started, said, noted] = [[], [], [], []];
  const made = popup.createPopups({
    run: async (args, options) => {
      ran.push({ args, options });
      return outputs.shift();
    },
    start: (args, options) => {
      const child = { args, options, killed: false, kill: () => { child.killed = true; } };
      started.push(child);
      return child;
    },
    files: () => FILES,
    env: () => ({ PATH: 'p', RT_TITLE: 'The title', RT_EXE: 'T:\\RumbleTracker.exe' }),
    say: (line) => said.push(line),
    note: (head, text) => noted.push([head, text]),
  });
  return { ...made, ran, started, said, noted };
}
/** The script PowerShell was given in its arguments. */
const scriptOf = (args) => Buffer.from(args[args.indexOf('-EncodedCommand') + 1], 'base64').toString('utf16le');

test('a pop-up is the tracker\'s script run by PowerShell, told what to show', async () => {
  const p = popups(['ok D:\\Games\r\n']);
  assert.equal(await p.show('ask', 'Where?', 'Somewhere.', { RT_FOLDER: 'C:\\x', RT_PROBLEM: '' }), 'ok D:\\Games');
  assert.equal(p.ran.length, 1);
  assert.equal(scriptOf(p.ran[0].args), popup.PS_RUN_FILE, 'a short command that runs the file in RT_SCRIPT');
  assert.deepEqual(p.ran[0].options, { windowsHide: true, env: { PATH: 'p', RT_TITLE: 'The title', RT_EXE: 'T:\\RumbleTracker.exe',
    RT_SCRIPT: FILES.script, RT_FONT: FILES.font, RT_FONT_TEXT: FILES.textFont, RT_KIND: 'ask', RT_HEAD: 'Where?',
    RT_TEXT: 'Somewhere.', RT_FOLDER: 'C:\\x', RT_PROBLEM: '' } });
  assert.deepEqual(p.said, []);
});

test('what was pressed is "ok" or "cancel", with what goes with it', async () => {
  for (const out of ['ok', 'cancel', 'ok 2', 'ok D:\\My Games']) {
    const p = popups([out]);
    assert.equal(await p.show('message', 'Head', 'Text'), out);
    assert.equal(p.ran.length, 1, out);
  }
});

test('anything else means the tracker\'s own pop-up was not shown: Windows\' own is, and its answer counts', async () => {
  // (nothing written, an error's text, or a word that only starts like an answer)
  for (const out of ['', undefined, null, 'The term is not recognized', 'okay', 'cancelled', ' \r\n']) {
    const p = popups([out, 'ok 1']);
    assert.equal(await p.show('message', 'Head', 'Text', { RT_BUTTONS: 'A|B|C' }), 'ok 1', String(out));
    assert.equal(p.ran.length, 2);
    assert.equal(scriptOf(p.ran[1].args), popup.PLAIN_POPUP);
    assert.deepEqual(p.ran[1].options, p.ran[0].options, 'it is told the same');
    assert.deepEqual(p.said, ['The tracker\'s own pop-up could not be shown; Windows\' own is']);
  }
});

test('when neither pop-up can be shown, its words are noted for Notepad, and it counts as closed', async () => {
  const p = popups(['', '']);
  assert.equal(await p.show('message', 'The tracker stopped', 'Why.', { RT_BUTTONS: 'A|B' }), 'cancel');
  assert.equal(p.ran.length, 2, 'Windows\' own is not tried twice');
  assert.deepEqual(p.noted, [['The tracker stopped', 'Why.']]);
  // the question of the folder can't be answered from a note, so it says what happened instead
  const asked = popups(['', undefined]);
  assert.equal(await asked.show('ask', 'Where?', 'Somewhere.'), 'cancel');
  assert.deepEqual(asked.noted, [['Rumble Collection Tracker could not show its question', 'The tracker needs to ask where to '
    + 'keep its files, but Windows did not show the question, so it has stopped. Restart the PC and start RumbleTracker.exe '
    + 'again. If it keeps happening, report it on the tracker\'s GitHub page.']]);
});

test('PowerShell is locked when its language mode is not the full one, or it will not start', async () => {
  const locked = async (err, out) => popup.lockedDown(async (args) => {
    assert.equal(scriptOf(args), '$ExecutionContext.SessionState.LanguageMode');
    return { err, out };
  });
  assert.equal(await locked(null, 'FullLanguage\r\n'), false);
  for (const mode of ['ConstrainedLanguage', 'RestrictedLanguage', 'NoLanguage']) assert.equal(await locked(null, mode), true, mode);
  assert.equal(await locked(Object.assign(new Error('blocked by group policy'), { code: 1 }), ''), true);
  assert.equal(await locked(Object.assign(new Error('spawn EACCES'), { code: 'EACCES' }), undefined), true);
  // one that is only slow (a busy PC, antivirus) is not taken for locked
  assert.equal(await locked(Object.assign(new Error('timed out'), { killed: true }), ''), false);
});

test('the pop-up that asks to wait stays until it is closed', () => {
  const p = popups();
  const waiting = p.wait('Moving', 'A few minutes.');
  assert.equal(p.started.length, 1);
  assert.equal(p.started[0].options.stdio, 'ignore');
  assert.deepEqual([p.started[0].options.env.RT_KIND, p.started[0].options.env.RT_HEAD], ['wait', 'Moving']);
  assert.equal(p.started[0].killed, false);
  waiting.close();
  assert.equal(p.started[0].killed, true);
  assert.deepEqual(p.ran, [], 'nothing is waited for');
});

test('the pop-up that asks to wait is told to show only once the wait has gone on a moment', () => {
  const p = popups();
  p.wait('Getting ready', 'Unpacking.', { now: () => 1000 });
  assert.equal(p.started[0].options.env.RT_SHOW_AT, String(1000 + popup.WAIT_SHOWN_AFTER));
  assert.ok(popup.WAIT_SHOWN_AFTER >= 1000 && popup.WAIT_SHOWN_AFTER <= 3000, 'a moment: not a flash, not long');
  p.wait('Moving', 'A few minutes.', { after: 0, now: () => 5 });
  assert.equal(p.started[1].options.env.RT_SHOW_AT, '5');
});

test('the pop-ups show on the screen of the tracker\'s window, or where the mouse is', async () => {
  const { readFile } = await import('node:fs/promises');
  const script = await readFile(new URL('../desktop/popup.ps1', import.meta.url), 'utf8');
  assert.match(script, /Get-Process -Id \(\[int\]\$env:RT_OWNER\)[^\n]*\)\.MainWindowHandle/);
  assert.match(script, /Screen\]::FromHandle\(\$owner\)/);
  assert.match(script, /Screen\]::FromPoint\(\[System\.Windows\.Forms\.Cursor\]::Position\)/);
  // (placed before it shows: after the checks that build it off the screen)
  assert.ok(script.indexOf('$f.StartPosition = \'Manual\'') > script.indexOf('if ($env:RT_CHECK)'));
  assert.ok(script.indexOf('RT_SHOW_AT') < script.indexOf('$f.ShowDialog()'));
});

test('PowerShell is given a script as text it can\'t misread', () => {
  const args = popup.psArgs('Write-Output "é $x"');
  assert.deepEqual(args.slice(0, 6), ['-NoProfile', '-NonInteractive', '-Sta', '-ExecutionPolicy', 'Bypass', '-EncodedCommand']);
  assert.equal(scriptOf(args), 'Write-Output "é $x"');
});
