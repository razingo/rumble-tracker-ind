// Small pieces of the page that more than one tab and the side panel draw or use: icons and currency chips, the form
// that names an unknown mini, the list of traits, and ticking a value in a list. They sit here so no tab has to import
// another to reach them.
import { RULES, MINIS, state, LAZY } from './core.js';
import { esc, fmt } from './lib/format.js';

// A picture the game data names but does not have (the game's files lacked it when it was read): a plain shield in its
// place, so a mini is not an empty box with a broken image in it.
export const MISSING_ART = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">'
  + '<rect width="64" height="64" rx="8" fill="#2a2f3a"/><path d="M32 12l16 6v12c0 11-7 19-16 22-9-3-16-11-16-22V18z" '
  + 'fill="#4a5262"/></svg>')}`;
// An image that fails falls back once to data-image-fallback, or else, when it is the game data's, to MISSING_ART (the
// CSP blocks inline handlers, so one listener on the document does it for every image)
document.addEventListener('error', (e) => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement)) return;
  if (img.dataset.imageFallback) {
    const fallback = img.dataset.imageFallback;
    delete img.dataset.imageFallback;
    img.src = fallback;
  } else if (img.getAttribute('src')?.startsWith('/static/')) {
    img.classList.add('art-missing');
    img.src = MISSING_ART;
  }
}, true);

/** An icon from the game data as a small picture, with a tooltip if it has a title, and a class of its own if given. */
export const iconImage = (path, title = '', cls = '') => (path
  ? `<img ${LAZY} class="icon${cls ? ` ${cls}` : ''}" src="/static/${path}" alt="" title="${esc(title)}">` : '');

/** A currency chip with its icon, name and balance; the tooltip has the total earned. */
export function currencyChip(c) {
  const icon = RULES.currencyIcons?.[c.id];
  return `<div class="currency" title="${esc(c.name)} · earned all time: ${fmt(c.lifetime)}">${icon
    ? `<img ${LAZY} class="currency-icon" src="/static/${icon}" alt="">` : ''}<span>${esc(c.name)}</span><b>${fmt(c.balance)}</b></div>`;
}

/** The select and Save button that say which mini an unknown one is (also in its side panel). */
export const unitNameForm = (u) => `<select data-unit-name="${u.id}" aria-label="Which mini this is">${miniOptions()}</select>
  <button class="button" data-unit-save="${u.id}" title="Pick which mini this is first" disabled>Save</button>`;

/** Draws `root` anew with `draw`, and puts back what was chosen in each of its unitNameForm lists, not saved yet. */
export function keepUnitChoices(root, draw) {
  const chosen = [...root.querySelectorAll('select[data-unit-name]')].map((s) => [s.dataset.unitName, s.value]);
  draw();
  for (const [id, value] of chosen) {
    const select = root.querySelector(`select[data-unit-name="${CSS.escape(id)}"]`);
    if (!select || !value) continue;
    select.value = value;
    if (select.selectedIndex < 0) select.value = ''; // (that mini has been named meanwhile)
  }
}

function miniOptions() {
  const taken = new Set(state.units.map((u) => u.slug).filter(Boolean));
  const groups = { Unit: [], Leader: [], Spell: [] };
  for (const m of MINIS) if (!taken.has(m.slug)) groups[m.category].push(m);
  return '<option value="">Pick a mini…</option>' + Object.entries(groups)
    .map(([g, list]) => `<optgroup label="${g}s">${list.map((m) =>
      `<option value="${m.slug}">${esc(m.name)}</option>`).join('')}</optgroup>`)
    .join('');
}

/** Every trait of every mini once, by name. */
export function allTraits() {
  const map = new Map();
  for (const m of MINIS) for (const t of m.traits) if (!map.has(t.name)) map.set(t.name, t);
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * A filter button that is on or off, as the Collection and the Army tab's pools draw them. `label` is HTML (an icon
 * and a name), `attrs` its data attributes, `count` the number of minis behind it (shown beside the label), `dim` a
 * choice with nothing behind it (dimmed, but still a button: pressed, it must still turn off).
 */
export function filterChip({ label, on, attrs, title = '', count = null, small = false, dim = false }) {
  const data = Object.entries(attrs).map(([k, v]) => `${k}="${esc(v)}"`).join(' ');
  return `<button class="chip${small ? ' small-chip' : ''}${dim ? ' empty' : ''}" aria-pressed="${on}" ${data}${title
    ? ` title="${esc(title)}"` : ''}>${label}${count == null ? '' : `<small>${count}</small>`}</button>`;
}

/** Adds `value` to `list` when it is not in it, or takes it out when it is. */
export function toggleIn(list, value) {
  const i = list.indexOf(value);
  if (i >= 0) list.splice(i, 1); else list.push(value);
}
