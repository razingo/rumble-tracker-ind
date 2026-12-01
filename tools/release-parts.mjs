// The parts of the release build (tools/build-release.mjs) that have logic or lists of their own, where the tests can
// load them: what goes into the exe and into the zip, the exe's version details, the mark that makes it a program
// without a console window, and the zip writer. Loading this file builds nothing.
import { deflateRawSync, crc32 } from 'node:zlib';
import { EXE_NAME } from '../web/scripts/lib/constants.js';

// The window's WebView2 libraries, which the exe carries (npm run fetch-webview2 puts them in desktop/webview2)
export const WEBVIEW2_LIBS = ['Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.WinForms.dll', 'WebView2Loader.dll'];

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
  ['desktop/uninstall.ps1', []],
  ['desktop/launcher/folder.cjs', []], // the launcher's part that the server uses too (server/storage.mjs)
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
export const ZIP_FILES = [
  [EXE_NAME, { exe: true }],
  ['README.md', { root: ['README.md'] }],
  ['LICENSE.txt', { root: ['LICENSE'] }],
  ['NOTICE.md', { root: ['NOTICE.md'] }],
  ['THIRD-PARTY-NOTICES/Node.js-LICENSE.txt', { root: ['desktop', 'node-LICENSE.txt'] }],
  ['THIRD-PARTY-NOTICES/WebView2-LICENSE.txt', { root: ['desktop', 'webview2', 'LICENSE.txt'] }],
  ['THIRD-PARTY-NOTICES/WebView2-NOTICE.txt', { root: ['desktop', 'webview2', 'NOTICE.txt'] }],
  ['THIRD-PARTY-NOTICES/Font-LilitaOne-OFL.txt', { root: ['web', 'fonts', 'OFL-LilitaOne.txt'] }],
  ['THIRD-PARTY-NOTICES/Font-Nunito-OFL.txt', { root: ['web', 'fonts', 'OFL-Nunito.txt'] }],
  ['THIRD-PARTY-NOTICES/Python-LICENSE.txt', { python: 'LICENSE.txt' }],
  ['THIRD-PARTY-NOTICES/UnityPy-LICENSE.txt', { package: ['unitypy', 'LICENSE'] }],
  ['THIRD-PARTY-NOTICES/Pillow-LICENSE.txt', { package: ['pillow', 'LICENSE'] }],
  ['THIRD-PARTY-NOTICES/lz4-LICENSE.txt', { package: ['lz4', 'LICENSE'] }],
  ['THIRD-PARTY-NOTICES/Brotli-LICENSE.txt', { package: ['brotli', 'LICENSE'] }],
  ['THIRD-PARTY-NOTICES/texture2ddecoder-LICENSE.txt', { package: ['texture2ddecoder', 'LICENSE'] }],
  ['THIRD-PARTY-NOTICES/etcpak-LICENSE.txt', { package: ['etcpak', 'LICENSE'] }],
  ['THIRD-PARTY-NOTICES/astc-encoder-py-LICENSE.txt', { package: ['astc_encoder_py', 'LICENSE'] }],
  ['THIRD-PARTY-NOTICES/archspec-LICENSE-APACHE.txt', { package: ['archspec', 'LICENSE-APACHE'] }],
  ['THIRD-PARTY-NOTICES/archspec-LICENSE-MIT.txt', { package: ['archspec', 'LICENSE-MIT'] }],
  ['THIRD-PARTY-NOTICES/archspec-NOTICE.txt', { package: ['archspec', 'NOTICE'] }],
  ['THIRD-PARTY-NOTICES/fsspec-LICENSE.txt', { package: ['fsspec', 'LICENSE'] }],
  ['THIRD-PARTY-NOTICES/attrs-LICENSE.txt', { package: ['attrs', 'LICENSE'] }],
  ['THIRD-PARTY-NOTICES/tpk_ar-LICENSE.txt', { package: ['tpk_ar', 'LICENSE'] }],
];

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

/** Minimal zip writer (deflate, no zip64): [[name, contents]] to the zip's bytes. `now` is the time the entries get. */
export function zip(entries, now = new Date()) {
  const local = [], central = [];
  let pos = 0;
  const dosTime = (d) => ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xffff;
  const dosDate = (d) => (((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()) & 0xffff;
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
