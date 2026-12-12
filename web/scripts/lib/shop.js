// The shop's timed offers as the Calendar shows them, worked out from the save's shop and the store table
// (store.json): which are listed, in what groups and order, what each is called and what its timer counts down to.
// Nothing here reads the page or the clock.
import { MINUTE } from './constants.js';
import { titleCase } from './format.js';
import { isFreeGift } from './game-rules.js';
import { UNKNOWN } from './unknown.js';

/** An offer's name in the game data ('' when the store table doesn't have it). */
const offerName = (o, store) => store?.offers?.[o.offer]?.name || '';

/** Whether the store table has the offer (one added after this version of the tracker was made is not). */
export const offerKnown = (o, store) => !!store?.offers?.[o.offer];

/** The tome an offer sells, from the save or from a generic offer's name ("Major Horde Tome"), or null. */
export function offerTome(o, store) {
  if (o.tome && store?.tomes?.[o.tome]) return store.tomes[o.tome];
  const m = /Tome(Modest|Major|Mega|Mythic)(?:_(\w+?))?_StoreOffer/.exec(offerName(o, store));
  return m ? `${m[1]} ${m[2] && !/Generic/.test(m[2]) ? `${m[2]} ` : ''}Tome` : null;
}

/**
 * A tome's picture (in static/rewards), by its name, or null. A tome of no faction is the game's "Generic" one, but
 * for the Modest size, whose picture the game calls "Star".
 */
export function tomePicture(name) {
  const m = /^(Modest|Major|Mega|Mythic)(?: (\w+))? Tome$/.exec(name || '');
  return m ? `Shared_Tex_Tome${m[1]}_${m[2] || (m[1] === 'Modest' ? 'Star' : 'Generic')}` : null;
}

/**
 * What an offer is called: the store's title with its minis (`miniName(slug)` gives a mini's name, or nothing) and
 * its tome filled in. Each stretch of the game's capitals is put in title case; what is filled in stays as it is.
 */
export function offerTitle(o, store, miniName) {
  const info = store?.offers?.[o.offer];
  const minis = (o.slugs || []).map(miniName).filter(Boolean);
  const filled = { '{mini}': minis.join(' + ') || 'Mini', '{tome}': offerTome(o, store) || 'Tome' };
  const title = info ? info.title || 'Offer' : UNKNOWN.offer;
  return title.split(/(\{mini\}|\{tome\})/).map((part) => filled[part] ?? titleCase(part)).join('');
}

/**
 * The save's timed store slots and limited offers that have not run out (or did within the last minute), the one
 * that runs out first leading. Permanent packs have no timer and aren't listed.
 */
export function timedOffers(shop, now) {
  const live = (o) => o.expires && Date.parse(o.expires) > now - MINUTE;
  return [...(shop?.offers || []).filter(live), ...(shop?.limited || []).filter(live)]
    .sort((a, b) => Date.parse(a.expires) - Date.parse(b.expires));
}

/**
 * The offers in the groups they are shown in: [[title, offers]], empty groups left out. Daily offers first (the
 * free gift leading), then special offers, then the rest.
 */
export function offerGroups(timed, store) {
  const nameOf = (o) => offerName(o, store);
  return [
    ['Daily offers', timed.filter((o) => /^(FreeGift|Daily)_/.test(nameOf(o))).sort((a, b) =>
      isFreeGift(nameOf(b)) - isFreeGift(nameOf(a)))],
    ['Special offers', timed.filter((o) => /^Special_/.test(nameOf(o)))],
    ['Other offers', timed.filter((o) => !/^(FreeGift|Daily|Special)_/.test(nameOf(o)))],
  ].filter(([, list]) => list.length);
}

/**
 * The icon (a path under static/) of the currency an offer is paid in, from its name in the store table, using the
 * game data's currency names (id to name) and icons (id to path). Null for coins and for a currency with no icon.
 */
export function priceIcon(cost, names, icons) {
  const id = Object.keys(names || {}).find((k) => names[k] === cost?.currency);
  return (!cost?.coins && id && icons?.[id]) || null;
}

/** What an offer's timer counts down to, by its name in the game data. */
export const offerTimerWords = (name) => (isFreeGift(name) ? 'Next free gift in' : /Siege|Chain/i.test(name || '')
  ? 'Ends in' : 'Resets in');
