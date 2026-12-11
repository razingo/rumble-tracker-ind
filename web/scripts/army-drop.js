// Dragging on the Army tab: minis from the pools onto the board, between slots, or off the board. A drop makes the
// same move a click does (lib/army.js says whether it may be made); `move` and `removeSlot` are the tab's. While a
// drag goes on, redraws of the page wait (a game read would take the card from under the pointer), and however it
// ends, the marks and the edge scrolling go with it.
import { moveRefused } from './lib/army.js';
import { edgeSpeed } from './lib/edge-scroll.js';
import { holdRedraws } from './redraw.js';

/**
 * Dragging minis from the pools onto the board, between slots, or off the board. Returns { tidy() }, which ends a
 * drag whose card is no longer on the page (the tab was drawn anew).
 */
export function bindDragAndDrop(page, { board, move, removeSlot }) {
  let drag = null; // { slug, kind: 'leaders'|'units' } or { fromSlot }
  let source = null; // the element dragged
  /** The move dropping what is dragged on slot i would make, or null where it can't be dropped. */
  const dropMove = (i) => {
    if (!drag) return null;
    if (drag.fromSlot != null) return { swap: [drag.fromSlot, i] };
    if (drag.kind === 'leaders') return i === 0 ? { setLeader: drag.slug } : null;
    return { place: drag.slug, slot: i };
  };
  // (the same rule as a click: lib/army.js)
  const canDrop = (i) => { const m = dropMove(i); return !!m && !moveRefused(board(), m); };
  // While dragging, the page scrolls when the pointer nears the top or bottom of the window (lib/edge-scroll.js), so a
  // mini low in the lists can be taken up to the board. The browser repeats dragover many times a second while a drag
  // goes on, even with the pointer still, anywhere in the window: each one scrolls a step.
  const scrollStep = (e) => window.scrollBy(0, edgeSpeed(e.clientY, window.innerHeight));
  const startScrolling = () => document.addEventListener('dragover', scrollStep);
  const stopScrolling = () => document.removeEventListener('dragover', scrollStep);
  /** The drag is over, however it ended: the edge scrolling stops, the marks go, and a redraw that waited comes. */
  const ended = () => {
    stopScrolling();
    drag = null;
    source = null;
    page.classList.remove('dragging');
    for (const s of page.querySelectorAll('.drop-ok,.drop-hover')) s.classList.remove('drop-ok', 'drop-hover');
    holdRedraws(false);
  };
  page.addEventListener('dragstart', (e) => {
    const card = e.target.closest('[data-pool-slug]');
    const fromBoard = e.target.closest('[data-army-slot][draggable="true"]'); // (a slot with a mini in it)
    if (card) drag = { slug: card.dataset.poolSlug, kind: card.dataset.poolKind };
    else if (fromBoard) drag = { fromSlot: Number(fromBoard.dataset.armySlot) };
    else return;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', drag.slug || `slot:${drag.fromSlot}`);
    source = card || fromBoard;
    page.classList.add('dragging');
    for (const s of page.querySelectorAll('[data-army-drop-slot]')) s.classList.toggle('drop-ok', canDrop(Number(s.dataset.armyDropSlot)));
    holdRedraws(true);
    startScrolling();
  });
  page.addEventListener('dragend', ended);
  page.addEventListener('dragover', (e) => {
    const slot = e.target.closest('[data-army-drop-slot]');
    const remove = !slot && drag?.fromSlot != null && e.target.closest('[data-army-drop-remove]');
    if (!(slot && canDrop(Number(slot.dataset.armyDropSlot))) && !remove) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    for (const s of page.querySelectorAll('.drop-hover')) if (s !== slot) s.classList.remove('drop-hover');
    slot?.classList.add('drop-hover');
  });
  page.addEventListener('drop', (e) => {
    if (!drag) return ended();
    e.preventDefault();
    const slot = e.target.closest('[data-army-drop-slot]');
    const m = slot ? dropMove(Number(slot.dataset.armyDropSlot)) : null;
    const d = drag;
    ended(); // (before the move, so the tab it draws is drawn once, with no marks)
    if (m) move(m);
    else if (!slot && d.fromSlot != null) removeSlot(d.fromSlot);
  });
  return {
    tidy() {
      if (drag && !source?.isConnected) ended();
    },
  };
}
