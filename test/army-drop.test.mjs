// Dragging on the Army tab: which slots take what is dragged, what a drop does, and that the page stops scrolling once
// the drag ends. A drop makes the move a click makes (lib/army.js says whether it may be made).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakePage } from './helpers.mjs';

const window = await fakePage(`<!doctype html><body><div id="page">
  <div data-pool-slug="jaina" data-pool-kind="leaders" draggable="true">Jaina</div>
  <div data-pool-slug="footman" data-pool-kind="units" draggable="true">Footman</div>
  <div data-army-drop-slot="0" id="s0"></div>
  <div data-army-drop-slot="1" data-army-slot="1" draggable="true" id="s1"></div>
  <div data-army-drop-slot="3" id="s3"></div>
  <div data-army-drop-remove id="trash"></div>
</div></body>`);
const { bindDragAndDrop } = await import('../web/scripts/army-drop.js');

const doc = window.document;
const page = doc.querySelector('#page');
let board = { leader: 'jaina', minis: ['footman', null, null, null, null, null] };
const moves = [], removed = [];
bindDragAndDrop(page, { board: () => board, move: (m) => moves.push(m), removeSlot: (i) => removed.push(i) });
const scrolled = [];
window.scrollBy = (x, y) => scrolled.push(y);

const fire = (el, type, extra = {}) => {
  const e = new window.Event(type, { bubbles: true, cancelable: true });
  e.dataTransfer = { setData() {}, effectAllowed: '', dropEffect: '' };
  Object.assign(e, extra);
  el.dispatchEvent(e);
  return e;
};
const okSlots = () => [...doc.querySelectorAll('.drop-ok')].map((s) => s.dataset.armyDropSlot);
const end = () => fire(page, 'dragend');

test('a leader can be dropped on the leader slot only, a unit on a slot of the board', () => {
  fire(doc.querySelector('[data-pool-slug="jaina"]'), 'dragstart');
  assert.deepEqual(okSlots(), ['0']);
  assert.ok(page.classList.contains('dragging'));
  assert.equal(fire(doc.querySelector('#s0'), 'dragover').defaultPrevented, true);
  assert.equal(fire(doc.querySelector('#s3'), 'dragover').defaultPrevented, false, 'not a place for a leader');
  fire(doc.querySelector('#s3'), 'drop');
  assert.deepEqual(moves, [], 'a leader dropped on a slot of the board does nothing');
  end();

  fire(doc.querySelector('[data-pool-slug="jaina"]'), 'dragstart');
  fire(doc.querySelector('#s0'), 'drop');
  assert.deepEqual(moves.splice(0), [{ setLeader: 'jaina' }]);

  fire(doc.querySelector('[data-pool-slug="footman"]'), 'dragstart');
  assert.deepEqual(okSlots(), ['1', '3'], 'not the leader slot');
  fire(doc.querySelector('#s3'), 'drop');
  assert.deepEqual(moves.splice(0), [{ place: 'footman', slot: 3 }]);
  assert.equal(page.classList.contains('dragging'), true, 'a drop alone does not end it: the browser says dragend');
  end();
  assert.equal(page.classList.contains('dragging'), false);
  assert.deepEqual(okSlots(), []);
});

test('without a leader no unit can be placed: no slot is lit and none takes the drag', () => {
  board = { leader: null, minis: [null, null, null, null, null, null] };
  fire(doc.querySelector('[data-pool-slug="footman"]'), 'dragstart');
  assert.deepEqual(okSlots(), []);
  // (the browser fires a drop only where the dragover was allowed)
  assert.equal(fire(doc.querySelector('#s3'), 'dragover').defaultPrevented, false);
  end();
  board = { leader: 'jaina', minis: ['footman', null, null, null, null, null] };
});

test('a mini taken from the board swaps with another slot, and dropped off the board is removed', () => {
  fire(doc.querySelector('#s1'), 'dragstart');
  fire(doc.querySelector('#s3'), 'drop');
  assert.deepEqual(moves.splice(0), [{ swap: [1, 3] }]);
  end();
  fire(doc.querySelector('#s1'), 'dragstart');
  assert.equal(fire(doc.querySelector('#trash'), 'dragover').defaultPrevented, true, 'the remove zone takes it');
  fire(doc.querySelector('#trash'), 'drop');
  assert.deepEqual(removed, [1]);
  end();
  assert.equal(fire(doc.querySelector('#trash'), 'dragover').defaultPrevented, false, 'nothing is dragged now');
});

test('the page scrolls near the window\'s edge while dragging, and stops once the drag ends', () => {
  scrolled.length = 0;
  fire(doc.querySelector('[data-pool-slug="footman"]'), 'dragstart');
  fire(doc, 'dragover', { clientY: 0 });
  assert.equal(scrolled.length, 1, 'a step up');
  assert.ok(scrolled[0] < 0);
  end();
  fire(doc, 'dragover', { clientY: 0 });
  assert.equal(scrolled.length, 1, 'no more steps');
});
