// The Windows toast (server/platform/windows/toast.mjs): what a notification says reaches PowerShell as text in the
// environment, never as part of the script, so a title with markup or a quote in it can't change what runs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { showToast, SCRIPT, toastText } from '../server/platform/windows/toast.mjs';

/** A stand-in for execFile that notes what it was run with and ends with `error`. */
function runner(error = null) {
  const seen = [];
  return { seen, run: (file, args, options, done) => { seen.push({ file, args, options }); done(error); } };
}

test('the title and text go in the environment as they are, and nowhere in the command', async () => {
  const { seen, run } = runner();
  const title = `Free gift <b>"now"</b> & 'more'`;
  assert.equal(await showToast(title, 'Open the shop; $(whoami)', { run, system: 'win32' }), true);
  const [call] = seen;
  assert.equal(call.options.env.RT_TITLE, title);
  assert.equal(call.options.env.RT_BODY, 'Open the shop; $(whoami)');
  assert.ok(!call.args.join(' ').includes('whoami') && !call.args.join(' ').includes('Free gift'), 'not in the arguments');
  assert.match(SCRIPT, /SecurityElement\]::Escape\(\$env:RT_TITLE\)/, 'the script escapes the title as XML');
  assert.match(SCRIPT, /SecurityElement\]::Escape\(\$env:RT_BODY\)/);
  assert.ok(!/\$\{|RT_TITLE\s*\+/.test(SCRIPT), 'and puts none of the text in itself');
});

test('long text is cut, a fallback app identity is used, and a failure answers false', async () => {
  const { seen, run } = runner();
  await showToast('t'.repeat(500), 'b'.repeat(900), { run, system: 'win32' });
  const { env } = seen[0].options;
  assert.deepEqual([env.RT_TITLE.length, env.RT_BODY.length], [120, 400]);
  assert.ok(env.RT_APP.startsWith('{1AC14E77') && env.RT_APP.endsWith('powershell.exe'), 'the identity PowerShell itself has');
  const failing = runner(new Error('no'));
  assert.equal(await showToast('a', 'b', { run: failing.run, system: 'win32' }), false);
  assert.equal(await showToast('a', 'b', { run: failing.run, system: 'linux' }), false, 'nothing is shown elsewhere');
  assert.equal(failing.seen.length, 1, 'and nothing is run');
});

test('control characters are taken out and an emoji is never cut in half', async () => {
  const { seen, run } = runner();
  const emoji = '\u{1F600}';
  await showToast(`Ann\u0000\u0007 ${'x'.repeat(120)}${emoji}${emoji}`, `${'y'.repeat(399)}${emoji}`, { run, system: 'win32' });
  const { env } = seen[0].options;
  assert.ok(!/[\u0000-\u001f]/.test(env.RT_TITLE + env.RT_BODY), 'no control character');
  assert.equal(Array.from(env.RT_TITLE).length, 120);
  assert.equal(env.RT_BODY.endsWith(emoji), true, 'the whole emoji, or none of it');
  assert.equal(toastText('a\tb', 10), 'a b');
});

test('why Windows did not take a notification goes to the log as one line', async (t) => {
  const said = [];
  t.mock.method(console, 'log', (line) => said.push(line));
  const failing = (err, stderr) => ({ run: (file, args, options, done) => done(err, '', stderr), system: 'win32' });
  await showToast('a', 'b', failing(Object.assign(new Error('Command failed: powershell.exe -Command ...'), { code: 1 }),
    'Exception calling "Show" with "1" argument(s): "No such app."\r\nAt line:9 char:1\r\n'));
  await showToast('a', 'b', failing(Object.assign(new Error('Command failed: ...'), { code: 5 }), ''));
  assert.deepEqual(said, ['Notification not shown: Exception calling "Show" with "1" argument(s): "No such app."',
    'Notification not shown: exit 5']);
});
