// The page's entry: index.html loads this, and it starts the page. app.js and the tabs start nothing when they are
// loaded, so each of them can be loaded by itself (the tests do).
import { boot } from './app.js';
import { $ } from './core.js';

// A browser or WebView2 older than Chromium 111 lacks some of what the page is made with: it is said on top, and the
// page still tries. (What is asked for here came with 97 to 111.)
const CSS = globalThis.CSS;
if (CSS && !(CSS.supports('color', 'color-mix(in srgb, red, blue)') && CSS.supports('selector(:has(a))')
  && CSS.supports('container-type', 'inline-size') && globalThis.structuredClone && Array.prototype.findLast)) {
  $('#oldBanner').textContent = 'This browser is too old for the tracker, so parts of the page may look or work wrong. '
    + 'Update Microsoft Edge WebView2, or your browser, to version 111 or newer.';
  $('#oldBanner').hidden = false;
}

// (what went wrong goes to the tracker's problem list, as any script error does: report.js listens for them)
boot().catch((e) => {
  $('#status').textContent = 'The page could not start. Close the window and start RumbleTracker.exe again.';
  window.dispatchEvent(new window.ErrorEvent('error', { message: e?.message || String(e), error: e }));
});
