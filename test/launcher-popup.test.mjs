// The launcher's part that shows its own pop-ups (desktop/launcher/popup.cjs), with PowerShell stood in for: what it
// is started with, what is taken as an answer, and Windows' own pop-up when the tracker's can't be shown.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import popup from '../desktop/launcher/popup.cjs';

const FILES = { script: 'T:\\popup.ps1', font: 'T:\\title.ttf', textFont: 'T:\\text.ttf' };
/** The pop-ups, with PowerShell writing `outputs` in turn. Returns them with what was run and started. */
function popups(outputs = []) {
  const [ran, started, said] = [[], [], []];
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
  });
  return { ...made, ran, started, said };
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
  // Windows' own is not tried twice: what it says is the answer, whatever it is
  const p = popups(['', '']);
  assert.equal(await p.show('message', 'Head', 'Text'), '');
  assert.equal(p.ran.length, 2);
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

test('PowerShell is given a script as text it can\'t misread', () => {
  const args = popup.psArgs('Write-Output "é $x"');
  assert.deepEqual(args.slice(0, 6), ['-NoProfile', '-NonInteractive', '-Sta', '-ExecutionPolicy', 'Bypass', '-EncodedCommand']);
  assert.equal(scriptOf(args), 'Write-Output "é $x"');
});
