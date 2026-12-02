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

// The bundled Python is the one part that is only checked by its size: it is most of the app's bytes, and it is not
// code of the tracker's (its files are checked once, when the build packs them).
const PYTHON = 'tools/gamedata/python/';
// What a run of the window and of the integration compiles once and keeps in the app's folder (desktop/*.ps1).
const HELPER_CACHES = ['desktop/window-helpers.dll', 'desktop/integration-helpers.dll'];

/**
 * Whether every file of the app is in its folder as it was packed: the same size, and for the program's own files
 * (not the Python) the same checksum, so a script that was changed on the disk since is found at the next start and
 * the folder is unpacked again. Reading a few MB takes a moment, and runs once at each start. A file that was deleted
 * or cut short (a scanner's quarantine, a full disk) is found the same way.
 */
function isWhole(dir, index) {
  try {
    return index.files.every(([rel, , size, sha]) => {
      const file = path.join(dir, ...rel.split('/'));
      if (fs.statSync(file).size !== size) return false;
      return rel.startsWith(PYTHON) || crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') === sha;
    });
  } catch {
    return false;
  }
}

/** Removes the helpers the app compiled and kept (they are compiled again when a window or the integration runs). */
function dropHelperCaches(dir) {
  for (const rel of HELPER_CACHES) {
    try {
      fs.rmSync(path.join(dir, ...rel.split('/')), { force: true });
    } catch {
      // loaded by a window of another start that is still running: it is left as it is
    }
  }
}

/**
 * Unpacks the app (`blob`, as tools/pack-app.mjs packs it) into a folder of its version in `base`, once per version,
 * and returns { dir, index }. Every file is checked against its checksum; the folder appears only when all of them
 * are written, and the folders of other versions are removed then. A folder from an earlier start is checked again,
 * and what was compiled in it is not trusted: the folder is where another program of the user's could put a file.
 */
function unpack(blob, base) {
  const indexLen = blob.readUInt32LE(0);
  const index = JSON.parse(blob.subarray(4, 4 + indexLen).toString('utf8'));
  const dir = path.join(base, `${index.version}-${index.hash.slice(0, 12)}`);
  if (fs.existsSync(path.join(dir, '.complete')) && isWhole(dir, index)) {
    dropHelperCaches(dir);
    return { dir, index };
  }
  // (the files are stored deflated together)
  const data = index.deflated ? zlib.inflateSync(blob.subarray(4 + indexLen)) : blob.subarray(4 + indexLen);

  // What an earlier try that stopped half way left goes first (each try has a name of its own, by its process).
  fs.mkdirSync(base, { recursive: true });
  for (const name of fs.readdirSync(base)) {
    if (/\.tmp-\d+$/.test(name)) fs.rmSync(path.join(base, name), { recursive: true, force: true });
  }
  const tmp = `${dir}.tmp-${process.pid}`;
  try {
    for (const [rel, offset, size, sha] of index.files) {
      const buf = data.subarray(offset, offset + size);
      if (crypto.createHash('sha256').update(buf).digest('hex') !== sha) {
        throw new Error(`The program file is damaged (${rel}). Please download it again.`);
      }
      const target = path.join(tmp, ...rel.split('/'));
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, buf);
    }
    fs.writeFileSync(path.join(tmp, '.complete'), `${index.version} ${index.hash}\n`);
  } catch (e) {
    fs.rmSync(tmp, { recursive: true, force: true }); // (a full disk is not made worse by what was written so far)
    throw e;
  }
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  renameWhenFree(tmp, dir);
  // Remove older versions. One may still be running, so this is best effort.
  for (const name of fs.readdirSync(base)) {
    if (name !== path.basename(dir)) {
      try {
        fs.rmSync(path.join(base, name), { recursive: true, force: true });
      } catch {
        // in use
      }
    }
  }
  return { dir, index };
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
function updateTo({ target, exe, version, sha256, args, start, runs = null, say = console.log }) {
  try {
    // (the bytes that are checked are the bytes that are written: the file is read once)
    const bytes = fs.readFileSync(exe);
    if (crypto.createHash('sha256').update(bytes).digest('hex') !== sha256) {
      say(`App update: ${exe} is not the file that was checked`);
      return Promise.reject(new Error(`The downloaded update changed before it was installed, so it was not installed. `
        + `Download version ${version} from GitHub Releases instead.`));
    }
    // The new exe is written whole beside the old one first (a full disk or a power cut then leaves the old one where
    // it is), and only then are the names swapped: two renames.
    const beside = newExe(target);
    try {
      const file = fs.openSync(beside, 'w');
      try {
        fs.writeFileSync(file, bytes);
        fs.fsyncSync(file);
      } finally {
        fs.closeSync(file);
      }
    } catch (e) {
      fs.rmSync(beside, { force: true });
      throw e;
    }
    fs.rmSync(oldExe(target), { force: true });
    fs.renameSync(target, oldExe(target));
    try {
      fs.renameSync(beside, target);
    } catch (e) {
      fs.renameSync(oldExe(target), target);
      fs.rmSync(beside, { force: true });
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
 * the old one's process id. waitForRun resolves to whether it came within `ms`.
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
async function waitForRun(dir, oldPid, { ms = 60_000, every = 250 } = {}) {
  const note = runNote(dir, oldPid);
  for (let waited = 0; waited <= ms; waited += every) {
    if (fs.existsSync(note)) {
      fs.rmSync(note, { force: true });
      return true;
    }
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

module.exports = { renameWhenFree, unpack, hasPrevious, updateTo, restorePrevious, removeLeftovers, sayItRuns, waitForRun };
