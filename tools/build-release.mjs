// Builds the Windows release: npm run build-release (Windows, Node.js 25.5+ for --build-sea).
//
// It builds in dist/release.work and puts the result in dist/release only at the end, so a build that stops halfway
// never leaves a mix of old and new files. The zip's files get the commit's time, so a commit gives the same zip.
//
// For the manual tests of the app update only:  npm run build-release -- --test-build [--version 9.9.9]
// makes an exe that installs updates as a release would and also reads RUMBLE_TEST_GITHUB and RUMBLE_TEST_KEY (a
// fake GitHub on this PC and its key, server/update/tracker-update.mjs). --version gives it another version number,
// to make a "newer release" for it. In it RUMBLE_TEST_LOCKED=1 makes the launcher take PowerShell for locked down, to
// see that message. Never published: a release build ignores those switches.
//
// Output in dist/release/:
//   RumbleTracker.exe                     Node.js runtime, launcher and app files
//   RumbleTracker-<version>-win-x64.zip   exe, README, LICENSE, NOTICE, and in THIRD-PARTY-NOTICES the licenses of
//                                         everything the exe carries: Node.js, WebView2, the fonts, Python and its
//                                         packages
//   SHA256SUMS.txt                        checksums of the zip and the exe
//
// Only what APP_FILES lists (tools/release-parts.mjs, with the build's other lists and its parts that have logic of
// their own) is bundled. No game data is: the exe reads it from the game install, with the builder in tools/gamedata
// and its own Python (npm run fetch-python).
import { readFile, writeFile, mkdir, rm, readdir, stat, rename } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sha256 } from '../server/update/appupdate.mjs';
import { POWERSHELL } from '../server/platform/windows/system.mjs';
import { APP_NAME, EXE_NAME, REPO } from '../web/scripts/lib/constants.js';
import { megabytes } from '../web/scripts/lib/format.js';
import { joinLauncher } from './join-launcher.mjs';
import { packApp } from './pack-app.mjs';
import { GIT } from './git.mjs';
import { PINS_MARKER, pinsOf } from './pins.mjs';
import { WEBVIEW2_LIBS, APP_FILES, builderFiles, ZIP_FILES, versionInfo, markAsGui, zip, setPeChecksum, peResources,
  NODE_MANIFEST_SHA256, plainOrder, LICENCE_FILES, licencePath } from './release-parts.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DESKTOP = path.join(ROOT, 'desktop');
const OUT = path.resolve(ROOT, process.env.RUMBLE_RELEASE_OUT || path.join('dist', 'release'));
const WORK = `${OUT}.work`; // (built here, and moved to OUT once all of it is there)
const BUILD = path.join(WORK, 'build');

const fail = (msg) => {
  console.error(`build-release: ${msg}`);
  process.exit(1);
};
const args = process.argv.slice(2);
const testBuild = args.includes('--test-build');
const asked = args.includes('--version') ? args[args.indexOf('--version') + 1] : null;
if (asked && !testBuild) fail('--version is for --test-build only: a release has the version of package.json.');
if (asked && !/^\d+\.\d+\.\d+$/.test(asked)) fail(`--version wants a version such as 9.9.9 (not ${asked}).`);
const pkg = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8'));
const version = asked || pkg.version;

// Checks before building
if (process.platform !== 'win32') fail('build on Windows (the exe is made from this Node.js binary).');
const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 25 || (major === 25 && minor < 5)) fail(`needs Node.js 25.5 or newer for --build-sea (this is ${process.versions.node}).`);
// In GitHub Actions, players' issues and updates must point at the repository that builds the release.
if (process.env.GITHUB_REPOSITORY && process.env.GITHUB_REPOSITORY !== REPO) {
  fail(`REPO in web/scripts/lib/constants.js is ${REPO}, but this build runs in ${process.env.GITHUB_REPOSITORY}.`);
}
const nodeLicense = path.join(DESKTOP, 'node-LICENSE.txt');
try {
  await stat(nodeLicense);
} catch {
  fail('desktop/node-LICENSE.txt is missing (Node.js license, must ship with the exe).');
}
// The window's WebView2 libraries, bundled, and their license, which goes into the zip (npm run fetch-webview2)
const WEBVIEW2 = path.join(DESKTOP, 'webview2');
for (const file of [...WEBVIEW2_LIBS, 'LICENSE.txt', 'NOTICE.txt']) {
  try {
    await stat(path.join(WEBVIEW2, file));
  } catch {
    fail(`desktop/webview2/${file} is missing: run  npm run fetch-webview2  first.`);
  }
}
/**
 * Stops the build when a fetch step's marker (tools/pins.mjs) is missing or names other pins than its file holds now:
 * the fetch did not finish, or ran before a pin changed.
 */
async function checkMarker(dir, file, command) {
  const there = await readFile(path.join(dir, PINS_MARKER), 'utf8').then(JSON.parse, () => null);
  if (JSON.stringify(there) !== JSON.stringify(pinsOf(file))) {
    fail(`${path.relative(ROOT, dir)} is not what ${file} pins now (or its fetch did not finish): run  ${command}  again.`);
  }
}
await checkMarker(WEBVIEW2, 'tools/fetch-webview2.ps1', 'npm run fetch-webview2');

// The game-data builder's private Python goes into the exe whole (its working folder, tools/gamedata/work, does not)
try {
  await stat(path.join(ROOT, 'tools', 'gamedata', 'python', 'python.exe'));
} catch {
  fail('tools/gamedata/python is missing: run  npm run fetch-python  first.');
}
await checkMarker(path.join(ROOT, 'tools', 'gamedata', 'python'), 'tools/fetch-python.mjs', 'npm run fetch-python');
// The licenses of the software the exe carries, which go with every copy of it.
const PYTHON = path.join(ROOT, 'tools', 'gamedata', 'python');
const notice = (file) => readFile(file)
  .catch(() => fail(`${path.relative(ROOT, file)} is missing: a license that must ship with the exe.`));
/** A license file of one of Python's packages, from the folder pip keeps about it (<name>-<version>.dist-info). */
/** What a licence file of the zip holds (not the exe): ZIP_FILES says where it comes from. */
const noticeOf = (from) => (from.root ? notice(path.join(ROOT, ...from.root))
  : from.python ? notice(path.join(PYTHON, from.python)) : packageNotice(...from.package));
async function packageNotice(name, file) {
  const packages = path.join(PYTHON, 'Lib', 'site-packages');
  const info = (await readdir(packages)).find((d) => d.startsWith(`${name}-`) && d.endsWith('.dist-info'));
  if (!info) fail(`Python's package ${name} is missing from tools/gamedata/python.`);
  const inLicenses = path.join(packages, info, 'licenses', file);
  return notice(await stat(inLicenses).then(() => inLicenses, () => path.join(packages, info, file)));
}
async function walk(rel, exts) {
  const abs = path.join(ROOT, rel);
  if (!(await stat(abs)).isDirectory()) return [rel];
  const out = [];
  for (const e of await readdir(abs, { withFileTypes: true })) {
    const r = `${rel}/${e.name}`;
    if (e.name === '__pycache__') continue; // Python's own leftovers
    if (e.isDirectory()) out.push(...await walk(r, exts));
    else if (!exts || exts.includes(path.extname(e.name).toLowerCase())) out.push(r);
    else console.log(`  left out: ${r}`);
  }
  return out;
}
const files = [];
const toBundle = [...APP_FILES, ...builderFiles(await readdir(path.join(ROOT, 'tools', 'gamedata')))];
for (const [rel, exts] of toBundle) for (const r of await walk(rel, exts)) files.push([r, await readFile(path.join(ROOT, r))]);
// The licence texts go into the exe as well (Settings shows them; an update writes them next to the exe)
for (const [name, from] of LICENCE_FILES) files.push([licencePath(name), await noticeOf(from)]);
files.sort((a, b) => plainOrder(a[0], b[0]));
// Minimal package.json (version) and the launcher's import helper.
// (official: built by this repository's release workflow. Only such an exe replaces itself with a newer release; one
// built by hand is told about it and left as it is.)
// (a test build installs updates as an official one does, from the fake GitHub its tests start)
const official = testBuild || (process.env.GITHUB_ACTIONS === 'true' && process.env.GITHUB_REPOSITORY === REPO);
files.push(['package.json', Buffer.from(JSON.stringify({ name: pkg.name, version, private: true, type: 'module',
  ...(official ? { official: true } : {}), ...(testBuild ? { testBuild: true } : {}) }, null, 2) + '\n')]);
if (testBuild) console.log(`A TEST BUILD (${version}): for the manual tests of the update only, never to publish.`);
files.push(['import.cjs', Buffer.from("// Loaded by the exe's launcher: a single executable can only import ES "
  + "modules through a file on disk.\nmodule.exports = (url) => import(url);\n")]);

// One blob, which the launcher unpacks at a version's first start
const app = packApp(files, version);

/** Removes the folder `dir`, or stops the build when the exe in it still runs. */
async function clear(dir) {
  try {
    await rm(dir, { recursive: true, force: true });
  } catch (e) {
    fail(e.code === 'EBUSY' || e.code === 'EPERM' ? `${path.relative(ROOT, dir)} is in use: quit RumbleTracker.exe (tray `
      + 'icon → Quit the tracker) and build again.' : e.message);
  }
}
await clear(WORK);
await mkdir(BUILD, { recursive: true });
await writeFile(path.join(BUILD, 'app.bin'), app.blob);
console.log(`App files: ${files.length} (${megabytes(app.bytes)} MB), version ${version}`);

// The exe
/** Writes web/favicon.ico and versionInfo() over Node's icon and version information, with Windows' resource API. */
function setExeResources(exePath, icoPath, versionPath) {
  const script = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.IO; using System.Runtime.InteropServices;
public static class ExeResources {
  [DllImport("kernel32", SetLastError=true, CharSet=CharSet.Unicode)] static extern IntPtr LoadLibraryEx(string f, IntPtr h, uint flags);
  [DllImport("kernel32")] static extern bool FreeLibrary(IntPtr h);
  delegate bool EnumName(IntPtr m, IntPtr type, IntPtr name, IntPtr p);
  delegate bool EnumLang(IntPtr m, IntPtr type, IntPtr name, ushort lang, IntPtr p);
  [DllImport("kernel32")] static extern bool EnumResourceNames(IntPtr m, IntPtr type, EnumName cb, IntPtr p);
  [DllImport("kernel32")] static extern bool EnumResourceLanguages(IntPtr m, IntPtr type, IntPtr name, EnumLang cb, IntPtr p);
  [DllImport("kernel32", SetLastError=true, CharSet=CharSet.Unicode)] static extern IntPtr BeginUpdateResource(string f, bool del);
  [DllImport("kernel32", SetLastError=true)]
  static extern bool UpdateResource(IntPtr h, IntPtr type, IntPtr name, ushort lang, byte[] data, uint size);
  [DllImport("kernel32", SetLastError=true)] static extern bool EndUpdateResource(IntPtr h, bool discard);
  static bool IsId(IntPtr p) { return ((long)p >> 16) == 0; }
  public static void Set(string exe, string ico, string ver) {
    // Enumerate existing icon and version resources for deletion.
    var old = new List<Tuple<int,int,ushort>>();
    IntPtr m = LoadLibraryEx(exe, IntPtr.Zero, 0x2 | 0x20);
    if (m == IntPtr.Zero) throw new Exception("cannot read " + exe);
    foreach (int type in new[] { 14, 3, 16 }) {
      EnumResourceNames(m, (IntPtr)type, (mm, t, n, p) => {
        if (IsId(n)) EnumResourceLanguages(mm, t, n, (m2, t2, n2, lang, p2) => {
          old.Add(Tuple.Create(type, (int)n2, lang)); return true; }, IntPtr.Zero);
        return true; }, IntPtr.Zero);
    }
    FreeLibrary(m);
    byte[] f = File.ReadAllBytes(ico);
    int count = BitConverter.ToUInt16(f, 4);
    IntPtr h = BeginUpdateResource(exe, false);
    if (h == IntPtr.Zero) throw new Exception("BeginUpdateResource failed: " + Marshal.GetLastWin32Error());
    foreach (var o in old) UpdateResource(h, (IntPtr)o.Item1, (IntPtr)o.Item2, o.Item3, null, 0);
    var group = new MemoryStream(); var w = new BinaryWriter(group);
    w.Write((ushort)0); w.Write((ushort)1); w.Write((ushort)count);
    Action<IntPtr, IntPtr, byte[], string> put = (type, name, data, what) => {
      if (!UpdateResource(h, type, name, 1033, data, (uint)data.Length)) throw new Exception(what + ": " + Marshal.GetLastWin32Error());
    };
    for (int i = 0; i < count; i++) {
      int e = 6 + 16 * i; int len = BitConverter.ToInt32(f, e + 8); int off = BitConverter.ToInt32(f, e + 12);
      byte[] img = new byte[len]; Array.Copy(f, off, img, 0, len);
      put((IntPtr)3, (IntPtr)(i + 1), img, "icon " + i);
      w.Write(f, e, 12); w.Write((ushort)(i + 1)); // GRPICONDIRENTRY: first 12 bytes of ICONDIRENTRY + resource id
    }
    byte[] g = group.ToArray();
    put((IntPtr)14, (IntPtr)1, g, "icon group");
    byte[] v = File.ReadAllBytes(ver);
    put((IntPtr)16, (IntPtr)1, v, "version info");
    if (!EndUpdateResource(h, false)) throw new Exception("EndUpdateResource failed: " + Marshal.GetLastWin32Error());
  }
}
'@
[ExeResources]::Set($env:RT_EXE, $env:RT_ICO, $env:RT_VER)
`;
  execFileSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand',
    Buffer.from(script, 'utf16le').toString('base64')],
    // stdin isn't inherited, as a nested PowerShell can block on it.
    { env: { ...process.env, RT_EXE: exePath, RT_ICO: icoPath, RT_VER: versionPath }, stdio: ['ignore', 'pipe', 'pipe'] });
}

// (the launcher and its parts in desktop/launcher, as the one file an exe starts from)
await writeFile(path.join(BUILD, 'launcher.cjs'), joinLauncher(path.join(DESKTOP, 'launcher.cjs')));
await writeFile(path.join(BUILD, 'sea-config.json'), JSON.stringify({
  main: 'launcher.cjs',
  output: path.join(WORK, EXE_NAME),
  disableExperimentalSEAWarning: true,
  useCodeCache: false,
  useSnapshot: false,
  // (the launcher's pop-ups are shown before the app's files are unpacked, so they are in the exe on their own)
  assets: { 'app.bin': 'app.bin', 'popup.ps1': path.join(DESKTOP, 'popup.ps1'),
    'LilitaOne-Regular.ttf': path.join(DESKTOP, 'LilitaOne-Regular.ttf'),
    'Nunito-SemiBold.ttf': path.join(DESKTOP, 'Nunito-SemiBold.ttf'),
    // (how the launcher knows a test build before it has unpacked anything: the asset's contents don't matter)
    ...(testBuild ? { 'test-build': path.join(DESKTOP, 'launcher.cjs') } : {}) },
}, null, 2));
execFileSync(process.execPath, ['--build-sea', 'sea-config.json'], { cwd: BUILD, stdio: 'inherit' });
// The file details Windows shows, which code signing needs too, name the product and its version instead of Node's.
await writeFile(path.join(BUILD, 'version.bin'), versionInfo(version, {
  CompanyName: 'razingo',
  FileDescription: APP_NAME,
  FileVersion: version,
  InternalName: 'RumbleTracker',
  LegalCopyright: '© razingo. MIT License. Not affiliated with Blizzard Entertainment.',
  OriginalFilename: EXE_NAME,
  ProductName: APP_NAME,
  ProductVersion: version,
}));
setExeResources(path.join(WORK, EXE_NAME), path.join(ROOT, 'web', 'favicon.ico'), path.join(BUILD, 'version.bin'));
const exe = await readFile(path.join(WORK, EXE_NAME));
// Mark the exe as a GUI program (no console window), and set the checksum in its header last, over all of it.
try {
  markAsGui(exe);
  setPeChecksum(exe);
} catch (e) {
  fail(e.message);
}
// The manifest stays Node's own (no admin rights asked for): a Node.js update that changes it is looked at first.
const manifests = peResources(exe, 24);
if (manifests.length !== 1 || createHash('sha256').update(manifests[0].data).digest('hex') !== NODE_MANIFEST_SHA256) {
  fail('the exe\'s Windows manifest is not the one NODE_MANIFEST_SHA256 pins (tools/release-parts.mjs). Node.js may '
    + 'have changed it: read it, and update the pin when it is fine.');
}
await writeFile(path.join(WORK, EXE_NAME), exe);
console.log(`Built ${EXE_NAME} (${megabytes(exe.length)} MB, Node.js ${process.versions.node})`);

// The zip players download
const folder = `RumbleTracker-${version}-win-x64`;
const zipName = `${folder}.zip`;
/** What a file of the zip holds (ZIP_FILES says where each comes from). */
const contents = (from) => (from.exe ? exe : noticeOf(from));
const entries = [];
for (const [name, from] of ZIP_FILES) entries.push([`${folder}/${name}`, await contents(from)]);
const zipBuf = zip(entries, commitTime());
await writeFile(path.join(WORK, zipName), zipBuf);
await writeFile(path.join(WORK, 'SHA256SUMS.txt'), `${sha256(zipBuf)}  ${zipName}\n${sha256(exe)}  ${EXE_NAME}\n`);
console.log(`Built ${zipName} (${megabytes(zipBuf.length)} MB)`);

// All of it is there: it takes the place of the last build
await rm(BUILD, { recursive: true, force: true });
await clear(OUT);
await rename(WORK, OUT);
console.log(`\nDone: ${path.relative(ROOT, OUT)}\\`);

/** The time of the commit built (SOURCE_DATE_EPOCH when set), so the same commit makes the same zip. */
function commitTime() {
  if (process.env.SOURCE_DATE_EPOCH) return new Date(Number(process.env.SOURCE_DATE_EPOCH) * 1000);
  try {
    return new Date(execFileSync(GIT, ['log', '-1', '--format=%cI'], { cwd: ROOT, encoding: 'utf8' }).trim());
  } catch {
    fail('git could not tell the commit\'s time; set SOURCE_DATE_EPOCH to build without git.');
  }
}
