// The launcher's part that keeps the window program running and hears what it reports (desktop/launcher/window.cjs),
// with a stand-in for the program: something that writes lines, takes lines, and stops.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { keepWindow, MAX_RESTARTS, RESTART_SPAN } from '../desktop/launcher/window.cjs';

/** The window program, standing in: its output and error output are written to with says() and complains(). */
function program() {
  const child = new EventEmitter();
  const pipe = () => Object.assign(new EventEmitter(), { setEncoding() {} });
  child.stdout = pipe();
  child.stderr = pipe();
  child.told = [];
  child.stdin = Object.assign(new EventEmitter(), { write: (line) => child.told.push(line) });
  child.says = (text) => child.stdout.emit('data', text);
  child.complains = (text) => child.stderr.emit('data', text);
  // (it ends: Node says 'exit', and 'close' once all its output was read)
  child.ends = (code) => {
    child.emit('exit', code);
    child.emit('close', code);
  };
  return child;
}
/** A window kept with stand-ins: what was started, what was reported on, and what went to the log. */
function kept({ quitting = () => false } = {}) {
  const started = [], heard = [], said = [];
  const note = (what) => (...more) => heard.push([what, ...more]);
  const window = keepWindow({
    start: (show) => {
      const child = program();
      started.push({ show, child });
      return child;
    },
    on: { closed: note('closed'), quit: note('quit'), game: note('game'), cantStart: note('cantStart'), gaveUp: note('gaveUp') },
    quitting,
    say: (line) => said.push(line),
  });
  return { window, started, heard, said };
}

test('each line the window program writes is heard for what it reports', () => {
  const { window, started, heard, said } = kept();
  window.open(true);
  assert.deepEqual(started.map((p) => p.show), [true]);
  const { child } = started[0];
  child.says('ready\r\ngame 0\r\n');
  child.says('ga'); // (a line can come in pieces)
  child.says('me 1\nclosed\n');
  child.says('no-webview The WebView2 runtime is not installed\n');
  child.says('quit\nshutdown\nno-webview-closed\n');
  child.says('something a later version says\n');
  assert.deepEqual(heard, [['game', false], ['game', true], ['closed'], ['quit', 'Quit from the tray'],
    ['quit', 'Windows is signing out or shutting down'], ['quit', 'Closed the pop-up about installing WebView2']]);
  assert.deepEqual(said, ['Window: WebView2 can\'t run (The WebView2 runtime is not installed)']);
});

test('the window program\'s process ID is known while it runs, for the pop-ups to find its window', () => {
  const { window, started } = kept({ quitting: () => true });
  assert.equal(window.pid(), null);
  window.open(false);
  started[0].child.pid = 4242;
  assert.equal(window.pid(), 4242);
  started[0].child.ends(0);
  assert.equal(window.pid(), null);
});

test('the window is asked to show through the program that runs, and a line says when none does', () => {
  const { window, started, said } = kept();
  window.show();
  assert.match(said[0], /asked to open, but the window program isn't running/);
  window.open(false);
  window.show();
  window.show();
  assert.deepEqual(started[0].child.told, ['show\n', 'show\n']);
  // (its input closing under a write is no error for the tracker)
  assert.doesNotThrow(() => started[0].child.stdin.emit('error', new Error('EPIPE')));
});

test('a window program that stops is started again without its window, a few times, and then given up on', () => {
  const { window, started, heard, said } = kept();
  window.open(true);
  for (let i = 0; i < MAX_RESTARTS; i++) {
    started.at(-1).child.complains('#< CLIXML\r\nSomething went wrong');
    started.at(-1).child.ends(1);
    assert.equal(started.length, i + 2, 'started again');
  }
  assert.deepEqual(started.map((p) => p.show), [true, ...Array(MAX_RESTARTS).fill(false)]);
  assert.equal(said.length, MAX_RESTARTS);
  assert.equal(said[0], 'The window and tray icon stopped (1): Something went wrong');
  assert.deepEqual(heard, []);
  // once more: it is left stopped, and the tracker is told it no longer hears whether the game runs
  started.at(-1).child.ends(0);
  assert.equal(started.length, MAX_RESTARTS + 1);
  assert.deepEqual(heard, [['gaveUp']]);
  assert.equal(said.length, MAX_RESTARTS, 'one that ends without an error or a complaint is not in the log');
  // the one that runs now is the one that is asked to show
  window.show();
  assert.match(said.at(-1), /isn't running/);
});

test('a window program that stops while the tracker is stopping is left stopped', () => {
  let stopping = false;
  const { window, started, heard } = kept({ quitting: () => stopping });
  window.open(false);
  stopping = true;
  started[0].child.ends(0);
  assert.equal(started.length, 1);
  assert.deepEqual(heard, []);
});

test('a window program that can\'t be started is reported, with the reason in the log', () => {
  const { window, started, heard, said } = kept();
  window.open(true);
  started[0].child.emit('error', new Error('spawn powershell.exe ENOENT'));
  assert.equal(heard.length, 1);
  assert.equal(heard[0][0], 'cantStart');
  assert.match(heard[0][1], /window and tray icon could not start\. Restart the PC/);
  assert.match(said[0], /spawn powershell\.exe ENOENT/);
  window.show();
  assert.match(said[1], /isn't running/);
});

test('stops far apart are each started again, however many: only quick ones in a row give up', () => {
  let at = 0;
  const started = [], heard = [];
  const window = keepWindow({ start: () => { const c = program(); started.push(c); return c; }, quitting: () => false,
    on: { gaveUp: () => heard.push('gaveUp') }, say: () => {}, now: () => at });
  window.open(false);
  // a tracker in the tray for weeks: a stop every few days
  for (let i = 0; i < 10; i++) {
    at += 3 * 24 * 60 * 60 * 1000;
    started.at(-1).ends(1);
  }
  assert.equal(started.length, 11, 'started again every time');
  assert.deepEqual(heard, []);
  // then stops a minute apart (the last stop above among them): the program can't run, and is given up on
  for (let i = 0; i < MAX_RESTARTS; i++) {
    at += 60 * 1000;
    started.at(-1).ends(1);
  }
  assert.deepEqual(heard, ['gaveUp']);
  assert.ok(RESTART_SPAN >= 5 * 60 * 1000);
});

test('the window program\'s last lines are heard before it is decided whether to start it again', () => {
  let stopping = false;
  const started = [], heard = [];
  const window = keepWindow({
    start: () => {
      const child = program();
      started.push(child);
      return child;
    },
    on: { closed() {}, quit: (reason) => { stopping = true; heard.push(reason); }, game() {}, cantStart() {}, gaveUp() {} },
    quitting: () => stopping,
    say: () => {},
  });
  window.open(true);
  // Quit in the tray: the program ends, and its "quit" line is read only after Node said it exited
  started[0].emit('exit', 0);
  started[0].says('quit\n');
  started[0].emit('close', 0);
  assert.deepEqual(heard, ['Quit from the tray']);
  assert.equal(started.length, 1, 'no second window program is started');
});

test('a request to show the window while the program restarts is kept, and the window opens once it is back', () => {
  const { window, started, said } = kept();
  window.open(false);
  started[0].child.emit('exit', 1); // (it stopped; its output is still being read)
  window.show();
  started[0].child.emit('close', 1);
  assert.deepEqual(started.map((p) => p.show), [false, true], 'started again with its window');
  assert.ok(!said.some((line) => /isn't running/.test(line)));
  // the next restart, with no request, is without the window again
  started[1].child.ends(1);
  assert.equal(started[2].show, false);
});

test('why the window program stopped goes to the log as its first error, not as the XML it wrote', () => {
  const { window, started, said } = kept({ quitting: () => true });
  window.open(false);
  started[0].child.complains('#< CLIXML\r\n<Objs><S S="Error">Add-Type : Cannot add type._x000D__x000A_</S>'
    + '<S S="Error">At line:1 char:1_x000D__x000A_</S></Objs>');
  started[0].child.ends(1);
  assert.deepEqual(said, ['The window and tray icon stopped (1): Cannot add type.']);
});

test('an error inside the window\'s events goes to the log', () => {
  const { window, started, said, heard } = kept();
  window.open(false);
  started[0].child.says('problem You cannot call a method on a null-valued expression.\n');
  assert.deepEqual(said, ['Window: error in the window program: You cannot call a method on a null-valued expression.']);
  assert.deepEqual(heard, []);
});
