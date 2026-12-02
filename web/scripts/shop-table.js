// The shop data (static/store.json) the G.R.I.D. and the Calendar both read: loaded once, kept until the game data is
// read again. STORE is null until loadStore() has resolved.
import { cachedTable } from './core.js';

export let STORE = null;
export const loadStore = cachedTable('/static/store.json', 'the shop data', { keep: (t) => { STORE = t; } });
