// Redraws: a part of the page is drawn again and the player stays where they were. redraw() keeps the focus, the
// scroll and the open fold-outs of the part it draws; requestRedraw() draws the whole page, but not under the hands of
// a player who is in a field. It imports nothing, so any module can use it.

// The list or slider last picked in, until it is touched again: it no longer holds redraws back (requestRedraw).
// A redraw that puts a new element in its place passes the mark on (focusKey, refocus).
let picked = null;

const dataSelector = (el) => [...el.attributes].filter((a) => a.name.startsWith('data-'))
  .map((a) => `[${a.name}="${CSS.escape(a.value)}"]`).join('');
/**
 * What names the element inside `root` that has the focus, to give the focus back after `root` is drawn anew
 * (refocus): { selector, nth (which of the elements the selector finds), caret (of a text field), picked (it is the
 * list or slider last picked in) }. The selector is the element's id, or its tag and data attributes, which tell the
 * page's buttons apart; the summary of a details goes by that one's class, and a field without either by its classes.
 * Null when nothing in `root` has the focus, or what has it can't be told apart.
 * `loose`: data attributes that name an element whatever their value (a button that changes it when clicked).
 * `within`: a selector for the part of `root` an element belongs to (a card), where every part has the same fields.
 */
function focusKey(root, { loose = [], within = '' } = {}) {
  const el = document.activeElement;
  if (!root || !el || el === root || !root.contains(el)) return null;
  const tag = el.tagName.toLowerCase(), free = loose.find((a) => el.hasAttribute(a));
  let selector;
  if (el.id) selector = `#${CSS.escape(el.id)}`;
  else if (free) selector = `${tag}[${free}]`;
  else if (tag === 'summary') selector = el.parentElement.classList.length ? `details.${el.parentElement.classList[0]} > summary` : '';
  else if (dataSelector(el)) selector = tag + dataSelector(el);
  else if (/^(input|textarea|select)$/.test(tag)) selector = tag + [...el.classList].map((c) => `.${CSS.escape(c)}`).join('');
  if (!selector || selector === tag) return null;
  const part = within && el.closest(within);
  if (part && part !== el && root.contains(part) && dataSelector(part)) selector = `${dataSelector(part)} ${selector}`;
  let caret = null;
  try {
    if (typeof el.selectionStart === 'number') caret = [el.selectionStart, el.selectionEnd];
  } catch {
    // a field without a caret
  }
  return { selector, nth: [...root.querySelectorAll(selector)].indexOf(el), caret, picked: el === picked };
}
/** Gives the focus to what `key` (from focusKey, or { selector }) names in `root`, if it is still there. */
export function refocus(root, key) {
  if (!key) return;
  const found = root.querySelectorAll(key.selector);
  const el = found[key.nth] || found[0];
  if (!el) return;
  el.focus({ preventScroll: true });
  if (key.picked) picked = el;
  if (!key.caret) return;
  try {
    el.setSelectionRange(...key.caret);
  } catch {
    // a field without a caret
  }
}

/** How far `root` and the elements in it that have an id are scrolled, for those that are scrolled at all. */
function scrolled(root) {
  const all = [];
  for (const el of [root, ...root.querySelectorAll('[id]')]) {
    if (el.scrollTop || el.scrollLeft) all.push({ id: el === root ? null : el.id, top: el.scrollTop, left: el.scrollLeft });
  }
  return all;
}
function scrollBack(root, all) {
  for (const s of all) {
    const el = s.id === null ? root : root.querySelector(`#${CSS.escape(s.id)}`);
    if (!el) continue;
    el.scrollTop = s.top;
    el.scrollLeft = s.left;
  }
}

// The fold-outs (details) of each part, open or closed as the player left them. One that a draw leaves out is
// remembered until it is drawn again. A fold-out goes by its id, or by its first class and its place among those
// of that class; one with neither can't be told apart and stays as it is drawn.
const folds = new WeakMap();
function eachFold(root, fn) {
  const seen = new Map();
  for (const d of root.querySelectorAll('details')) {
    const kind = d.id ? `#${d.id}` : d.classList[0] && `.${d.classList[0]}`;
    if (!kind) continue;
    const nth = seen.get(kind) || 0;
    seen.set(kind, nth + 1);
    fn(d, `${kind} ${nth}`);
  }
}

const names = new WeakMap(); // what each part showed when it was last drawn under a name
/**
 * Draws `root` again: `draw` writes its content, and the player keeps their place in it. The focus goes back to the
 * element it was on and a text field keeps its caret; `root`, the lists in it and the window stay where they were
 * scrolled to; a fold-out stays open or closed as the player left it.
 * `loose`, `within`: how to tell the focused element apart where its id or data attributes don't (focusKey).
 * `name`: what `root` shows (a mini, in the side panel). Under another name than at the last draw the content is new
 * to the player, so it starts from the top, with no focus and with its fold-outs as drawn.
 */
export function redraw(root, draw, { loose, within, name } = {}) {
  const same = name === undefined || names.get(root) === name;
  if (name !== undefined) names.set(root, name);
  if (!same) folds.delete(root);
  const open = folds.get(root) || new Map();
  folds.set(root, open);
  if (same) eachFold(root, (d, key) => open.set(key, d.open));
  const focused = same ? focusKey(root, { loose, within }) : null;
  const lists = same ? scrolled(root) : [];
  const x = window.scrollX, y = window.scrollY;

  draw();

  eachFold(root, (d, key) => { if (open.has(key)) d.open = open.get(key); });
  scrollBack(root, lists);
  refocus(root, focused);
  if (window.scrollX !== x || window.scrollY !== y) window.scrollTo(x, y);
}

const written = new WeakMap(); // the text each element was last given by writeIfChanged, and the node it began with
/**
 * Gives `el` the content `html` unless it has it already (as writeIfChanged last wrote it, with nothing else done to it
 * since): then it is left as it is, with its hover, its scroll and the images it is loading. `draw` writes it otherwise
 * (default: el.innerHTML = html), as a redraw(el, draw) does. Returns whether it was written.
 */
export function writeIfChanged(el, html, draw = () => { el.innerHTML = html; }) {
  const last = written.get(el);
  if (last && last.html === html && last.first === el.firstChild) return false;
  redraw(el, draw);
  written.set(el, { html, first: el.firstChild });
  return true;
}

// Redraws of the whole page wait while the user is editing a field. (Not for the lists in the header and above the
// grid: a redraw leaves them as they are, and picking an account has to show at once though its list keeps the
// keyboard. Nor for the fields of the side panel.)
const LIVE_LISTS = ['account', 'show', 'sort'];
let drawPage = null;
let waiting = false; // a redraw waits until the user leaves a field, or a drag ends
let held = false; // a drag is under way: a redraw would take the card from under the pointer

/** Holds redraws of the page while a drag goes on (`on`), and draws one that waited once it ends. */
export function holdRedraws(on) {
  held = on;
  if (!on && waiting) requestRedraw();
}

/**
 * Draws the page, or leaves that for when the user leaves the field they are in. Any list or slider other than the
 * live ones holds redraws only until something is picked in it: from then on it is the picked one, until it is
 * touched again.
 */
export function requestRedraw() {
  if (held) {
    waiting = true;
    return;
  }
  const a = document.activeElement;
  if (a && a.matches('input, select, textarea') && !a.closest('.drawer-body') && !LIVE_LISTS.includes(a.id) && a !== picked) {
    waiting = true;
    return;
  }
  waiting = false;
  drawPage?.();
}

/** Sets what draws the page (`render`), and has a redraw that waited come once the user is out of the field. */
export function bindRedraws(render) {
  drawPage = render;
  const afterEdit = () => setTimeout(() => { if (waiting) requestRedraw(); }, 0);
  document.addEventListener('focusout', afterEdit);
  document.addEventListener('change', (e) => {
    if (!e.target.matches('select, input[type="range"]')) return;
    // (a list whose own handler has redrawn it by now is gone from the page: the new one has the focus)
    picked = e.target.isConnected ? e.target : document.activeElement;
    afterEdit();
  });
  for (const touch of ['pointerdown', 'keydown']) {
    document.addEventListener(touch, (e) => { if (e.target === picked) picked = null; }, true);
  }
}
