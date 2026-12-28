// Quit the tracker, in the page's ⚙ menu (in the exe). Once confirmed, the tracker is asked to stop. The page says it
// stopped when the tracker said yes, or when the connection was lost on the way (it was already going); a tracker that
// refused or failed keeps running, and the page says so.
import { post } from './core.js';
import { confirmDialog, alertDialog } from './dialogs.js';

export async function quitTracker() {
  if (!(await confirmDialog('The tracker stops reading your game and sending notifications until you start '
    + 'RumbleTracker.exe again.', { title: 'Quit the tracker?', ok: 'Quit', danger: true }))) return;
  try {
    await post('/api/quit', {}, { limit: 0 });
  } catch (e) {
    if (!e.lost) {
      await alertDialog(`${e.message} Use Quit the tracker in the tray menu instead.`, { title: 'The tracker did not stop' });
      return;
    }
  }
  // (the page stays under it, hidden: its timers go on until the window has closed, and write to it)
  const page = document.createElement('div');
  page.hidden = true;
  page.append(...document.body.childNodes);
  document.body.innerHTML = '<main class="quit-page"><h1>The tracker has stopped</h1>'
    + '<p>You can close this window. Start RumbleTracker.exe to open it again.</p></main>';
  document.body.append(page);
  setTimeout(() => window.close(), 300);
}
