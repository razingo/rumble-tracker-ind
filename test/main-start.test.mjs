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

// A data folder with game data in it (so the tracker does not read the game's own files, as on a first start).
function dataFolder() {
  const dir = scratchDir();
  dir.file('gamedata/rules.json', JSON.stringify(RULES));
  dir.file('gamedata/minis.json', JSON.stringify({ minis: [] }));
  return dir;
}

function run(port, dir) {
  const child = spawn(process.execPath, [MAIN], { env: { ...process.env, RUMBLE_DATA_DIR: dir, RUMBLE_PORT: String(port) } });
  const run = { child, out: '', exit: new Promise((resolve) => child.once('exit', resolve)) };
  child.stdout.on('data', (d) => { run.out += d; });
  child.stderr.on('data', (d) => { run.out += d; });
  return run;
}

test('the tracker answers as soon as it listens, before the first read of the saves is done', async () => {
  const dir = dataFolder();
  const port = await freePort();
  const started = run(port, dir.dir);
  try {
    // (the page, with its security headers, comes before the line about the accounts found is printed)
    let res;
    await until(async () => {
      res = await fetch(`http://127.0.0.1:${port}/`).catch(() => null);
      return res?.ok;
    }, { tries: 500, every: 20 });
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.match(res.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    assert.match(started.out, /running at/);
    assert.doesNotMatch(started.out, /Accounts found/, 'it was answering before the first read was done');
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
