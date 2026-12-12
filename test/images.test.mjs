// The pictures the page writes (web/scripts): each is loaded when it is near the screen, decoded off the main thread
// and not dragged as a file, and one that is the only label of what it shows has a name for a screen reader.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'web', 'scripts');
const scripts = readdirSync(DIR).filter((f) => f.endsWith('.js')).map((f) => [f, readFileSync(path.join(DIR, f), 'utf8')]);

test('every picture a script writes has the lazy, async and no-drag attributes from core.js', async () => {
  const { LAZY } = await import('../web/scripts/core.js');
  assert.equal(LAZY, 'loading="lazy" decoding="async" draggable="false"');
  let seen = 0;
  for (const [file, text] of scripts) {
    for (const [tag] of text.matchAll(/<img\b[^>]*>/g)) {
      seen++;
      assert.ok(tag.startsWith('<img ${LAZY}'), `${file}: ${tag}`);
    }
  }
  assert.ok(seen > 30, `${seen} pictures found`);
});

test('the pictures in the G.R.I.D. history are named, as they are the only label of what was offered', () => {
  const text = scripts.find(([f]) => f === 'grid.js')[1];
  const history = text.slice(text.indexOf('function historyItem'), text.indexOf('function historyPanel'));
  for (const [tag] of history.matchAll(/<img\b[^>]*>/g)) assert.doesNotMatch(tag, /alt=""/, tag);
});
