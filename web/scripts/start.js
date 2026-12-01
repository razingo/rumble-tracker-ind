// The page's entry: index.html loads this, and it starts the page. app.js and the tabs start nothing when they are
// loaded, so each of them can be loaded by itself (the tests do).
import { boot } from './app.js';
import { $ } from './core.js';

// (what went wrong goes to the tracker's problem list, as any script error does: report.js listens for them)
boot().catch((e) => {
  $('#status').textContent = 'The page could not start. Close the window and start RumbleTracker.exe again.';
  window.dispatchEvent(new window.ErrorEvent('error', { message: e?.message || String(e), error: e }));
});
