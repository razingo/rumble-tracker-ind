// The server started as the program (server/main.mjs): it answers while it reads the saves for the first time, and
// a port that is taken is said plainly.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { freePort, scratchDir, until, RULES } from './helpers.mjs';

const MAIN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'server', 'main.mjs');
// (the server as the exe starts it, attached to a launcher that only says what it was asked)
const IN_EXE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'fake-launcher.mjs');

// A data folder with game data in it (so the tracker does not read the game's own files, as on a first start).
function dataFolder() {
  const dir = scratchDir();
  dir.file('gamedata/rules.json', JSON.stringify(RULES));
  dir.file('gamedata/minis.json', JSON.stringify({ minis: [] }));
  return dir;
}

// RT_NO_SYSTEM turns off what would reach out of the test: the game's registry, GitHub, the check whether the game runs
function run(port, dir, { exe = false, env = {} } = {}) {
  const child = spawn(process.execPath, [exe ? IN_EXE : MAIN],
    { env: { ...process.env, RT_NO_SYSTEM: '1', RUMBLE_DATA_DIR: dir, RUMBLE_PORT: String(port), ...env } });
  const run = { child, out: '', exit: new Promise((resolve) => child.once('exit', resolve)) };
  child.stdout.on('data', (d) => { run.out += d; });
  child.stderr.on('data', (d) => { run.out += d; });
  return run;
}

test('the tracker answers once it listens, with the same security headers as every page', async () => {
  const dir = dataFolder();
  const port = await freePort();
  const started = run(port, dir.dir);
  try {
    // (the page, with its security headers, comes as soon as the server listens)
    let res;
    await until(async () => {
      res = await fetch(`http://127.0.0.1:${port}/`).catch(() => null);
      return res?.ok;
    }, { tries: 500, every: 20 });
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.match(res.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    assert.match(started.out, /running at/);
    assert.match(started.out, /RT_NO_SYSTEM: the game's registry, GitHub and the game check are off/);
  } finally {
    started.child.kill();
    await started.exit;
    dir.cleanup();
  }
});

test('a port that is taken is said plainly, and the tracker stops', async () => {
  const dir = dataFolder();
  const holder = net.createServer();
  await new Promise((resolve) => holder.listen(0, '127.0.0.1', resolve));
  const started = run(holder.address().port, dir.dir);
  try {
    const code = await started.exit;
    assert.equal(code, 1);
    assert.match(started.out, /Port \d+ is already in use/);
  } finally {
    holder.close();
    started.child.kill();
    dir.cleanup();
  }
});

/** A port that some other program holds. */
async function heldPort() {
  const holder = net.createServer();
  await new Promise((resolve) => holder.listen(0, '127.0.0.1', resolve));
  return holder;
}

test('in the exe, a port taken at the last moment is handed to the launcher, and the next one it gives is used', async () => {
  const dir = dataFolder();
  const holder = await heldPort();
  const next = await freePort();
  const started = run(holder.address().port, dir.dir, { exe: true, env: { FAKE_NEXT_PORTS: String(next) } });
  try {
    let res;
    await until(async () => {
      res = await fetch(`http://127.0.0.1:${next}/`).catch(() => null);
      return res?.ok;
    }, { tries: 500, every: 20 });
    assert.match(started.out, new RegExp(`launcher: port-taken ${holder.address().port}`));
    assert.match(started.out, new RegExp(`running at http://localhost:${next}`));
  } finally {
    holder.close();
    started.child.kill();
    await started.exit;
    dir.cleanup();
  }
});

test('in the exe, a launcher that took over (it showed the running tracker) leaves the server waiting, not failing', async () => {
  const dir = dataFolder();
  const holder = await heldPort();
  const started = run(holder.address().port, dir.dir, { exe: true, env: { FAKE_NEXT_PORTS: '' } });
  try {
    await until(() => /launcher: port-taken/.test(started.out), { tries: 500, every: 20 });
    const ended = await Promise.race([started.exit, new Promise((resolve) => setTimeout(() => resolve('still running'), 500))]);
    assert.equal(ended, 'still running');
    assert.doesNotMatch(started.out, /already in use/);
  } finally {
    holder.close();
    started.child.kill();
    await started.exit;
    dir.cleanup();
  }
});

test('in the exe, the port is looked for again at most 3 times', async () => {
  const dir = dataFolder();
  const holders = await Promise.all([1, 2, 3, 4].map(heldPort));
  const [first, ...others] = holders.map((h) => h.address().port);
  const started = run(first, dir.dir, { exe: true, env: { FAKE_NEXT_PORTS: others.join(',') } });
  try {
    const code = await started.exit;
    assert.equal(code, 1);
    assert.equal(started.out.match(/launcher: port-taken/g).length, 3);
    assert.match(started.out, new RegExp(`Port ${others[2]} is already in use`));
  } finally {
    for (const h of holders) h.close();
    started.child.kill();
    dir.cleanup();
  }
});

test('in the exe, closing the window as soon as the page opens quits when that is the setting', async () => {
  const dir = dataFolder();
  dir.file('settings.json', JSON.stringify({ closeWindow: 'quit' }));
  // (no game to read: the tracker's stop would wait for a read of the game data)
  const started = run(await freePort(), dir.dir, { exe: true, env: { FAKE_CLOSE: '1', RUMBLE_GAME_DIR: dir.at('no-game') } });
  try {
    const ended = await Promise.race([started.exit, new Promise((resolve) => setTimeout(() => resolve('still running'), 10000))]);
    assert.equal(ended, 0, started.out);
    assert.match(started.out, /launcher: window closed[\s\S]*Window closed/);
  } finally {
    started.child.kill();
    dir.cleanup();
  }
});

test('in the exe, an error nothing caught is noted in Report a problem, and the tracker goes on', async () => {
  const dir = dataFolder();
  const port = await freePort();
  const started = run(port, dir.dir, { exe: true, env: { FAKE_THROW: '1', RUMBLE_GAME_DIR: dir.at('no-game') } });
  try {
    await until(() => /launcher: throws/.test(started.out), { tries: 500, every: 20 });
    let report;
    await until(async () => {
      report = await (await fetch(`http://127.0.0.1:${port}/api/report`)).json();
      return /Something nobody caught/.test(JSON.stringify(report));
    }, { tries: 200, every: 20 });
    assert.match(started.out, /Unexpected error: Error: Something nobody caught/);
    assert.equal(started.child.exitCode, null, 'still running');
  } finally {
    started.child.kill();
    await started.exit;
    dir.cleanup();
  }
});

test('in the exe, the server failing while the tracker runs stops it the normal way, with code 1', async () => {
  const dir = dataFolder();
  const started = run(await freePort(), dir.dir, { exe: true, env: { FAKE_SERVER_ERROR: '1', RUMBLE_GAME_DIR: dir.at('no-game') } });
  try {
    const ended = await Promise.race([started.exit, new Promise((resolve) => setTimeout(() => resolve('still running'), 10000))]);
    assert.equal(ended, 1, started.out);
    assert.match(started.out, /launcher: server error[\s\S]*The server stopped working: The network stopped[\s\S]*Backup: /);
    assert.ok(dir.files('backups').length, 'the backup was written');
  } finally {
    started.child.kill();
    dir.cleanup();
  }
});

for (const bad of ['abc', '99999', '0', '8e3']) {
  test(`from source, a RUMBLE_PORT of "${bad}" is ignored as in the exe: the shell's PORT, then the default, are used`, async () => {
    const dir = dataFolder();
    const port = await freePort();
    const started = run(port, dir.dir, { env: { RUMBLE_PORT: bad, PORT: String(port) } });
    try {
      await until(async () => (await fetch(`http://127.0.0.1:${port}/`).catch(() => null))?.ok, { tries: 500, every: 20 });
      assert.match(started.out, new RegExp(`running at http://localhost:${port}\\b`));
    } finally {
      started.child.kill();
      await started.exit;
      dir.cleanup();
    }
  });
}

test('in the exe, closing the window keeps the tracker running in the tray unless the setting is to quit', async () => {
  const dir = dataFolder();
  dir.file('settings.json', JSON.stringify({ closeWindow: 'tray' }));
  const started = run(await freePort(), dir.dir, { exe: true, env: { FAKE_CLOSE: '1', RUMBLE_GAME_DIR: dir.at('no-game') } });
  try {
    await until(() => /launcher: window closed/.test(started.out), { tries: 500, every: 20 });
    // (the close is handled in the turn it is told of: what would end the tracker has begun by the time it is seen)
    const ended = await Promise.race([started.exit, new Promise((resolve) => setTimeout(() => resolve('still running'), 500))]);
    assert.equal(ended, 'still running', started.out);
    assert.doesNotMatch(started.out, /Window closed/);
  } finally {
    started.child.kill();
    await started.exit;
    dir.cleanup();
  }
});
