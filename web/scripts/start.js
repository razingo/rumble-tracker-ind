// The page's entry: index.html loads this, and it starts the page. app.js and the tabs start nothing when they are
// loaded, so each of them can be loaded by itself (the tests do).
import { boot } from './app.js';
import { $ } from './core.js';

boot().catch((e) => { $('#status').textContent = `The page could not start. ${e.message}`; });
