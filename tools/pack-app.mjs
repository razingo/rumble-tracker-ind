// The app's files as the one blob an exe carries (the asset app.bin), which the launcher unpacks at a version's first
// start (desktop/launcher/update.cjs):
//   [u32 index length][index JSON][the files' bytes, one after another, deflated together]
// The index is { version, hash, deflated: true, files: [[path, offset, size, sha256], ...] }. The hash is of the list
// and the bytes, and names the folder the files are unpacked to, so a build that differs gets a folder of its own.
import { deflateSync } from 'node:zlib';
import { sha256 } from '../server/update/appupdate.mjs';

/** Packs `files` ([[path with / between its parts, Buffer], ...]) of a version. Returns { blob, index, bytes }. */
export function packApp(files, version) {
  let offset = 0;
  const index = { version, hash: '', deflated: true, files: [] };
  for (const [rel, buf] of files) {
    index.files.push([rel, offset, buf.length, sha256(buf)]);
    offset += buf.length;
  }
  const data = Buffer.concat(files.map((f) => f[1]));
  index.hash = sha256(Buffer.concat([Buffer.from(JSON.stringify(index.files)), data]));
  const indexBuf = Buffer.from(JSON.stringify(index));
  const head = Buffer.alloc(4);
  head.writeUInt32LE(indexBuf.length);
  return { blob: Buffer.concat([head, indexBuf, deflateSync(data)]), index, bytes: data.length };
}
