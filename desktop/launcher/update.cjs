// The program's own files: unpacking the app an exe carries, at a version's first start, and replacing the exe with a
// newer one, with the way back when that one can't start. A part of the launcher (desktop/launcher.cjs) that the tests
// load by itself: the app's bytes, the exe's path and what starts a program are handed to it.
//
// A running exe can be renamed but not overwritten. So an update renames it to <exe>.old, copies the new one to its
// place and starts it; the new one removes <exe>.old once it runs. A new one that can't start puts <exe>.old back,
// leaves itself as <exe>.failed and starts the previous version again, which removes that.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');

/**
 * Renames a folder that was just written. A virus scanner looks at new program files for a moment and Windows refuses
 * the rename meanwhile, so one that is refused for that is tried again for up to 15 seconds. `wait(ms)` pauses
 * between tries (the tests give one that doesn't).
 */
const pause = new Int32Array(new SharedArrayBuffer(4));
const waitHere = (ms) => Atomics.wait(pause, 0, 0, ms);
function renameWhenFree(from, to, wait = waitHere) {
  for (let tries = 0; ; tries++) {
    try {
      return fs.renameSync(from, to);
    } catch (e) {
      if (tries >= 60 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
      wait(250);
    }
  }
}

// The bundled Python (about 650 files) is unpacked into a folder of its own beside the versions' folders, named by its
// files' checksums, so versions with the same Python share it and an update unpacks it only when it changed.
const PYTHON = 'tools/gamedata/python/';
const isPython = ([rel]) => rel.startsWith(PYTHON);
/** The name of the Python's folder for an app `index`: python-<its files' checksums, hashed>, or null without one. */
function pythonFolder(index) {
  const files = index.files.filter(isPython);
  if (!files.length) return null;
  const key = crypto.createHash('sha256').update(files.map(([rel, , , sha]) => `${rel} ${sha}`).join('\n')).digest('hex');
  return `python-${key.slice(0, 12)}`;
}

/** Every file below `dir`, as paths from it with / between folders. */
function filesIn(dir, from = '') {
  const out = [];
  for (const e of fs.readdirSync(path.join(dir, from), { withFileTypes: true })) {
    const rel = from ? `${from}/${e.name}` : e.name;
    if (e.isDirectory() && !e.isSymbolicLink()) out.push(...filesIn(dir, rel));
    else out.push(rel);
  }
  return out;
}

/**
 * Whether `dir` holds `files` ([rel, offset, size, sha] with `strip` taken off rel) as they were packed, each by its
 * checksum, and nothing else but the .complete mark: a file that was changed, cut short or removed (a scanner's
 * quarantine, a full disk), or one put there since (the folder is where another program could write), has it
 * unpacked again. Reading it all takes a moment (about 0.2 s, most of it the Python), once at each start.
 */
function isWhole(dir, files, strip = '') {
  try {
    if (!fs.existsSync(path.join(dir, '.complete'))) return false;
    const wanted = new Set(files.map(([rel]) => rel.slice(strip.length)));
    if (filesIn(dir).some((rel) => rel !== '.complete' && !wanted.has(rel))) return false;
    return files.every(([rel, , size, sha]) => {
      const file = path.join(dir, ...rel.slice(strip.length).split('/'));
      if (fs.statSync(file).size !== size) return false;
      return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') === sha;
    });
  } catch {
    return false;
  }
}

/** The packed files' bytes (they are stored deflated together). */
function dataOf(blob, index) {
  const indexLen = blob.readUInt32LE(0);
  return index.deflated ? zlib.inflateSync(blob.subarray(4 + indexLen)) : blob.subarray(4 + indexLen);
}

/**
 * The path of one of the app's files (`rel`, as the index names it) in its unpacked folder `dir`, checked against its
 * checksum right before it is run: one that was changed or removed since the start is written again from the exe's
 * `blob` (as unpack has it), and `say` tells the log. For the scripts the launcher runs, which are read at each run.
 */
function freshFile(dir, index, blob, rel, say = console.log) {
  const entry = index.files.find(([r]) => r === rel);
  if (!entry || isPython(entry)) throw new Error(`${rel} is not one of the program's own files`);
  const [, offset, size, sha] = entry;
  const file = path.join(dir, ...rel.split('/'));
  try {
    if (crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') === sha) return file;
  } catch {
    // gone: written again below
  }
  const buf = dataOf(blob, index).subarray(offset, offset + size);
  if (crypto.createHash('sha256').update(buf).digest('hex') !== sha) throw new Error(`The program file is damaged (${rel}).`);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, buf);
  fs.renameSync(tmp, file);
  say(`${rel} had changed since the start, so it was written again from the exe`);
  return file;
}

/**
 * Writes `files` of the packed `data` into `dir` (rel with `strip` taken off), through a folder of this process's own
 * that becomes `dir` only once all of it is written and checked.
 */
function writeFolder(dir, files, data, strip, mark) {
  const tmp = `${dir}.tmp-${process.pid}`;
  try {
    for (const [rel, offset, size, sha] of files) {
      const buf = data.subarray(offset, offset + size);
      if (crypto.createHash('sha256').update(buf).digest('hex') !== sha) {
        throw new Error(`The program file is damaged (${rel}). Please download it again.`);
      }
      const target = path.join(tmp, ...rel.slice(strip.length).split('/'));
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, buf);
    }
    fs.writeFileSync(path.join(tmp, '.complete'), mark);
  } catch (e) {
    fs.rmSync(tmp, { recursive: true, force: true }); // (a full disk is not made worse by what was written so far)
    throw e;
  }
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  renameWhenFree(tmp, dir);
}

/**
 * Unpacks the app (`blob`, as tools/pack-app.mjs packs it) into a folder of its version in `base`, once per version,
 * and its Python into a folder that versions with the same Python share. Returns { dir, python, index }: `python` is
 * the Python's folder (null in an app without one). Every file is checked against its checksum, and a folder appears
 * only when all of it is written. A folder from an earlier start is checked again, file by file, and unpacked anew when
 * anything in it differs. `slow()` is called first when the Python has to be unpacked, which takes a while. Once
 * anything was unpacked, the folders of other versions, and Pythons no version here uses, are removed.
 */
/** What the app blob holds, from its head: { version, hash, files }. */
const indexOf = (blob) => JSON.parse(blob.subarray(4, 4 + blob.readUInt32LE(0)).toString('utf8'));

function unpack(blob, base, { slow = () => {} } = {}) {
  const index = indexOf(blob);
  const dir = path.join(base, `${index.version}-${index.hash.slice(0, 12)}`);
  const pyName = pythonFolder(index);
  const python = pyName && path.join(base, pyName);
  const own = index.files.filter((f) => !isPython(f));
  const py = index.files.filter(isPython);
  const ownWhole = isWhole(dir, own);
  const pyWhole = !python || isWhole(python, py, PYTHON);
  if (ownWhole && pyWhole) return { dir, python, index };
  if (!pyWhole) slow();
  const data = dataOf(blob, index);

  // What an earlier try that stopped half way left goes first (each try has a name of its own, by its process).
  fs.mkdirSync(base, { recursive: true });
  for (const name of fs.readdirSync(base)) {
    if (/\.tmp-\d+$/.test(name)) fs.rmSync(path.join(base, name), { recursive: true, force: true });
  }
  if (!ownWhole) writeFolder(dir, own, data, '', `${index.version} ${index.hash}\n`);
  if (!pyWhole) writeFolder(python, py, data, PYTHON, `${pyName}\n`);
  // Remove older versions and their Python. One may still be running, so this is best effort.
  for (const name of fs.readdirSync(base)) {
    if (name !== path.basename(dir) && name !== pyName) {
      try {
        fs.rmSync(path.join(base, name), { recursive: true, force: true });
      } catch {
        // in use
      }
    }
  }
  return { dir, python, index };
}

const oldExe = (exe) => `${exe}.old`; // the previous version, kept since an update until the new one runs
const newExe = (exe) => `${exe}.new`; // a new version being written, before it takes the place of the old one
const failedExe = (exe) => `${exe}.failed`; // a new version that could not start, set aside

/** Whether the exe at `target` has its previous version beside it (it is the new one of an update). */
const hasPrevious = (target) => fs.existsSync(oldExe(target));

/**
 * Replaces the running exe (`target`) with a newer one (`exe`, of `version`) and starts that with `args`. `start` is
 * (file, args) => the started program, as child_process.spawn gives it. Resolves once the new one has started, and
 * with `runs(child)` (resolving to true or false) once the new one says it runs.
 * `sha256` is the checksum the download was checked against: the file is checked against it again here, as it has
 * been on the disk since, and one that changed is not installed. Rejects with a sentence for the user when the file
 * can't be replaced or the new one can't be started; the exe that was there is back in its place then. `say` gets
 * the lines for the log.
 */
function updateTo({ target, exe, version, sha256, args, start, runs = null, say = console.log, files = fs }) {
  try {
    // (the bytes that are checked are the bytes that are written: the file is read once)
    const bytes = fs.readFileSync(exe);
    if (crypto.createHash('sha256').update(bytes).digest('hex') !== sha256) {
      say(`App update: ${exe} is not the file that was checked`);
      return Promise.reject(new Error(`The downloaded update changed before it was installed, so it was not installed. `
        + `Download version ${version} from GitHub Releases instead.`));
    }
    // The new exe is written whole beside the old one first (a full disk or a power cut then leaves the old one where
    // it is), and only then are the names swapped: two renames. A copy an earlier update left, cut off, goes first, and
    // one that this update wrote does not stay when the swap is refused (it is as big as the exe).
    const beside = newExe(target);
    files.rmSync(beside, { force: true });
    try {
      const file = files.openSync(beside, 'w');
      try {
        files.writeFileSync(file, bytes);
        files.fsyncSync(file);
      } finally {
        files.closeSync(file);
      }
      files.rmSync(oldExe(target), { force: true });
      files.renameSync(target, oldExe(target));
    } catch (e) {
      files.rmSync(beside, { force: true });
      throw e;
    }
    try {
      files.renameSync(beside, target);
      // (a scanner may have quarantined or cut the new file the moment it took its name: it is not started then)
      if (files.statSync(target).size !== bytes.length) throw new Error('the new exe is not whole in its place');
    } catch (e) {
      files.renameSync(oldExe(target), target);
      files.rmSync(beside, { force: true });
      throw e;
    }
  } catch (e) {
    say(`App update: could not replace ${target}: ${e.message}`);
    // (why is in the log, above)
    return Promise.reject(new Error(`The program file could not be replaced. Download version ${version} from GitHub `
      + 'Releases instead.'));
  }
  /** Puts the exe that was there back in its place. */
  const putBack = () => {
    try {
      fs.rmSync(target, { force: true });
      fs.renameSync(oldExe(target), target);
    } catch {
      // keep what is there
    }
  };
  return new Promise((resolve, reject) => {
    const child = start(target, args);
    child.once('spawn', async () => {
      child.unref();
      // Started is not yet running: a blocked file or a missing part can end it before its own code runs. It says
      // it runs as its first step (`runs` waits for that), and one that doesn't is ended and the old exe put back.
      if (runs && !(await runs(child))) {
        say(`App update: ${version} was started but did not say it runs`);
        try {
          child.kill();
        } catch {
          // it ended by itself
        }
        putBack();
        reject(new Error('The new version did not start, so this version keeps running. Try again, or download it from '
          + 'GitHub Releases.'));
        return;
      }
      say(`App update: started ${version}`);
      resolve();
    });
    child.once('error', (e) => {
      say(`App update: could not start the new version: ${e.message}`);
      putBack();
      reject(new Error('The new version could not be started. Download it from GitHub Releases instead.'));
    });
  });
}

/**
 * What an exe started by an update does first, and what the exe that started it waits for: a note in `dir` named by
 * the old one's process id. waitForRun resolves to whether it came within `ms`; with `child` (the new exe, as
 * child_process.spawn gives it), to false as soon as that ends without having left it, so one that can't run is
 * not waited for.
 */
const runNote = (dir, oldPid) => path.join(dir, `update-runs-${oldPid}`);
function sayItRuns(dir, oldPid) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(runNote(dir, oldPid), String(process.pid));
  } catch {
    // the old one then puts itself back after its wait
  }
}
async function waitForRun(dir, oldPid, { ms = 60_000, every = 250, child = null } = {}) {
  const note = runNote(dir, oldPid);
  let ended = child ? child.exitCode !== null || child.signalCode !== null : false;
  child?.once('exit', () => { ended = true; });
  for (let waited = 0; waited <= ms; waited += every) {
    // (the note is looked for once more after the end: it may have been left just before)
    const over = ended;
    if (fs.existsSync(note)) {
      fs.rmSync(note, { force: true });
      return true;
    }
    if (over) return false;
    await new Promise((r) => setTimeout(r, every));
  }
  return false;
}

/**
 * In a new version that can't start: puts the previous exe back in its place, sets this one aside, and starts the
 * previous one with `args`. Returns the started program. Throws when the files can't be moved.
 */
function restorePrevious({ target, args, start }) {
  fs.rmSync(failedExe(target), { force: true });
  fs.renameSync(target, failedExe(target)); // a running exe can be renamed
  fs.renameSync(oldExe(target), target);
  return start(target, args);
}

/** Once a version runs: removes the previous exe (kept since an update) and a rolled-back one. */
function removeLeftovers(target) {
  for (const f of [oldExe(target), failedExe(target), newExe(target)]) {
    try {
      fs.rmSync(f, { force: true });
    } catch {
      // still in use, so it is removed next time
    }
  }
}

module.exports = { renameWhenFree, indexOf, unpack, freshFile, hasPrevious, updateTo, restorePrevious, removeLeftovers, sayItRuns,
  waitForRun };
