// Redraws (web/scripts/redraw.js): a part of the page drawn again leaves the player where they were. The page here is
// jsdom's, which has the focus, the caret and the scroll of an element, but no layout: the window's scroll is stood in.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const { window } = new JSDOM('<!doctype html><body></body>');
const { document } = window;
Object.assign(globalThis, { window, document, CSS: window.CSS });
window.scrollTo = (x, y) => { window.scrollX = x; window.scrollY = y; };

const { redraw, refocus, bindRedraws, requestRedraw } = await import('../web/scripts/redraw.js');

/** An empty page with one element to draw into. */
function page(html = '') {
  document.body.innerHTML = `<div id="root">${html}</div>`;
  window.scrollTo(0, 0);
  return document.getElementById('root');
}
const tick = () => new Promise((done) => { setTimeout(done, 0); });
const fire = (el, type) => el.dispatchEvent(new window.Event(type, { bubbles: true }));

test('a redraw gives the focus back to the button it was on', () => {
  const root = page();
  const draw = () => { root.innerHTML = '<button data-slot="1">one</button><button data-slot="2">two</button>'; };
  draw();
  const before = root.querySelector('[data-slot="2"]');
  before.focus();
  redraw(root, draw);
  assert.equal(document.activeElement.dataset.slot, '2');
  assert.notEqual(document.activeElement, before); // a new element, drawn in its place
});

test('a text field keeps its caret', () => {
  const root = page();
  const draw = () => { root.innerHTML = '<input id="search" value="footman">'; };
  draw();
  const field = root.querySelector('#search');
  field.focus();
  field.setSelectionRange(2, 4);
  redraw(root, draw);
  const after = document.activeElement;
  assert.equal(after.id, 'search');
  assert.deepEqual([after.selectionStart, after.selectionEnd], [2, 4]);
});

test('the focus stays out of a part that was drawn without having it', () => {
  const root = page('<button data-slot="1">one</button>');
  document.body.insertAdjacentHTML('beforeend', '<button id="outside">out</button>');
  document.getElementById('outside').focus();
  redraw(root, () => { root.innerHTML = '<button data-slot="1">one</button>'; });
  assert.equal(document.activeElement.id, 'outside');
});

test('a button that changes its own data when clicked is found again by the name of that data', () => {
  const root = page('<button data-goal="set">Set goal</button>');
  root.querySelector('button').focus();
  redraw(root, () => { root.innerHTML = '<button data-goal="clear">Clear goal</button>'; }, { loose: ['data-goal'] });
  assert.equal(document.activeElement.dataset.goal, 'clear');
});

test('fields that every card has are told apart by their card', () => {
  const cards = '<div data-card="a"><input class="name"></div><div data-card="b"><input class="name"></div>';
  const root = page(cards);
  root.querySelector('[data-card="b"] input').focus();
  // (the cards come back in another order)
  redraw(root, () => {
    root.innerHTML = '<div data-card="b"><input class="name"></div><div data-card="a"><input class="name"></div>';
  }, { within: '[data-card]' });
  assert.equal(document.activeElement.parentElement.dataset.card, 'b');
});

test('lists stay where they were scrolled to, and so do the drawn part and the window', () => {
  const root = page();
  const draw = () => { root.innerHTML = '<div id="leaders"></div><div id="units"></div>'; };
  draw();
  root.scrollTop = 30;
  root.querySelector('#units').scrollTop = 120;
  window.scrollTo(0, 400);
  redraw(root, () => {
    draw();
    window.scrollTo(0, 0); // (a shorter page for a moment, as a browser does while the part is empty)
  });
  assert.equal(root.scrollTop, 30);
  assert.equal(root.querySelector('#units').scrollTop, 120);
  assert.equal(root.querySelector('#leaders').scrollTop, 0);
  assert.equal(window.scrollY, 400);
});

test('a fold-out stays as the player left it, though it is drawn closed', () => {
  const root = page();
  const draw = () => { root.innerHTML = '<details class="challenges"><summary>Challenges</summary></details>'; };
  draw();
  redraw(root, draw);
  assert.equal(root.querySelector('details').open, false); // never opened: as drawn
  root.querySelector('details').open = true;
  redraw(root, draw);
  assert.equal(root.querySelector('details').open, true);
  root.querySelector('details').open = false;
  redraw(root, draw);
  assert.equal(root.querySelector('details').open, false);
});

test('a fold-out is remembered while the part is drawn without it', () => {
  const root = page();
  const draw = () => { root.innerHTML = '<details class="challenges"><summary>Challenges</summary></details>'; };
  draw();
  root.querySelector('details').open = true;
  redraw(root, () => { root.innerHTML = '<p>No event picked.</p>'; });
  redraw(root, draw);
  assert.equal(root.querySelector('details').open, true);
});

test('what is drawn under another name starts from the top, and under the same name keeps its place', () => {
  const root = page();
  const draw = () => { root.innerHTML = '<button data-level="up">+</button><details class="notes"></details>'; };
  redraw(root, draw, { name: 'footman' });
  root.scrollTop = 80;
  root.querySelector('button').focus();
  root.querySelector('details').open = true;
  redraw(root, draw, { name: 'footman' });
  assert.equal(root.scrollTop, 80);
  assert.equal(document.activeElement.dataset.level, 'up');
  assert.equal(root.querySelector('details').open, true);

  redraw(root, () => {
    draw();
    root.scrollTop = 0; // (new content starts at the top)
  }, { name: 'gryphon' });
  assert.equal(root.scrollTop, 0);
  assert.notEqual(document.activeElement.dataset?.level, 'up');
  assert.equal(root.querySelector('details').open, false);
});

test('refocus puts the focus on what a selector names', () => {
  const root = page('<button data-row="1">a</button><button data-row="2">b</button>');
  refocus(root, { selector: 'button[data-row="2"]' });
  assert.equal(document.activeElement.dataset.row, '2');
});

// The page's redraw, held back while the player is in a field.
let drawn = 0;
bindRedraws(() => { drawn++; });
/** A page with the fields the next tests type and pick in. */
function fields() {
  page(`<input id="name"><select id="account"><option>a</option><option>b</option></select>
    <select id="rarity"><option>a</option><option>b</option></select><input id="level" type="range">
    <div class="drawer-body"><input id="unitName"></div><button id="go">Go</button>`);
  drawn = 0;
  return (id) => document.getElementById(id);
}

test('a redraw waits while the player types in a field, and comes when they leave it', async () => {
  const el = fields();
  el('name').focus();
  requestRedraw();
  assert.equal(drawn, 0);
  el('go').focus();
  fire(el('name'), 'focusout');
  await tick();
  assert.equal(drawn, 1);
  // nothing waited, so leaving a field draws nothing
  fire(el('name'), 'focusout');
  await tick();
  assert.equal(drawn, 1);
});

test('a redraw does not wait on a button, the account list or a field of the side panel', () => {
  const el = fields();
  for (const id of ['go', 'account', 'unitName']) {
    el(id).focus();
    requestRedraw();
  }
  assert.equal(drawn, 3);
});

test('a list or slider holds redraws only until something is picked in it', async () => {
  const el = fields();
  for (const id of ['rarity', 'level']) {
    drawn = 0;
    el(id).focus();
    requestRedraw();
    assert.equal(drawn, 0, `${id} holds the redraw while it is open`);
    fire(el(id), 'change');
    await tick();
    assert.equal(drawn, 1, `${id} lets the waiting redraw through once picked in`);
    requestRedraw();
    assert.equal(drawn, 2, `${id} still has the focus and no longer holds redraws`);
    fire(el(id), 'keydown'); // touched again
    requestRedraw();
    assert.equal(drawn, 2, `${id} holds redraws again once it is touched`);
    el('go').focus();
    fire(el(id), 'focusout');
    await tick();
  }
});

test('the list picked in stays the picked one when a redraw puts a new list in its place', async () => {
  const el = fields();
  const root = document.getElementById('root');
  const html = root.innerHTML;
  el('rarity').focus();
  fire(el('rarity'), 'change');
  await tick();
  redraw(root, () => { root.innerHTML = html; });
  assert.equal(document.activeElement.id, 'rarity');
  drawn = 0;
  requestRedraw();
  assert.equal(drawn, 1);
});
