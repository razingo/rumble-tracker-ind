// Limits on what players enter, and tag cleaning. The page uses them for its inputs; the server enforces them.
export const LIMITS = {
  accountName: 40,
  armyName: 40,
  description: 1000,
  tag: 30,
  tagsPerArmy: 20,
  savedArmies: 50,
  goalLabel: 120,
  goalPicks: 50, // rewards picked for one goal
};

// Characters that show nothing but can turn text around or hide in it: zero-width ones and the ones that set the
// direction of the text. A name holding them could look like another, or turn the text after it around.
const HIDDEN = /[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g;
const letters = typeof Intl?.Segmenter === 'function' ? new Intl.Segmenter() : null;
/** The characters of a text as a reader counts them: an emoji or a letter with its accent is one. */
export const charsOf = (s) => (letters ? Array.from(letters.segment(s), (x) => x.segment) : Array.from(s));

/**
 * Text as the tracker keeps it: without hidden characters, trimmed, and at most `max` characters, cut between whole
 * characters (never in the middle of an emoji), then trimmed again.
 */
export function tidyText(raw, max = Infinity) {
  const s = String(raw ?? '').replace(HIDDEN, '').trim();
  const chars = charsOf(s);
  return chars.length <= max ? s : chars.slice(0, max).join('').trim();
}

/** A tag as stored: tidy, single spaces, at most LIMITS.tag characters. */
export const cleanTag = (raw) => tidyText(String(raw ?? '').replace(/\s+/g, ' '), LIMITS.tag);

const sameTag = (a, b) => a.toLowerCase() === b.toLowerCase();

/** Cleaned, without duplicates (ignoring case), at most LIMITS.tagsPerArmy. */
export function cleanTags(tags) {
  if (!Array.isArray(tags)) return [];
  const out = [];
  for (const t of tags) {
    const v = cleanTag(t);
    if (v && !out.some((x) => sameTag(x, v))) out.push(v);
    if (out.length >= LIMITS.tagsPerArmy) break;
  }
  return out;
}

/**
 * The tags with `raw` added, or null when it is empty, already there or the army is full. A tag already in use
 * elsewhere (`known`) keeps its spelling.
 */
export function withTag(tags, raw, known = []) {
  const v = cleanTag(raw);
  if (!v || tags.some((t) => sameTag(t, v)) || tags.length >= LIMITS.tagsPerArmy) return null;
  return [...tags, known.find((t) => sameTag(t, v)) || v];
}

/**
 * A key in a tag box: Enter or a comma adds the typed tag, Backspace in an empty box removes the last one. Returns the
 * new tags, or null when the key changes nothing.
 */
export function tagKey(e, tags, known) {
  const input = e.target;
  if (e.key === 'Enter' || e.key === ',') {
    e.preventDefault();
    const next = withTag(tags, input.value, known);
    input.value = '';
    return next;
  }
  if (e.key === 'Backspace' && !input.value && tags.length) return tags.slice(0, -1);
  return null;
}
