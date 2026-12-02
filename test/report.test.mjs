// Error reports and the error log (server/report.mjs): what is left out of them and how errors are worded.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clean, createErrorLog, briefError } from '../server/report.mjs';

test('reports leave out personal details', () => {
  const s = clean('mail me at someone@example.com, save 0123456789abcdef0123456789abcdef, token eyJhbGciOiJI.eyJzdWIiOiIx.sig');
  assert.ok(!s.includes('someone@example.com'));
  assert.ok(!s.includes('0123456789abcdef0123456789abcdef'));
  assert.ok(!s.includes('eyJhbGciOiJI'));
  assert.match(s, /<email>.*<id>.*<token>/);
});

test('the error log counts repeats and cleans messages', () => {
  const log = createErrorLog();
  log.add('scan', 'failed for a@b.co');
  log.add('scan', 'failed for a@b.co');
  const [e] = log.list();
  assert.equal(e.count, 2);
  assert.equal(e.message, 'failed for <email>');
  log.clear();
  assert.equal(log.list().length, 0);
});

test('one source that keeps failing does not push out the other errors', () => {
  const log = createErrorLog();
  log.add('data file', 'names.json was damaged');
  for (let i = 0; i < 100; i++) log.add('page', `failed ${i}`);
  const list = log.list();
  assert.equal(list.filter((e) => e.source === 'page').length, 10, 'the newest ten of the page');
  assert.equal(list.at(-1).message, 'failed 99');
  assert.ok(list.some((e) => e.source === 'data file'), 'the server\'s own error is still there');
});

test('a failed program\'s error is told with its reason, in one line', () => {
  const failed = new Error('extract_reward_icons.py failed:\nTraceback (most recent call last):\n  File "x.py", line 3\n'
    + 'ValueError: no such bundle\n');
  assert.equal(briefError(failed), 'extract_reward_icons.py failed: ValueError: no such bundle');
  assert.equal(briefError(new Error('The game is being updated.')), 'The game is being updated.');
  assert.equal(briefError(new Error('')), 'unknown error');
});

test('reports name no Windows user, and leave words that only look like one', () => {
  const me = { home: 'C:\\Users\\Data', userName: 'Data' };
  assert.equal(clean('Data folder: C:\\Users\\Data\\AppData\\Roaming, game data read', me),
    'Data folder: ~\\AppData\\Roaming, game data read');
  assert.equal(clean('reading D:/Games/data/Warcraft Rumble', me), 'reading D:/Games/<user>/Warcraft Rumble');
  assert.equal(clean('C:\\Users\\Data2\\x', me), 'C:\\Users\\Data2\\x');
});
