// The pins the build keeps (tools/pins.mjs): each is found in the file that holds it, so the monthly check of newer
// versions (tools/check-pins.mjs) has something to compare, and a change to how a file writes its pin is noticed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readPins } from '../tools/pins.mjs';

test('Node.js, Python, its packages and the WebView2 libraries are each pinned to a version', () => {
  const pins = readPins();
  for (const { what, version } of pins) assert.match(version, /^\d+(\.\d+)+$/, what);
  const names = pins.map((p) => p.what);
  for (const what of ['Node.js', 'Python', 'WebView2 libraries']) assert.ok(names.includes(what), what);
  assert.ok(pins.filter((p) => p.file === 'tools/fetch-python.mjs').length > 2, 'Python and at least one of its packages');
  assert.equal(new Set(names).size, names.length, 'each once');
});
