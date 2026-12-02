// The Windows toast (server/platform/windows/toast.mjs): what a notification says reaches PowerShell as text in the
// environment, never as part of the script, so a title with markup or a quote in it can't change what runs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { showToast, SCRIPT } from '../server/platform/windows/toast.mjs';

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
