// Scrolling while dragging (web/scripts/lib/edge-scroll.js): near an edge of the window the page scrolls that way.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { edgeSpeed, EDGE_ZONE, EDGE_MAX_SPEED } from '../web/scripts/lib/edge-scroll.js';

const H = 900;

test('in the middle of the window nothing scrolls; near the top it goes up, near the bottom down', () => {
  assert.equal(edgeSpeed(450, H), 0);
  assert.equal(edgeSpeed(EDGE_ZONE, H), 0, 'the zone\'s own border is outside it');
  assert.ok(edgeSpeed(40, H) < 0);
  assert.ok(edgeSpeed(H - 40, H) > 0);
});

test('faster the nearer the edge, at most the top speed, also past the edge', () => {
  assert.ok(-edgeSpeed(10, H) > -edgeSpeed(60, H));
  assert.equal(edgeSpeed(0, H), -EDGE_MAX_SPEED);
  assert.equal(edgeSpeed(-30, H), -EDGE_MAX_SPEED, 'a pointer above the window');
  assert.equal(edgeSpeed(H, H), EDGE_MAX_SPEED);
});

test('no pointer, or a window too low to have a middle, scrolls nothing', () => {
  assert.equal(edgeSpeed(null, H), 0);
  assert.equal(edgeSpeed(10, 150), 0);
});
