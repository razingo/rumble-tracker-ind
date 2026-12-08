// Starts server/main.mjs the way RumbleTracker.exe's launcher does, attached through server/host.mjs, for the tests of
// test/main-start.test.mjs. It is started as its own process with the data folder in RUMBLE_DATA_DIR and the port in
// RUMBLE_PORT. What the server asks the launcher for is written to stdout as "launcher: <what> <value>" lines.
//   FAKE_NEXT_PORTS  the ports a port that was taken is answered with, in turn (comma separated); an empty one means
//                    "the launcher took over" (it showed a running tracker, or its pop-up)
//   FAKE_CLOSE       closes the window as soon as the page answers (the player closes it at once)
//   FAKE_THROW       once the page answers, throws an error that nothing catches
//   FAKE_SERVER_ERROR  once the page answers, has the server report an error (as a failing system would)
import http from 'node:http';
import { host } from '../server/host.mjs';

const say = (line) => process.stdout.write(`launcher: ${line}\n`);
const next = (process.env.FAKE_NEXT_PORTS || '').split(',');

host.attach({
  options: { port: Number(process.env.RUMBLE_PORT), dataDir: process.env.RUMBLE_DATA_DIR, key: null, storage: null },
  applyUpdate: async () => {},
  restart: () => say('restart'),
  takeScreenshot: () => say('screenshot'),
  showWindow: () => say('show'),
  uninstall: () => say('uninstall'),
  portTaken: async (port) => {
    say(`port-taken ${port}`);
    const answer = next.shift();
    if (answer) return Number(answer);
    setInterval(() => {}, 1000); // (as the real launcher's pop-up keeps the process until it ends it)
    return null;
  },
});
/** Runs `fn` once the page answers. */
function onceServed(fn) {
  const port = Number(process.env.RUMBLE_PORT);
  let done = false;
  const look = setInterval(async () => {
    if (!(await fetch(`http://127.0.0.1:${port}/`).catch(() => null))?.ok || done) return;
    done = true;
    clearInterval(look);
    fn();
  }, 2);
}
if (process.env.FAKE_CLOSE) {
  onceServed(() => {
    say('window closed');
    host.windowClosed();
  });
}
if (process.env.FAKE_THROW) {
  onceServed(() => setTimeout(() => {
    say('throws');
    throw new Error('Something nobody caught');
  }));
}
if (process.env.FAKE_SERVER_ERROR) {
  // (the server is found among what keeps the process running: the launcher has no hold of it)
  onceServed(() => {
    const server = process._getActiveHandles().find((h) => h instanceof http.Server && h.listening);
    say('server error');
    server.emit('error', new Error('The network stopped'));
  });
}
await import('../server/main.mjs');
