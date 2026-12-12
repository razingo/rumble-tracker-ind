// Where Warcraft Rumble is installed, for the tracker that reads its game data from the game install. The tools find
// the game through Windows' install entry (tools/gamedata/build.mjs, findGame). Where there is none, or it is wrong
// (a copied folder, a second install), the player gives the folder by hand: on the loading page when the game is not
// found, or in Settings. It is kept in the data folder's config.json as gameFolder.
import path from 'node:path';
import { stat, readFile, mkdir } from 'node:fs/promises';
import { writeJson } from '../store.mjs';
import picker from '../../desktop/picker.cjs';

const configFile = (ctx) => path.join(ctx.paths.DATA, 'config.json');
// (a file that is not there, was cut off or is not what the tracker wrote counts as empty: the game is looked for)
const readConfig = (ctx) => readFile(configFile(ctx), 'utf8').then((t) => JSON.parse(t.replace(/^\uFEFF/, '')))
  .then((c) => (c && typeof c === 'object' && !Array.isArray(c) ? c : {}), () => ({}));

/** What a typed or pasted folder becomes: no quotes around it, no slash at its end. */
const clean = (dir) => String(dir || '').trim().replace(/^"(.*)"$/, '$1').replace(/[\\/]+$/, '');

/** Whether `dir` is the game's folder: it holds WarcraftRumble.exe and the Data folder the game's files are in. */
const isGameFolder = async (dir) => {
  const exe = await stat(path.join(dir, 'WarcraftRumble.exe')).then((s) => s.isFile(), () => false);
  return exe && stat(path.join(dir, 'Data', 'StreamingAssets', 'Bundles')).then((s) => s.isDirectory(), () => false);
};

/** The folder given by hand, or '' when there is none. */
export async function givenGameFolder(ctx) {
  const dir = (await readConfig(ctx)).gameFolder;
  return typeof dir === 'string' ? dir : '';
}

/**
 * A folder given by hand, cleaned: resolves with it ('' for none), or rejects with a message for the player when it
 * is not the game's folder.
 */
export async function checkGameFolder(given) {
  const dir = clean(given);
  const why = dir && picker.wholeProblem(dir);
  if (why) throw new Error(why);
  if (dir && !(await isGameFolder(dir))) {
    throw new Error(`${dir} is not the game's folder: it should be the one that holds WarcraftRumble.exe and the Data folder.`);
  }
  return dir;
}

/** Keeps a folder checkGameFolder passed; '' forgets it, so the game is looked for again. */
export async function keepGameFolder(ctx, dir) {
  const config = await readConfig(ctx);
  if (dir) config.gameFolder = dir;
  else delete config.gameFolder;
  await mkdir(ctx.paths.DATA, { recursive: true });
  await writeJson(configFile(ctx), config); // (whole or not at all)
}

/** Checks and keeps the folder given by hand. Resolves with the folder kept, or rejects as checkGameFolder does. */
export async function setGameFolder(ctx, given) {
  const dir = await checkGameFolder(given);
  try {
    await keepGameFolder(ctx, dir);
  } catch (e) {
    console.log(`The game's folder could not be kept: ${e.message}`);
    throw new Error('The tracker could not keep that folder. Check that the tracker\'s folder can be written to.');
  }
  return dir;
}
