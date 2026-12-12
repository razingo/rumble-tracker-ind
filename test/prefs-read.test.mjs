// The read of the game's registry key (server/platform/windows/prefs.mjs): the named pipe reg.exe exports into, the
// time it is given, and the tries after a failure. A program that behaves like reg.exe (test/fake-reg.mjs) stands
// in for it, so the real registry is never read. The pipe is a Windows one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { readRumblePrefs } from '../server/platform/windows/prefs.mjs';
import { scratchDir, windows } from './helpers.mjs';

const FAKE = fileURLToPath(new URL('./fake-reg.mjs', import.meta.url));
const ACCOUNT = '0000000000000001'.repeat(2);

/** A read with the fake in `mode`; the number of times it was run is read from `runs()`. */
function read(mode, { attempts = 3, timeout = 20000 } = {}) {
  const dir = scratchDir();
  const counter = dir.file('runs', '');
  const result = readRumblePrefs(attempts, { reg: process.execPath, regArgs: [FAKE, mode, counter], timeout, retryMs: 5 });
  return { result, runs: () => dir.read('runs').length, done: () => dir.cleanup() };
}

test('the export is taken from the connection that has data, and read as the game saved it', { skip: !windows }, async () => {
  const r = read('ok');
  try {
    const prefs = await r.result;
    assert.deepEqual(Object.keys(prefs), [ACCOUNT]);
    assert.deepEqual([...prefs[ACCOUNT].units], [1, 2, 3]);
    assert.equal(r.runs(), 1, 'one run is enough');
  } finally { r.done(); }
});

test('a key that is not there is an empty tracker, and no other try is made', { skip: !windows }, async () => {
  const r = read('missing');
  try {
    assert.deepEqual({ ...(await r.result) }, {});
    assert.equal(r.runs(), 1);
  } finally { r.done(); }
});

test('a read that fails is tried again, and the second one is used', { skip: !windows }, async () => {
  const r = read('flaky');
  try {
    assert.deepEqual([...(await r.result)[ACCOUNT].units], [1, 2, 3]);
    assert.equal(r.runs(), 2);
  } finally { r.done(); }
});

test('a read that keeps failing stops after the tries it is given, and says what reg.exe said', { skip: !windows }, async () => {
  const r = read('denied', { attempts: 3 });
  try {
    await assert.rejects(r.result, /Could not read the game's saved data \(ERROR: Access is denied\.\)/);
    assert.equal(r.runs(), 3);
  } finally { r.done(); }
});

test('a read that never ends is given up on at the time limit, not waited for', { skip: !windows }, async () => {
  const r = read('hang', { attempts: 1, timeout: 600 });
  const began = Date.now();
  try {
    await assert.rejects(r.result, /Could not read the game's saved data/);
    assert.ok(Date.now() - began < 5000, 'it did not wait for the program');
  } finally { r.done(); }
});
