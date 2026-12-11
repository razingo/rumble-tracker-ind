// Whether Warcraft Rumble runs (server/platform/windows/watch.mjs): the tracker's own watcher, with its process and
// its waiting stood in for, and the tray icon's reports with the watcher as what the tracker falls back on. And the
// one reader of a program's lines (desktop/talk.cjs), which the launcher's window part uses too.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import talk from '../desktop/talk.cjs';
import { watchGame, watchGameFromTray, RESTART_AFTER, FAILURES } from '../server/platform/windows/watch.mjs';

const { gameOn: ON, gameOff: OFF } = talk.WINDOW;
// (what was written to a stream is read once the work queued now is done)
const settle = () => new Promise((done) => { setImmediate(done); });

/** Watching processes that are started on request: `started` are those made so far, `waits` what was waited for. */
function watchers() {
  const started = [], waits = [];
  const start = () => {
    const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough() });
    child.says = async (text) => { child.stdout.write(text); await settle(); };
    started.push(child);
    return child;
  };
  const later = (fn, ms) => waits.push({ fn, ms });
  /** Lets the wait before a restart pass. */
  const pass = () => waits.shift().fn();
  return { started, waits, start, later, pass };
}

test('a program\'s output is heard a whole line at a time, however it arrives', async () => {
  const stream = new PassThrough();
  const heard = [];
  talk.eachLine(stream, (line) => heard.push(line));
  for (const piece of ['qu', 'it\r\nga', 'me 1\n', '\n  closed  \nhalf']) stream.write(piece);
  await settle();
  assert.deepEqual(heard, ['quit', 'game 1', '', 'closed'], 'a line not ended yet waits for its end');
  stream.write(' a line\n');
  await settle();
  assert.equal(heard.at(-1), 'half a line');
});

test('the watcher tells when the game starts and closes, each change once', async () => {
  const w = watchers();
  const told = [];
  const game = watchGame((running) => told.push(running), () => told.push('failed'), w);
  assert.equal(game.running(), null, 'not known before the first report');
  assert.equal(w.started.length, 1);
  await w.started[0].says(`${OFF}\n`);
  assert.deepEqual([told, game.running()], [[false], false], 'the first report is told');
  await w.started[0].says(`${OFF}\nsomething else\n${ON}\n${ON}\n`);
  assert.deepEqual([told, game.running()], [[false, true], true], 'the same again, and lines that are no report, tell nothing');
  await w.started[0].says(`${OFF}\n`);
  assert.deepEqual(told, [false, true, false]);
});

test('a watcher that stops is started again after a wait, and given up after three stops in a row', async () => {
  const w = watchers();
  const told = [];
  const game = watchGame((running) => told.push(running), (why) => told.push(why), w);
  await w.started[0].says(`${ON}\n`);
  // it stops: whether the game runs is not known any more, and it is started again
  w.started[0].emit('error', new Error('spawn failed'));
  w.started[0].emit('close', 1); // (both can come for one stop: it counts once)
  assert.equal(game.running(), null);
  assert.deepEqual(w.waits.map((x) => x.ms), [RESTART_AFTER]);
  assert.equal(w.started.length, 1, 'not before the wait is over');
  w.pass();
  assert.equal(w.started.length, 2);
  // the new one reports the same state as before the stop: it is told again, as nothing was known in between
  await w.started[1].says(`${ON}\n`);
  assert.deepEqual(told, [true, true]);
  // a report between stops starts the count anew
  for (let i = 0; i < FAILURES - 1; i++) {
    w.started.at(-1).emit('close', 0);
    w.pass();
  }
  await w.started.at(-1).says(`${OFF}\n`);
  assert.deepEqual(told, [true, true, false]);
  // three stops with no report between them: given up, with the reason, and not started again
  const before = w.started.length;
  w.started.at(-1).emit('close', 3);
  w.pass();
  w.started.at(-1).emit('close', 3);
  w.pass();
  w.started.at(-1).stderr.write('#< CLIXML\r\n<Objs><S S="Error">Access is denied._x000D__x000A_</S></Objs>');
  await settle();
  w.started.at(-1).emit('close', 7);
  assert.deepEqual(told.at(-1), 'the game watcher stopped (exit 7: Access is denied.)', 'with what it said, as one line');
  assert.deepEqual([w.waits.length, w.started.length, game.running()], [0, before + 2, null]);
  assert.equal(FAILURES, 3);
});

test('where there is nothing to watch with, nothing is known and nothing is retried', () => {
  const waits = [];
  const game = watchGame(() => assert.fail('nothing to tell'), () => assert.fail('nothing failed'),
    { start: () => null, later: (fn, ms) => waits.push(ms) });
  assert.equal(game.running(), null);
  assert.deepEqual(waits, []);
});

test('in the exe the tray icon tells, and the tracker\'s own watcher takes over when it stops telling', async () => {
  const told = [];
  let report, stopped;
  const tray = (change, failed) => { report = change; stopped = failed; };
  const w = watchers();
  const own = [];
  const watch = (onChange, onFail) => { own.push('started'); return watchGame(onChange, onFail, w); };
  const game = watchGameFromTray((running) => told.push(running), (why) => told.push(why), { tray, watch });
  assert.equal(game.running(), null);
  report(true);
  assert.deepEqual([told, game.running(), own], [[true], true, []], 'no process of its own while the tray tells');
  report(false);
  assert.equal(game.running(), false);
  // the tray icon's process is gone for good
  stopped();
  assert.deepEqual([own, game.running()], [['started'], null], 'its own watcher starts, and nothing is known until it reports');
  stopped();
  assert.equal(own.length, 1, 'once');
  await w.started[0].says(`${ON}\n`);
  assert.deepEqual([told, game.running()], [[true, false, true], true]);
  // a late word from the tray is not taken: the tracker's own watcher is the one that knows now
  report(false);
  assert.deepEqual([told.length, game.running()], [3, true]);
  // and when that one gives up too, the tracker is told
  for (let i = 0; i < FAILURES; i++) {
    w.started.at(-1).emit('close', 1);
    if (i < FAILURES - 1) w.pass();
  }
  assert.equal(told.at(-1), 'the game watcher stopped (exit 1)');
  assert.equal(game.running(), null);
});

test('tasklist\'s lines name the Windows session of each process, and a game in another session is not counted', async () => {
  const { sessionsIn, gameRunningOnce } = await import('../server/platform/windows/watch.mjs');
  const csv = '"WarcraftRumble.exe","4120","Console","1","1,204,112 K"\r\n"WarcraftRumble.exe","9908","RDP-Tcp#3","3","900 K"\r\n';
  assert.deepEqual(sessionsIn(csv), ['1', '3']);
  assert.deepEqual(sessionsIn('INFO: No tasks are running which match the specified criteria.\r\n'), []);
  assert.deepEqual(sessionsIn(''), []);
  // this PC's own: the tracker's session has no WarcraftRumble.exe in it, so the answer is false whatever runs
  // elsewhere
  assert.equal(typeof await gameRunningOnce(), 'boolean');
});
