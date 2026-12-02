// Minimal read-only UnityFS bundle reader (LZ4/LZ4HC or uncompressed blocks), and how the save spells a game
// object's ID. What the table builders share for reading the game's data out of the bundles is in game_objects.mjs.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

// LZ4 makes at most about 255 bytes of each byte it reads; a size said to be more than that is not a real block's.
const MOST_PER_BYTE = 255;
const damaged = (what) => new Error(`damaged bundle: ${what}`);

/** LZ4 block data `src` to its `outSize` bytes. Every length and offset is checked against both buffers. */
function lz4(src, outSize) {
  const dst = Buffer.alloc(outSize);
  let s = 0, d = 0;
  const more = () => {
    if (s >= src.length) throw damaged('LZ4 data ends early');
    return src[s++];
  };
  while (s < src.length) {
    const token = more();
    let lit = token >> 4;
    if (lit === 15) { let b; do { b = more(); lit += b; } while (b === 255); }
    if (s + lit > src.length || d + lit > dst.length) throw damaged('LZ4 literals out of bounds');
    src.copy(dst, d, s, s + lit); s += lit; d += lit;
    if (s >= src.length) break;
    const off = more() | (more() << 8);
    let ml = token & 15;
    if (ml === 15) { let b; do { b = more(); ml += b; } while (b === 255); }
    ml += 4;
    if (off === 0 || off > d || d + ml > dst.length) throw damaged('LZ4 match out of bounds');
    for (let i = 0; i < ml; i++, d++) dst[d] = dst[d - off];
  }
  return dst;
}

function decompress(buf, type, outSize) {
  if (type === 0) return buf;
  if (outSize > buf.length * MOST_PER_BYTE + 64) throw damaged(`a block of ${buf.length} bytes said to hold ${outSize}`);
  if (type === 2 || type === 3) return lz4(buf, outSize);
  throw new Error(`unsupported compression ${type}`);
}

/** Returns { files: [{ path, data: Buffer }] } */
export function readBundle(file) {
  const b = readFileSync(file);
  let p = 0;
  const cstr = () => {
    const e = b.indexOf(0, p);
    if (e < 0) throw damaged('a name without its end');
    const s = b.toString('latin1', p, e);
    p = e + 1;
    return s;
  };
  if (cstr() !== 'UnityFS') throw new Error('not UnityFS');
  const version = b.readUInt32BE(p); p += 4;
  cstr(); cstr();
  p += 8; // total size
  const cInfo = b.readUInt32BE(p); p += 4;
  const uInfo = b.readUInt32BE(p); p += 4;
  const flags = b.readUInt32BE(p); p += 4;
  if (version >= 7) p = (p + 15) & ~15;
  let infoStart = p;
  if (flags & 0x80) infoStart = b.length - cInfo;
  if (cInfo > b.length || infoStart < 0 || infoStart + cInfo > b.length) throw damaged('its table is outside the file');
  const info = decompress(b.subarray(infoStart, infoStart + cInfo), flags & 0x3f, uInfo);
  if (!(flags & 0x80)) p += cInfo;
  if (flags & 0x200) p = (p + 15) & ~15;
  let q = 16;
  const blockCount = info.readInt32BE(q); q += 4;
  if (blockCount < 0 || q + blockCount * 10 > info.length) throw damaged('more blocks than its table holds');
  const blocks = [];
  for (let i = 0; i < blockCount; i++) { blocks.push({ u: info.readUInt32BE(q), c: info.readUInt32BE(q + 4),
    f: info.readUInt16BE(q + 8) }); q += 10; }
  const nodeCount = info.readInt32BE(q); q += 4;
  if (nodeCount < 0 || q + nodeCount * 21 > info.length) throw damaged('more files than its table holds');
  const nodes = [];
  for (let i = 0; i < nodeCount; i++) {
    const off = Number(info.readBigInt64BE(q)); const size = Number(info.readBigInt64BE(q + 8)); q += 20;
    const e = info.indexOf(0, q);
    if (e < 0) throw damaged('a file name without its end');
    const path = info.toString('latin1', q, e); q = e + 1;
    nodes.push({ off, size, path });
  }
  const parts = [];
  // (the blocks are within the file, and what they hold at most what LZ4 can make of them)
  if (p + blocks.reduce((sum, bl) => sum + bl.c, 0) > b.length) throw damaged('its blocks run past its end');
  for (const bl of blocks) { parts.push(decompress(b.subarray(p, p + bl.c), bl.f & 0x3f, bl.u)); p += bl.c; }
  const stream = Buffer.concat(parts);
  for (const n of nodes) {
    if (!(n.off >= 0 && n.size >= 0 && n.off + n.size <= stream.length)) throw damaged(`${n.path} is outside its data`);
  }
  return { files: nodes.map((n) => ({ path: n.path, data: stream.subarray(n.off, n.off + n.size) })) };
}

/** Every .bundle file under `dir` whose name passes `wanted` (all of them without one), folder by folder. */
export function bundleFiles(dir, wanted = () => true) {
  const out = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.bundle') && wanted(e.name)) out.push(p);
    }
  };
  walk(dir);
  return out;
}

// The save stores an ID as the GUID's 32 hex digits in another order: guid[i] = saveId[PERM[i]].
const PERM = [8, 9, 10, 11, 12, 13, 14, 15, 4, 5, 6, 7, 0, 1, 2, 3, 30, 31, 28, 29, 26, 27, 24, 25, 22, 23, 20, 21, 18, 19, 16, 17];
/** The ID the save uses for a game object's GUID. */
export const saveIdOf = (guid) => {
  const id = [];
  PERM.forEach((p, i) => { id[p] = guid[i]; });
  return id.join('');
};
/** The GUID of the game object the save calls `id`. */
export const guidOfSaveId = (id) => PERM.map((p) => id[p]).join('');
