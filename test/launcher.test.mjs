// The launcher as one file (tools/join-launcher.mjs): an exe starts from a single script, so the build joins
// desktop/launcher.cjs with the parts it requires. The joined launcher can't run here (it is the exe's start), so its
// joining is tried on small files, and the real one is checked for what would stop an exe from starting.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { joinLauncher } from '../tools/join-launcher.mjs';

const LAUNCHER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'desktop', 'launcher.cjs');
// An exe's require: Node's own modules and nothing from disk.
const nodeOnly = (name) => {
  assert.match(name, /^node:/, `an exe can't require ${name}`);
  return createRequire(import.meta.url)(name);
};

test('joined files run as they do apart', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rt-join-'));
  try {
    fs.mkdirSync(path.join(dir, 'parts'));
    fs.writeFileSync(path.join(dir, 'main.cjs'), `'use strict';
      const { greet, loads } = require('./parts/greet.cjs');
      const again = require("./parts/greet.cjs");
      out.said = greet('tracker');
      out.loads = loads() + again.loads();`);
    // (a part that requires another by a path from its own folder, and one of Node's modules)
    fs.writeFileSync(path.join(dir, 'parts', 'greet.cjs'), `const path = require('node:path');
      const { mark } = require('./mark.cjs');
      let loaded = 0;
      loaded++;
      exports.greet = (name) => path.posix.join('hello', name) + mark;
      exports.loads = () => loaded;`);
    fs.writeFileSync(path.join(dir, 'parts', 'mark.cjs'), 'module.exports = { mark: "!" };');
    const joined = joinLauncher(path.join(dir, 'main.cjs'));
    const out = {};
    vm.runInNewContext(joined, { require: nodeOnly, out });
    assert.equal(out.said, 'hello/tracker!');
    assert.equal(out.loads, 2, 'a part runs once, however often it is required');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a file that requires nothing by path stays as it is', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rt-join-'));
  try {
    const text = "'use strict';\nconst fs = require('node:fs');\n";
    fs.writeFileSync(path.join(dir, 'main.cjs'), text);
    assert.equal(joinLauncher(path.join(dir, 'main.cjs')), text);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('the joined launcher is one script that requires only Node\'s own modules', () => {
  const joined = joinLauncher(LAUNCHER);
  assert.doesNotThrow(() => new vm.Script(joined, { filename: 'launcher.cjs' }));
  assert.ok(joined.startsWith("'use strict';"));
  const required = [...joined.matchAll(/\brequire\(([^)]*)\)/g)].map((m) => m[1]);
  assert.ok(required.length > 10);
  for (const name of required) assert.match(name, /^'node:[a-z/_]+'$/, `require(${name})`);
  // the folder's part is in it, and the launcher takes its functions from there
  assert.match(joined, /"launcher\/folder\.cjs": function \(module, exports, require\) \{/);
  assert.match(joined, /\} = __part\("launcher\/folder\.cjs"\);/);
});
