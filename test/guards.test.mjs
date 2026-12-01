// Two short lists that are written in two places, where one part can't load the other: each pair held together.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DAMAGE_TYPES } from '../tools/gamedata/transforms.mjs';
import { DAMAGE_TAGS } from '../web/scripts/lib/army-slots.js';
import { BACKUP_KEYS } from '../server/userdata.mjs';
import { fakePage } from './helpers.mjs';

test('every damage type the game-data builder writes is one the page turns into a slot type', () => {
  const written = [...new Set(Object.values(DAMAGE_TYPES))].sort();
  assert.deepEqual(written, Object.keys(DAMAGE_TAGS).sort());
});

test('every part of a backup has a name the page says after a restore', async () => {
  await fakePage();
  const { LABELS } = await import('../web/scripts/backup.js');
  assert.deepEqual(Object.keys(LABELS).sort(), Object.keys(BACKUP_KEYS).sort());
  for (const [key, label] of Object.entries(LABELS)) assert.ok(typeof label === 'string' && label.trim(), key);
});
