// The parts of the release build (tools/build-release.mjs) that have logic or lists of their own, where the tests can
// load them: what goes into the exe and into the zip, the exe's version details, the mark that makes it a program
// without a console window, and the zip writer. Loading this file builds nothing.
import { deflateRawSync, crc32 } from 'node:zlib';
import { EXE_NAME } from '../web/scripts/lib/constants.js';

// The window's WebView2 libraries, which the exe carries (npm run fetch-webview2 puts them in desktop/webview2)
export const WEBVIEW2_LIBS = ['Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.WinForms.dll', 'WebView2Loader.dll',
  'arm64/WebView2Loader.dll'];

// The app's files
// [folder, allowed extensions (null: every file)]
export const APP_FILES = [
  ['server', ['.mjs']],
  ['web', ['.html', '.js', '.css', '.ico', '.woff2', '.txt']],
  // PowerShell scripts the launcher runs: the window and tray icon, Windows integration and uninstalling
  ['desktop/window.ps1', []],
  ['desktop/LilitaOne-Regular.ttf', []], // the title bar's font
  ['desktop/Nunito-SemiBold.ttf', []], // the tray menu's font, the page's for text
  ['desktop/integration.ps1', []],
  ['desktop/helpers.ps1', []], // what the window and the integration share: compiling their helpers
  ['desktop/uninstall.ps1', []],
  ['desktop/fresh-exe.ps1', []], // where the running exe is now: asked before an update and an uninstall
  ['desktop/launcher/throwaway.cjs', []], // the launcher's part that the server uses too (server/main.mjs)
  ['desktop/launcher/ports.cjs', []], // the launcher's part that the server uses too (server/main.mjs): what a port is
  ['desktop/launcher/env.cjs', []], // the launcher's part that the server uses too (server/zone.mjs)
  ['desktop/launcher/folder.cjs', []], // the launcher's part that the server uses too (server/storage.mjs)
  ['desktop/launcher/folder-risk.cjs', []], // which folder.cjs uses
  ['desktop/launcher/log.cjs', []], // how a user name is left out of a line, which the problem report does too
  ['desktop/launcher/player-files.cjs', []], // the table of the player's files, the launcher's and the server's
  ['desktop/look.cjs', []], // the look, which the server writes the page's style sheet from
  ['desktop/picker.cjs', []], // the folder pickers' rules, which the server lists folders by
  ['desktop/talk.cjs', []], // the words for whether the game runs, which the server's own watcher says too
  ...WEBVIEW2_LIBS.map((lib) => [`desktop/webview2/${lib}`, []]),
];

/**
 * What of tools/gamedata goes into the exe, as more of APP_FILES: the game-data builder's scripts and lists, and of
 * its own Python every file. Its working folder and what Python leaves behind when the scripts are run from source
 * have no place there. `names` are what is in tools/gamedata.
 */
export const builderFiles = (names) => names.filter((name) => name !== 'work' && name !== '__pycache__')
  .map((name) => (name === 'python' ? ['tools/gamedata/python', null] : [`tools/gamedata/${name}`, ['.mjs', '.py', '.json']]));

// What the zip players download holds next to each other, in a folder named after the version: [its name there, where
// it comes from]. The exe is the one just built; `root` is a path in the repository; `python` a file of the private
// Python (tools/gamedata/python) and `package` [a package of it, its license file's name], from the folder pip keeps
// about the package. Everything under THIRD-PARTY-NOTICES is the license of something the exe carries.
// Uninstalling removes these files again (desktop/uninstall.ps1 lists them: a test holds the two lists equal).
export const THIRD_PARTY = [
  ['Node.js-LICENSE.txt', { root: ['desktop', 'node-LICENSE.txt'] }],
  ['WebView2-LICENSE.txt', { root: ['desktop', 'webview2', 'LICENSE.txt'] }],
  ['WebView2-NOTICE.txt', { root: ['desktop', 'webview2', 'NOTICE.txt'] }],
  ['Font-LilitaOne-OFL.txt', { root: ['web', 'fonts', 'OFL-LilitaOne.txt'] }],
  ['Font-Nunito-OFL.txt', { root: ['web', 'fonts', 'OFL-Nunito.txt'] }],
  ['Python-LICENSE.txt', { python: 'LICENSE.txt' }],
  ['UnityPy-LICENSE.txt', { package: ['unitypy', 'LICENSE'] }],
  ['Pillow-LICENSE.txt', { package: ['pillow', 'LICENSE'] }],
  ['lz4-LICENSE.txt', { package: ['lz4', 'LICENSE'] }],
  ['Brotli-LICENSE.txt', { package: ['brotli', 'LICENSE'] }],
  ['texture2ddecoder-LICENSE.txt', { package: ['texture2ddecoder', 'LICENSE'] }],
  ['etcpak-LICENSE.txt', { package: ['etcpak', 'LICENSE'] }],
  ['astc-encoder-py-LICENSE.txt', { package: ['astc_encoder_py', 'LICENSE'] }],
  ['archspec-LICENSE-APACHE.txt', { package: ['archspec', 'LICENSE-APACHE'] }],
  ['archspec-LICENSE-MIT.txt', { package: ['archspec', 'LICENSE-MIT'] }],
  ['archspec-NOTICE.txt', { package: ['archspec', 'NOTICE'] }],
  ['fsspec-LICENSE.txt', { package: ['fsspec', 'LICENSE'] }],
  ['attrs-LICENSE.txt', { package: ['attrs', 'LICENSE'] }],
  ['tpk_ar-LICENSE.txt', { package: ['tpk_ar', 'LICENSE'] }],
];

export const ZIP_FILES = [
  [EXE_NAME, { exe: true }],
  ['README.md', { root: ['README.md'] }],
  ['LICENSE.txt', { root: ['LICENSE'] }],
  ['NOTICE.md', { root: ['NOTICE.md'] }],
  ...THIRD_PARTY.map(([name, from]) => [`THIRD-PARTY-NOTICES/${name}`, from]),
];

/**
 * The licence texts that travel inside the exe as well (the app's files `licences/<name>`, which Settings shows, and
 * which an update writes next to the exe: server/update/appupdate.mjs): the zip's, except the exe and the README.
 */
export const LICENCE_FILES = ZIP_FILES.filter(([name, from]) => !from.exe && name !== 'README.md');
/** Where the app's files hold the licence called `name` (its name in the zip). */
export const licencePath = (name) => `licences/${name}`;

/**
 * The exe's version information (Properties > Details), as a VS_VERSIONINFO resource. Each block is
 * [wLength, wValueLength, wType, key (UTF-16, NUL), padding, value, padding, children], 32-bit aligned.
 */
export function versionInfo(version, strings) {
  const [major, minor, patch] = version.split('.').map(Number);
  const utf16 = (s) => Buffer.from(`${s}\0`, 'utf16le');
  const pad4 = (b) => (b.length % 4 ? Buffer.concat([b, Buffer.alloc(4 - (b.length % 4))]) : b);
  const block = (key, type, value = Buffer.alloc(0), valueLength = 0, children = []) => {
    const head = pad4(Buffer.concat([Buffer.alloc(6), utf16(key)]));
    const parts = children.length ? [pad4(Buffer.concat([head, value])),
      ...children.map((c, i) => (i < children.length - 1 ? pad4(c) : c))] : [head, value];
    const b = Buffer.concat(parts);
    b.writeUInt16LE(b.length, 0);
    b.writeUInt16LE(valueLength, 2);
    b.writeUInt16LE(type, 4);
    return b;
  };
  const fixed = Buffer.alloc(52);
  [0xFEEF04BD, 0x00010000, (major << 16) | minor, patch << 16, (major << 16) | minor, patch << 16, 0x3F, 0, 0x40004, 1, 0, 0, 0]
    // Signature, struct version, file/product version, flags, VOS_NT_WINDOWS32, VFT_APP.
    .forEach((v, i) => fixed.writeUInt32LE(v >>> 0, i * 4));
  const string = (k, v) => block(k, 1, utf16(v), v.length + 1);
  // en-US, Unicode
  const translation = Buffer.alloc(4);
  translation.writeUInt16LE(0x0409, 0);
  translation.writeUInt16LE(0x04B0, 2);
  return block('VS_VERSION_INFO', 0, fixed, fixed.length, [
    block('StringFileInfo', 1, undefined, 0, [block('040904B0', 1, undefined, 0, Object.entries(strings).map(([k, v]) => string(k, v)))]),
    block('VarFileInfo', 1, undefined, 0, [block('Translation', 0, translation, translation.length)]),
  ]);
}

/**
 * Marks an exe (its bytes, changed in place) as a GUI program, so that Windows opens no console window for it. Throws
 * when it is not a 64-bit Windows program. (The subsystem is at e_lfanew + 4 + 20 + 68.)
 */
export function markAsGui(exe) {
  const pe = exe.length > 0x40 ? exe.readUInt32LE(0x3c) : -1;
  if (pe < 0 || pe + 24 + 70 > exe.length || exe.readUInt32LE(pe) !== 0x4550 || exe.readUInt16LE(pe + 24) !== 0x20b) {
    throw new Error('unexpected exe header: cannot set the GUI subsystem.');
  }
  exe.writeUInt16LE(2, pe + 24 + 68); // IMAGE_SUBSYSTEM_WINDOWS_GUI
  return exe;
}

/** Where an exe's PE header starts, checked to be a 64-bit Windows program's; -1 when it is not one. */
function peStart(exe) {
  const pe = exe.length > 0x40 ? exe.readUInt32LE(0x3c) : -1;
  return pe >= 0 && pe + 24 + 240 <= exe.length && exe.readUInt32LE(pe) === 0x4550 && exe.readUInt16LE(pe + 24) === 0x20b ? pe : -1;
}

/**
 * The checksum Windows keeps in an exe's header (what imagehlp's CheckSumMappedFile works out): its 16-bit words added
 * with the carry folded back, the checksum's own field left out, plus the file's length.
 */
export function peChecksum(exe) {
  const pe = peStart(exe);
  if (pe < 0) throw new Error('unexpected exe header: cannot work out its checksum.');
  const field = pe + 24 + 64;
  let sum = 0;
  for (let i = 0; i < exe.length; i += 2) {
    if (i === field || i === field + 2) continue;
    sum += i + 1 < exe.length ? exe.readUInt16LE(i) : exe[i];
    sum = (sum & 0xffff) + (sum >>> 16);
  }
  sum = (sum & 0xffff) + (sum >>> 16);
  return (sum + exe.length) >>> 0;
}

/** Writes peChecksum() into the exe's header (its bytes, changed in place). */
export function setPeChecksum(exe) {
  exe.writeUInt32LE(peChecksum(exe), peStart(exe) + 24 + 64);
  return exe;
}

/**
 * The resources of one numbered type in an exe (24 is the manifest), as [{ id, lang, data }]: read from its resource
 * directory, as Windows reads them. Throws when the exe is not a 64-bit Windows program.
 */
export function peResources(exe, type) {
  const pe = peStart(exe);
  if (pe < 0) throw new Error('unexpected exe header: cannot read its resources.');
  const opt = pe + 24;
  const rsrcRva = exe.readUInt32LE(opt + 112 + 2 * 8);
  if (!rsrcRva) return [];
  const sections = opt + exe.readUInt16LE(pe + 20);
  const offsetOf = (rva) => {
    for (let i = 0; i < exe.readUInt16LE(pe + 6); i++) {
      const s = sections + 40 * i;
      const [va, size, raw] = [exe.readUInt32LE(s + 12), Math.max(exe.readUInt32LE(s + 8), exe.readUInt32LE(s + 16)),
        exe.readUInt32LE(s + 20)];
      if (rva >= va && rva < va + size) return raw + rva - va;
    }
    throw new Error(`no section holds RVA ${rva}`);
  };
  const base = offsetOf(rsrcRva);
  /** The entries of the directory at `at`: [{ id, to, dir }] (ids only; named entries are skipped). */
  const entries = (at) => {
    const d = base + at;
    const named = exe.readUInt16LE(d + 12);
    const all = named + exe.readUInt16LE(d + 14);
    const out = [];
    for (let i = named; i < all; i++) {
      const e = d + 16 + 8 * i;
      const to = exe.readUInt32LE(e + 4);
      out.push({ id: exe.readUInt32LE(e) & 0xffff, to: to & 0x7fffffff, dir: (to & 0x80000000) !== 0 });
    }
    return out;
  };
  const out = [];
  for (const t of entries(0).filter((e) => e.id === type && e.dir)) {
    for (const name of entries(t.to).filter((e) => e.dir)) {
      for (const lang of entries(name.to).filter((e) => !e.dir)) {
        const leaf = base + lang.to;
        const at = offsetOf(exe.readUInt32LE(leaf));
        out.push({ id: name.id, lang: lang.id, data: exe.subarray(at, at + exe.readUInt32LE(leaf + 4)) });
      }
    }
  }
  return out;
}

/**
 * The SHA-256 of the Windows manifest in Node.js's node.exe (as .node-version pins it), which the exe keeps as it is:
 * it asks for no admin rights and names the Windows versions Node supports. The build checks the exe it made still has
 * it, so a Node update that changes it is looked at before a release goes out.
 */
export const NODE_MANIFEST_SHA256 = '29fa0e9c7f58da6f0bfb8096deab389c628aa6f7fe79d740b7a4c98e18c3a5bf';

/** The order the build lists files in: by their bytes, the same on every PC (localeCompare depends on the language). */
export const plainOrder = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Minimal zip writer (deflate, no zip64): [[name, contents]] to the zip's bytes. `now` is the time the entries get,
 * written as UTC so the same time makes the same zip on any PC (the build gives the commit's time).
 */
export function zip(entries, now = new Date()) {
  const local = [], central = [];
  let pos = 0;
  const dosTime = (d) => ((d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | (d.getUTCSeconds() >> 1)) & 0xffff;
  const dosDate = (d) => (((d.getUTCFullYear() - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate()) & 0xffff;
  for (const [name, buf] of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const comp = deflateRawSync(buf, { level: 9 });
    const crc = crc32(buf);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0x0800, 6);
    lh.writeUInt16LE(8, 8);
    lh.writeUInt16LE(dosTime(now), 10);
    lh.writeUInt16LE(dosDate(now), 12);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(comp.length, 18);
    lh.writeUInt32LE(buf.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt16LE(0x0800, 8);
    ch.writeUInt16LE(8, 10);
    ch.writeUInt16LE(dosTime(now), 12);
    ch.writeUInt16LE(dosDate(now), 14);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(comp.length, 20);
    ch.writeUInt32LE(buf.length, 24);
    ch.writeUInt16LE(nameBuf.length, 28);
    ch.writeUInt32LE(pos, 42);
    local.push(lh, nameBuf, comp);
    central.push(ch, nameBuf);
    pos += lh.length + nameBuf.length + comp.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(pos, 16);
  return Buffer.concat([...local, cd, end]);
}
