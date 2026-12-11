// The order of a start, and what is done when one fails (desktop/launcher/run.cjs), with every step stood in for:
// nothing is started, unpacked or put back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import run from '../desktop/launcher/run.cjs';

const { runStart, createStop, portsTaken, portTaken } = run;

/** A start with every step noting itself in `did`. `change` replaces steps for a case. */
function starting(change = {}) {
  const did = [];
  const note = (what, value) => (...a) => {
    did.push(a.length ? `${what} ${a.map((x) => JSON.stringify(x)).join(' ')}` : what);
    return value;
  };
  const steps = {
    onWindows: true, title: 'Rumble Collection Tracker', ports: [8765, 8766],
    lockedDown: async () => false,
    refuseLocked: note('say locked down'),
    waitForOld: note('wait for old'),
    findPort: async () => { did.push('find port'); return { running: false, port: 8766 }; },
    usePort: note('use port'),
    refusal: async () => null,
    refuse: note('refuse'),
    handOver: async () => { did.push('hand over'); },
    takeLock: note('take lock', true),
    whileLocked: note('while locked'),
    locate: async () => { did.push('locate'); return true; },
    holdFolder: note('hold folder', null),
    answers: async (port) => { did.push(`answers ${port}`); return false; },
    openLog: note('open log'),
    unpack: () => { did.push('unpack'); return { dir: 'C:\\app\\1.0.0-abc', index: { version: '1.0.0' } }; },
    startServer: async () => { did.push('start server'); return null; },
    started: () => { did.push('started'); },
    stop: (message, options = {}) => { did.push(`stop${options.rollback ? ' (roll back)' : ''}: ${message}`); },
    say: (line) => did.push(`log: ${line}`),
    waitForEnd: async (port) => { did.push(`wait for end ${port}`); return true; },
    ...change,
  };
  return { did, steps, go: () => runStart(steps) };
}

test('a start goes step by step, the window and the rest only once the server answers', async () => {
  const s = starting();
  assert.equal(await s.go(), 'running');
  assert.deepEqual(s.did, ['wait for old', 'find port', 'use port 8766', 'take lock', 'locate', 'hold folder', 'open log', 'unpack',
    'start server',
    'started']);
});

test('a tracker that already runs is asked for its window, and nothing else is done', async () => {
  const s = starting({ findPort: async () => { s.did.push('find port'); return { running: true, port: 8767 }; } });
  assert.equal(await s.go(), 'handed over');
  assert.deepEqual(s.did, ['wait for old', 'find port', 'use port 8767', 'hand over']);
});

test('with every port taken, or not on Windows, the start stops before anything is touched, with no roll back', async () => {
  const taken = starting({ findPort: async () => ({ running: false, port: null }) });
  assert.equal(await taken.go(), 'no port');
  assert.equal(taken.did.length, 2);
  assert.match(taken.did[1], /^stop: Other programs are using every port the tracker can use \(8765-8766\)\. Restart the PC/);
  assert.match(portsTaken([9000]), /port 9000 \(set with RUMBLE_PORT\)/, 'a port a developer set is named');
  const elsewhere = starting({ onWindows: false });
  assert.equal(await elsewhere.go(), 'not on Windows');
  assert.deepEqual(elsewhere.did, ['stop: Rumble Collection Tracker runs on Windows only.']);
});

test('another start under way: this one brings that one forward and ends, without its folder or its log', async () => {
  const s = starting({ takeLock: () => { s.did.push('take lock'); return false; } });
  assert.equal(await s.go(), 'another start');
  assert.deepEqual(s.did.slice(-2), ['take lock', 'while locked']);
  assert.ok(!s.did.includes('locate') && !s.did.includes('open log'));
});

test('no folder (Cancel at the first question): the start ends quietly, before the log and the program\'s files', async () => {
  const s = starting({ locate: async () => { s.did.push('locate'); return false; } });
  assert.equal(await s.go(), 'no folder');
  assert.equal(s.did.at(-1), 'locate');
  assert.ok(!s.did.some((x) => x.startsWith('stop')), 'locate says what there is to say itself');
});

test('the program\'s files or the server failing stops the start, and asks for a roll back', async () => {
  const unpack = starting({ unpack: () => { throw new Error('The program file is damaged (server/main.mjs).'); } });
  assert.equal(await unpack.go(), 'unpack failed');
  assert.deepEqual(unpack.did.slice(-2).map((x) => x.split(':')[0]), ['log', 'stop (roll back)']);
  assert.match(unpack.did.at(-2), /The program file is damaged \(server\/main\.mjs\)/, 'the detail goes to the log');
  assert.match(unpack.did.at(-1), /couldn't unpack its files\. Download RumbleTracker\.exe again/);
  // what the player is told follows the cause where there is one to act on
  for (const [code, words] of [['ENOSPC', /disk is full/], ['EPERM', /security program/], ['EBUSY', /security program/]]) {
    const failing = starting({ unpack: () => { throw Object.assign(new Error('x'), { code }); } });
    await failing.go();
    assert.match(failing.did.at(-1), words, code);
  }
  const server = starting({ startServer: async () => { server.did.push('start server'); return 'The tracker could not start: boom'; } });
  assert.equal(await server.go(), 'server failed');
  assert.deepEqual(server.did.slice(-2), ['start server', 'stop (roll back): The tracker could not start: boom']);
  assert.ok(!server.did.includes('started'), 'no window for a tracker that did not start');
});

/** What stopping does, with what it does to the PC stood in for. */
function stopping({ afterUpdate = { pid: 41, port: 8765 }, previous = true, restoreFails = false, reasonFails = false } = {}) {
  const did = [];
  const stop = createStop({
    afterUpdate, pid: 77,
    hasPrevious: () => previous,
    restore: (args) => { if (restoreFails) throw new Error('the old exe is in use'); did.push(`restore ${args.join(' ')}`); },
    leaveReason: (message) => { if (reasonFails) throw new Error('no temp folder'); did.push(`reason: ${message}`); },
    forgetReason: () => did.push('forget reason'),
    show: (head, text) => { did.push(`pop-up "${head}": ${text}`); return Promise.resolve(); },
    exit: (code) => { did.push(`exit ${code}`); },
    say: (line) => did.push(`log: ${line}`),
  });
  return { did, stop };
}

test('a new version that fails right after an update is rolled back: the previous one starts, told why', async () => {
  const s = stopping();
  await s.stop('The tracker could not start: boom', { rollback: true });
  // (what each step is, with the log lines by their start: their words may change)
  const steps = s.did.map((x) => (x.startsWith('log: App update:') ? 'log: App update' : x));
  assert.deepEqual(steps, ['log: Stopped: The tracker could not start: boom', 'reason: The tracker could not start: boom',
    'restore --after-update=77:8765 --restored', 'log: App update', 'exit 1'],
  'no pop-up: the previous version says what happened once it runs');
  assert.match(s.did[3], /previous version was restored/);
  // the reason can't be left: the previous version is put back all the same
  const noReason = stopping({ reasonFails: true });
  await noReason.stop('boom', { rollback: true });
  assert.ok(noReason.did.includes('restore --after-update=77:8765 --restored'));
});

test('no roll back without an update, without a previous exe, or when it is not the new version\'s fault', async () => {
  const cases = [
    [{ afterUpdate: null }, { rollback: true }], // a normal start: there is nothing to go back to
    [{ previous: false }, { rollback: true }], // the previous exe is gone
    [{}, {}], // a failure no version is to blame for (the ports are taken)
  ];
  for (const [given, options] of cases) {
    const s = stopping(given);
    await s.stop('It failed.', options);
    assert.deepEqual(s.did, ['log: Stopped: It failed.', 'pop-up "The tracker stopped": It failed.', 'exit 1'], JSON.stringify(given));
  }
});

test('a previous version that can\'t be put back: the reason is taken back, and the player is told', async () => {
  const s = stopping({ restoreFails: true });
  await s.stop('boom', { rollback: true });
  assert.deepEqual(s.did.map((x) => (x.startsWith('log: App update:') ? 'log: App update' : x)), ['log: Stopped: boom',
    'reason: boom', 'log: App update', 'forget reason', 'pop-up "The tracker stopped": boom', 'exit 1']);
  assert.match(s.did[2], /could not restore the previous version: the old exe is in use/, 'with why, in the log');
});

test('another tracker on the same folder: it shows its window when it answers, else the player is told how to end it', async () => {
  const held = { pid: 42, port: 8770 };
  const answering = starting({ holdFolder: () => held, answers: async () => true });
  assert.equal(await answering.go(), 'handed over');
  assert.deepEqual(answering.did.slice(-3), ['locate', 'use port 8770', 'hand over']);
  const silent = starting({ holdFolder: () => held });
  assert.equal(await silent.go(), 'folder in use');
  assert.match(silent.did.at(-1), /^stop: Another RumbleTracker is already using this folder but is not answering\./);
  assert.ok(!silent.did.includes('open log') && !silent.did.includes('unpack'));
});

test('a tracker that is closing is waited for, then the start looks for a port again and goes on', async () => {
  let looks = 0;
  const s = starting({
    findPort: async () => {
      s.did.push('find port');
      return ++looks === 1 ? { running: true, port: 8767 } : { running: false, port: 8765 };
    },
    handOver: async () => { s.did.push('hand over'); return looks === 1 ? 'stopping' : undefined; },
  });
  assert.equal(await s.go(), 'running');
  assert.deepEqual(s.did.slice(0, 7), ['wait for old', 'find port', 'use port 8767', 'hand over',
    'log: The tracker at port 8767 is closing, so this start waits for it to end', 'wait for end 8767', 'find port']);
  assert.equal(s.did.at(-1), 'started');
  assert.ok(!s.did.some((x) => x.startsWith('stop')), 'no pop-up while it waits');
});

test('a closing tracker that has not ended after the wait: the player is told how to end it', async () => {
  const s = starting({
    findPort: async () => ({ running: true, port: 8767 }),
    handOver: async () => 'stopping',
    waitForEnd: async () => false,
  });
  assert.equal(await s.go(), 'folder in use');
  assert.match(s.did.at(-1), /^stop: Another RumbleTracker is already using this folder but is not answering\./);
});

test('a port taken at the last moment: the ports are looked over again, and the next free one is used', async () => {
  const s = starting({ findPort: async () => { s.did.push('find port'); return { running: false, port: 8766 }; } });
  assert.equal(await portTaken(s.steps, 8765), 8766);
  assert.deepEqual(s.did, ['log: Port 8765 was taken while the tracker started', 'find port', 'use port 8766']);
});

test('a port taken at the last moment by a tracker that now runs: its window is shown, and no port is given', async () => {
  const s = starting({ findPort: async () => ({ running: true, port: 8765 }) });
  assert.equal(await portTaken(s.steps, 8765), null);
  assert.deepEqual(s.did.slice(1), ['use port 8765', 'hand over']);
});

test('a port taken at the last moment, and no port free now: the pop-up says so', async () => {
  const s = starting({ findPort: async () => ({ running: false, port: null }) });
  assert.equal(await portTaken(s.steps, 8765), null);
  assert.match(s.did.at(-1), /^stop: Other programs are using every port/);
});

test('with PowerShell locked down, the tracker says so and stops before it asks or opens anything', async () => {
  const s = starting({ lockedDown: async () => true });
  assert.equal(await s.go(), 'locked down');
  assert.deepEqual(s.did, ['wait for old', 'find port', 'use port 8766', 'take lock', 'say locked down']);
});

test('a running tracker that is another version or from another folder is not handed over to: it is said, and nothing else', async () => {
  const s = starting({ findPort: async () => { s.did.push('find port'); return { running: true, port: 8767 }; },
    refusal: async (port) => (port === 8767 ? 'Another one runs.' : null) });
  assert.equal(await s.go(), 'other tracker');
  assert.deepEqual(s.did, ['wait for old', 'find port', 'use port 8767', 'refuse "Another one runs."']);
});
