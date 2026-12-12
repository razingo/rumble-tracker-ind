// The game tables: rules, minis, events, shop and PvP data, read from the game install (gamedata.mjs) into
// <data>/gamedata, or by npm run build-gamedata into gamedata/. The tables come from one of the two, so that they are
// all of one game build: the read data when there is any, else the shipped data. A file the read data lacks comes from
// the shipped data only when both name the same game build in gamedata.json. (Pictures, served as /static/ too, keep a
// fallback per file: server/http/server.mjs.)
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { readJson } from './store.mjs';
import { usableEvents } from '../web/scripts/lib/schedule.js';

// The files that are tables (the rest under /static/ are pictures)
export const TABLE_FILES = new Set(['rules.json', 'minis.json', 'events.json', 'store.json', 'pvp.json', 'unit_ids.json',
  'gamedata.json']);

const exists = (p) => stat(p).then(() => true, () => false);
const buildIn = (dir) => readJson(path.join(dir, 'gamedata.json'), null).then((d) => d?.gameBuild || null, () => null);
let loads = 0; // (with the time, a load's ID: one the page has not seen)

export function createTables({ GAMEDATA, STATIC }) {
  const t = {
    rules: null, minis: [], slugs: new Set(), builtinUnits: {}, gameData: null, events: null, store: null, pvp: null,
    tablesId: null, // a new one at each load: the page loads its tables again when it changes
    skipped: [], // what the events table has that this version can't run, left out: [{ name, problem }]

    /** The file to use for a table (TABLE_FILES): from one folder, as said at the top. */
    async tablePath(rel) {
      const read = path.join(GAMEDATA, rel);
      if (!(await exists(path.join(GAMEDATA, 'rules.json')))) return path.join(STATIC, rel);
      if (await exists(read)) return read;
      const [a, b] = await Promise.all([buildIn(GAMEDATA), buildIn(STATIC)]);
      return a && a === b ? path.join(STATIC, rel) : read; // (else missing: its fallback, or the load fails)
    },

    /** Whether there is any game data. */
    async hasGameData() {
      for (const dir of [GAMEDATA, STATIC]) {
        try {
          await stat(path.join(dir, 'rules.json'));
          return true;
        } catch {
          // next
        }
      }
      return false;
    },

    /** (Re)loads every table. Throws on missing or damaged required files. */
    async load() {
      const read = async (rel, fallback) => readJson(await t.tablePath(rel), fallback);
      const { table: events, skipped } = usableEvents(await read('events.json', null));
      const next = {
        events,
        store: await read('store.json', null),
        pvp: await read('pvp.json', null),
        rules: await read('rules.json'),
        minis: (await read('minis.json')).minis,
        // Unit ID to mini; the player's assignments in names.json come first.
        builtinUnits: (await read('unit_ids.json', { units: {} })).units,
        gameData: await read('gamedata.json', null), // game build and data version of the tables
      };
      Object.assign(t, next, { skipped, slugs: new Set(next.minis.map((m) => m.slug)), tablesId: `${Date.now().toString(36)}-${++loads}` });
    },
  };
  return t;
}
