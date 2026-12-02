// Reading a game bundle (tools/gamedata/unityfs.mjs) that is damaged, or made to look like more than it is: its sizes
// are held to the file's own length and LZ4's offsets to the data, so a bad bundle is an error, not a huge allocation
// or a read outside the data. And the names from the game that become file names (tools/gamedata/build.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readBundle } from '../tools/gamedata/unityfs.mjs';
import { safeName } from '../tools/gamedata/build.mjs';
import { scratchDir } from './helpers.mjs';

/** A small UnityFS bundle: its table uncompressed, one block (`type` 0 plain, 2 LZ4), one file of `size` at 0. */
function bundle({ data, u = data.length, type = 0, size = u, blocks = 1, nodes = 1 }) {
  const be32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };
  const be16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16BE(n); return b; };
  const be64 = (n) => { const b = Buffer.alloc(8); b.writeBigInt64BE(BigInt(n)); return b; };
  const info = Buffer.concat([Buffer.alloc(16), be32(blocks), be32(u), be32(data.length), be16(type), be32(nodes),
    be64(0), be64(size), be32(4), Buffer.from('CAB-test\0', 'latin1')]);
  return Buffer.concat([Buffer.from('UnityFS\0', 'latin1'), be32(6), Buffer.from('5.x.x\0', 'latin1'),
    Buffer.from('2022.3\0', 'latin1'), be64(0), be32(info.length), be32(info.length), be32(0), info, data]);
}

test('a bundle reads, and one that says more than it holds is an error', () => {
  const { at, cleanup } = scratchDir('rt-bundle-');
  try {
    const read = (bytes) => {
      fs.writeFileSync(at('b.bundle'), bytes);
      return readBundle(at('b.bundle'));
    };
    assert.deepEqual(read(bundle({ data: Buffer.from('hello') })).files.map((f) => [f.path, f.data.toString()]),
      [['CAB-test', 'hello']]);
    // LZ4: four letters as they are, then four more copied from them
    const lz4 = Buffer.from([0x40, ...Buffer.from('abcd'), 4, 0]);
    assert.equal(read(bundle({ data: lz4, u: 8, type: 2 })).files[0].data.toString(), 'abcdabcd');
    assert.throws(() => read(bundle({ data: Buffer.from('hello'), size: 50 })), /damaged bundle: CAB-test is outside/);
    assert.throws(() => read(bundle({ data: lz4, u: 2 ** 31, type: 2 })), /damaged bundle: a block of 7 bytes said to hold/);
    assert.throws(() => read(bundle({ data: Buffer.from([0x10, 0x61, 9, 0]), u: 8, type: 2 })), /LZ4 match out of bounds/);
    assert.throws(() => read(bundle({ data: Buffer.from([0xf0, 255, 255]), u: 600, type: 2 })), /LZ4 data ends early/);
    assert.throws(() => read(bundle({ data: Buffer.from('hello'), blocks: 100000 })), /more blocks than its table holds/);
    assert.throws(() => read(bundle({ data: Buffer.from('hello'), nodes: 100000 })), /more files than its table holds/);
    assert.throws(() => read(bundle({ data: Buffer.from('hello') }).subarray(0, 60)), /damaged bundle/);
  } finally {
    cleanup();
  }
});

test('a name from the game becomes a file name only when it can\'t lead out of its folder', () => {
  for (const ok of ['Store_Tex_Gold', 'Store_Tex_ZoneBundleBlackrock Mtn', 'icon-1.png', 'A.b_c-d']) assert.ok(safeName(ok), ok);
  for (const bad of ['..', '../x', 'a/b', 'a\\b', 'C:x', '.hidden', ' lead', 'trail ', 'dot.', 'a..b', '', 'x'.repeat(241),
    7, null]) assert.equal(safeName(bad), false, String(bad));
});
