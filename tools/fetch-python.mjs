// Prepares the private Python the exe carries (tools/gamedata/python/), so the PC that runs the exe needs
// neither Python nor an internet connection:   npm run fetch-python
//
// 1. Python's "embeddable package" from python.org (version and SHA-256 pinned).
// 2. The packages the image steps use, in pinned versions, from PyPI into its Lib\site-packages. They are fetched with
//    a Python on this PC (any 3.x; only its pip is used), as ready-made builds for the pinned Python. Each file pip
//    takes must have the SHA-256 listed in tools/python-wheels.txt (--require-hashes). The one package published as
//    source is plain Python: it is downloaded from PyPI, checked against python-source.txt and copied, never built.
// 3. An empty stand-in for fmod_toolkit: UnityPy imports it for audio, which the tracker never reads, and the real
//    package carries FMOD's own libraries, which are not ours to pass on.
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { TAR, pythonPrograms } from '../server/platform/windows/system.mjs';
import { PINS_MARKER, pinsOf } from './pins.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'tools', 'gamedata', 'python');
const VERSION = '3.14.10';
const SHA256 = '90905e64a840557d8c1bc4f5b74db3d7ee85e3ffb217611cac1c7813acea4159';
const URL_ZIP = `https://www.python.org/ftp/python/${VERSION}/python-${VERSION}-embed-amd64.zip`;
const TAG = `cp${VERSION.split('.').slice(0, 2).join('')}`; // cp314
// ready-made builds exist for all of these
const PACKAGES = ['UnityPy==1.25.4', 'pillow==13.0.0', 'lz4==4.4.5', 'brotli==1.2.1', 'texture2ddecoder==1.0.6', 'etcpak==0.9.15',
  'astc-encoder-py==0.1.12', 'archspec==0.2.8', 'fsspec==2026.9.0', 'attrs==26.1.0'];
// published as source only (plain Python, so any Python can build it)
const FROM_SOURCE = ['tpk_ar==0.2.4'];

const fail = (msg) => { console.error(`fetch-python: ${msg}`); process.exit(1); };
const TIMEOUT = () => ({ signal: AbortSignal.timeout(5 * 60 * 1000) }); // (a stalled download stops the build)
const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

// 1. the embeddable package
const zip = path.join(os.tmpdir(), `python-${VERSION}-embed-amd64.zip`);
if (!existsSync(zip) || sha256(zip) !== SHA256) {
  console.log(`Downloading Python ${VERSION} (embeddable package)`);
  const r = await fetch(URL_ZIP, TIMEOUT());
  if (!r.ok) fail(`python.org answered ${r.status} for ${URL_ZIP}`);
  writeFileSync(zip, Buffer.from(await r.arrayBuffer()));
}
if (sha256(zip) !== SHA256) {
  rmSync(zip);
  fail('the downloaded package does not have the pinned SHA-256.');
}
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
if (spawnSync(TAR, ['-xf', zip, '-C', OUT], { stdio: 'inherit' }).status !== 0) fail('could not unpack the package.');
// the embeddable Python only looks where its ._pth file says
const site = path.join(OUT, 'Lib', 'site-packages');
mkdirSync(site, { recursive: true });
const pth = readdirSync(OUT).find((f) => f.endsWith('._pth'));
writeFileSync(path.join(OUT, pth), `${readFileSync(path.join(OUT, pth), 'utf8').trim()}\nLib\\site-packages\n`);

// 2. the packages
// (each by its full path: a python.exe in the current folder is never run)
const { py: launcher, python: onPath } = pythonPrograms();
const pip = [...(launcher ? [[launcher, ['-3']]] : []), ...(onPath ? [[onPath, []]] : [])]
  .find(([cmd, a]) => spawnSync(cmd, [...a, '-m', 'pip', '--version']).status === 0);
if (!pip) fail('needs a Python 3 with pip on this PC to fetch the packages (the exe built afterwards needs none).');
const install = (...a) => {
  const r = spawnSync(pip[0], [...pip[1], '-m', 'pip', 'install', '--disable-pip-version-check', '--no-deps', '--target', site, ...a],
    { stdio: 'inherit' });
  if (r.status !== 0) fail('pip could not fetch the packages (see above).');
};
const listed = (name) => path.join(ROOT, 'tools', name);
/** Puts the pure Python package `spec` ("name==version") in site-packages from its source file, checked by SHA-256. */
async function fromSource(spec) {
  const [name, version] = spec.split('==');
  const block = readFileSync(listed('python-source.txt'), 'utf8').split(/\n(?=\S)/).find((b) => b.startsWith(`${spec} `));
  const wanted = [...(block || '').matchAll(/--hash=sha256:([0-9a-f]{64})/g)].map((m) => m[1]);
  if (!wanted.length) fail(`python-source.txt has no hash for ${spec}.`);
  const listing = await (await fetch(`https://pypi.org/pypi/${name}/${version}/json`, TIMEOUT())).json();
  const file = listing.urls.find((u) => u.filename.endsWith('.tar.gz') && wanted.includes(u.digests.sha256));
  if (!file) fail(`PyPI lists no source file of ${spec} with a hash in python-source.txt.`);
  const bytes = Buffer.from(await (await fetch(file.url, TIMEOUT())).arrayBuffer());
  if (createHash('sha256').update(bytes).digest('hex') !== file.digests.sha256) {
    fail(`the download of ${spec} does not have its listed SHA-256.`);
  }
  const work = mkdtempSync(path.join(os.tmpdir(), 'rt-source-'));
  try {
    writeFileSync(path.join(work, 'source.tar.gz'), bytes);
    if (spawnSync(TAR, ['-xzf', 'source.tar.gz'], { cwd: work }).status !== 0) fail(`could not unpack ${spec}.`);
    const root = path.join(work, `${name}-${version}`);
    cpSync(path.join(root, name), path.join(site, name), { recursive: true });
    const info = path.join(site, `${name}-${version}.dist-info`);
    mkdirSync(path.join(info, 'licenses'), { recursive: true });
    cpSync(path.join(root, 'LICENSE'), path.join(info, 'licenses', 'LICENSE'));
    writeFileSync(path.join(info, 'METADATA'), `Metadata-Version: 2.4\nName: ${name}\nVersion: ${version}\n`);
    writeFileSync(path.join(info, 'top_level.txt'), `${name}\n`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
install('--only-binary=:all:', '--python-version', VERSION.split('.').slice(0, 2).join('.'), '--platform', 'win_amd64',
  '--implementation', 'cp', '--abi', TAG, '--abi', 'abi3', '--abi', 'none', '--require-hashes', '-r', listed('python-wheels.txt'));
// The package published as source is plain Python, so it is not built: its file from PyPI is checked against the hash
// listed, and the package folder is copied out of it. No pip and no build tool runs for it.
for (const spec of FROM_SOURCE) await fromSource(spec);

// 3. the stand-in
mkdirSync(path.join(site, 'fmod_toolkit'));
writeFileSync(path.join(site, 'fmod_toolkit', '__init__.py'),
  '"""Stand-in for fmod_toolkit: UnityPy imports it for audio, which the tracker never reads."""\n');

// What is not needed to read images goes, to keep the exe small: caches and pip's launchers, the compiler's
// leftovers in astc_encoder, Pillow's AVIF codec, and Python's own network and database libraries.
const UNUSED = /^(_avif\..*|.*\.iobj|.*\.ipdb|_ssl\.pyd|libssl-.*\.dll|libcrypto-.*\.dll|_sqlite3\.pyd|sqlite3\.dll|pythonw\.exe)$/;
const prune = (d) => {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { if (e.name === '__pycache__' || e.name === 'bin') rmSync(p, { recursive: true }); else prune(p); }
    else if (UNUSED.test(e.name)) rmSync(p);
  }
};
prune(OUT);

// What was installed, for the versions of the steps that use it (tools/gamedata/build.mjs, pythonVersions)
writeFileSync(path.join(OUT, 'versions.json'), JSON.stringify({ python: VERSION,
  packages: Object.fromEntries([...PACKAGES, ...FROM_SOURCE].map((p) => p.split('=='))) }, null, 1) + '\n');

// it must be able to do its job
const exe = path.join(OUT, 'python.exe');
const check = spawnSync(exe, ['-I', '-B', '-c',
  'import UnityPy, PIL; from UnityPy.export import Texture2DConverter; print(UnityPy.__version__)'], { encoding: 'utf8' });
if (check.status !== 0) fail(`the prepared Python cannot load its packages:\n${check.stderr}`);
let size = 0, count = 0;
const walk = (d) => {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else { size += statSync(p).size; count++; }
  }
};
walk(OUT);
console.log(`\nPython ${VERSION} with UnityPy ${check.stdout.trim()} in tools/gamedata/python`
  + ` (${count} files, ${(size / 1048576).toFixed(0)} MB).`);
// last, so a fetch that stopped halfway leaves no marker and the build refuses it
writeFileSync(path.join(OUT, PINS_MARKER), JSON.stringify(pinsOf('tools/fetch-python.mjs')) + '\n');
