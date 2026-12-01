// Lists that are written in two places, where one part can't load the other, held together; and the one table
// of the player's files that the launcher and the server both read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DAMAGE_TYPES } from '../tools/gamedata/transforms.mjs';
import { DAMAGE_TAGS } from '../web/scripts/lib/army-slots.js';
import { BACKUP_LABELS } from '../server/userdata.mjs';
import { RECORDS } from '../server/changes.mjs';
import playerFiles from '../desktop/launcher/player-files.cjs';
import { liveState } from '../server/state.mjs';
import { fakePage } from './helpers.mjs';

test('every damage type the game-data builder writes is one the page turns into a slot type', () => {
  const written = [...new Set(Object.values(DAMAGE_TYPES))].sort();
  assert.deepEqual(written, Object.keys(DAMAGE_TAGS).sort());
});

test('the table of the player\'s files: each once, each named for a restore, the noted ones the change log\'s', () => {
  const rows = playerFiles.FILES;
  for (const field of ['prop', 'file']) assert.equal(new Set(rows.map((f) => f[field])).size, rows.length, field);
  const keys = rows.map((f) => f.key).filter(Boolean);
  assert.equal(new Set(keys).size, keys.length);
  for (const f of rows) assert.ok(typeof f.label === 'string' && f.label.trim() && f.file.endsWith('.json'), f.prop);
  assert.deepEqual(rows.filter((f) => f.tracked).map((f) => f.prop).sort(), Object.keys(RECORDS).sort());
  assert.deepEqual(Object.keys(BACKUP_LABELS), keys);
});

test('the page takes over every field of the state that changes without a new revision', async () => {
  await fakePage();
  const { LIVE_FIELDS } = await import('../web/scripts/data.js');
  const ctx = { scan: {}, errorLog: { list: () => [] }, game: { running: () => null }, appUpdate: { view: () => null },
    standalone: false };
  assert.deepEqual([...LIVE_FIELDS].sort(), Object.keys(liveState(ctx)).sort());
});
