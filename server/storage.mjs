// Where RumbleTracker.exe keeps its files: one folder named RumbleTracker, in the folder the user picked. The launcher
// (desktop/launcher/folder.cjs, locate) asks for it on the first start, notes it, and passes the folder and the note's
// path on. A move asked for in Settings is checked and noted here; the launcher moves the files at the next start,
// before anything uses them, so the tracker restarts for it.
import path from 'node:path';
import { readdir, readFile, stat, statfs, writeFile, rename } from 'node:fs/promises';
// What the launcher knows of the tracker's folder, which it has to know before the server's files are unpacked.
import folder from '../desktop/launcher/folder.cjs';

const { samePath: same, inside, notWhole, holdsNote, cantWrite, notThere, dropEmpty } = folder;

/** The folder the tracker makes for itself in the one picked; a folder already named so is used as it is. */
export const homeIn = folder.homeIn;

/** The bytes of the files under a folder; the unpacked program at its top is left out (it is unpacked anew). */
async function bytesIn(dir, top = true) {
  let sum = 0;
  for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
    if (top && e.name === 'app') continue;
    const p = path.join(dir, e.name);
    sum += e.isDirectory() ? await bytesIn(p, false) : (await stat(p).catch(() => ({ size: 0 }))).size;
  }
  return sum;
}

/**
 * Notes that the tracker's files are to move into the folder picked, and returns the tracker's folder there. Throws
 * with a message for the user when they can't go there. `storage` is { folder, note } from the launcher.
 */
export async function noteMove(storage, picked) {
  const given = String(picked || '').trim();
  if (notWhole(given)) throw new Error(notWhole(given));
  const home = homeIn(given);
  const noteDir = path.dirname(storage.note);
  if (same(home, storage.folder)) throw new Error('The tracker\'s files are already there.');
  if (inside(home, storage.folder) || inside(storage.folder, home)) {
    throw new Error('Pick a folder outside the one the files are in now.');
  }
  if (holdsNote(home, noteDir)) throw new Error(holdsNote(home, noteDir));
  if ((await readdir(home).catch(() => [])).length) {
    throw new Error(`${home} already has files in it. Pick another folder, or empty that one.`);
  }
  // the folders that are made for the try: the tracker's own, and those above it that are not there
  const made = notThere(home);
  try {
    const problem = cantWrite(home);
    if (problem) throw Object.assign(new Error(problem), { forPlayer: true });
    // the files are copied before the old ones go, so they need their room there, on the same disk too
    const gb = (bytes) => (bytes / 2 ** 30).toFixed(1);
    const needed = await bytesIn(storage.folder);
    const free = await statfs(home).then((s) => s.bavail * s.bsize, () => null);
    if (free != null && needed > free) {
      throw Object.assign(new Error(`The files need ${gb(needed)} GB, and only ${gb(free)} GB is free there. Pick a folder `
        + 'on a drive with more room.'), { forPlayer: true });
    }
    // (what an earlier move left to remove stays in the note)
    // (a note that can't be read lists nothing; the launcher looks at what a note lists before it removes anything)
    const clear = await readFile(storage.note, 'utf8').then((text) => JSON.parse(text).clear).catch(() => null);
    // (`made`: the folders made here, which go again if the move can't be done)
    const note = { folder: storage.folder, moveTo: home, ...(made.length && { made }),
      ...(Array.isArray(clear) && clear.length && { clear }) };
    await writeFile(`${storage.note}.tmp`, JSON.stringify(note, null, 2));
    await rename(`${storage.note}.tmp`, storage.note);
  } catch (e) {
    dropEmpty(made); // they do not stay
    // (the reasons above are said as they are; anything else, as a file that couldn't be read, plainly, with why kept)
    if (e.forPlayer) throw e;
    throw Object.assign(new Error('The move couldn\'t be set up. Close other programs and try again, or pick another '
      + 'folder.'), { cause: e });
  }
  return home;
}
