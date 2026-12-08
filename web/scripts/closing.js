// The window's close button, in RumbleTracker.exe. The window (desktop/window.ps1) asks the page before it closes, and
// the page answers "close", or "stay" when the question below was canceled. With "Ask me", it first asks whether to
// keep running in the tray or quit, and saves the answer, which the server then follows (server/main.mjs). An army
// edit not saved yet is saved before the window closes.
// The window waits only a moment for an answer (desktop/talk.cjs has the words and the wait), so the page answers
// from what it already holds: what closing does is in its state, and nothing is asked of the tracker first. Pressed
// before the page has its state, the page tells the window it is asking, and waits for it.
import { armyDraft } from './army-draft.js';
import { post, state } from './core.js';
import { showDialog, alertDialog } from './dialogs.js';
import { CLOSE_CHOICES, CLOSE_TALK } from './lib/constants.js';

/** What the page says when Quit was picked and could not be saved: the tracker would not quit, so the window stays. */
export const QUIT_NOT_SAVED = 'Your choice could not be saved, so the tracker did not quit. Close the window to try '
  + 'again, or use Quit the tracker in the tray menu.';

/**
 * What answers the window's question. Handed in: choice() gives what closing does ('ask', 'tray', 'quit', or nothing
 * when it is not known yet), waitForChoice() resolves once it is known or has been waited for long enough,
 * saveEdits() saves an army edit not saved yet, ask() puts the question to the player and resolves to 'tray', 'quit'
 * or nothing (canceled), keep(pick) saves that answer, and warn(message) shows the player a message. Returns
 * answer(reply), where reply(word) tells the window.
 */
export function createClosing({ choice, waitForChoice, saveEdits, ask, keep, warn }) {
  let asking = false;
  const close = async (reply) => {
    await saveEdits();
    reply(CLOSE_TALK.close);
  };
  return async function answer(reply) {
    // (the window asks again when the button is pressed again: the question is already on the page)
    if (asking) return reply(CLOSE_TALK.asking);
    const known = choice() != null;
    if (known && choice() !== 'ask') return close(reply);
    // told at once, before anything is waited for: the window stops its clock
    reply(CLOSE_TALK.asking);
    asking = true;
    try {
      // (pressed before the page had its state: it is waited for. One that never comes closes the window, and the
      // tracker follows its saved setting.)
      if (!known) await waitForChoice();
      if (choice() !== 'ask') return await close(reply);
      const pick = await ask();
      if (!pick) return reply(CLOSE_TALK.stay);
      try {
        await keep(pick);
      } catch {
        // Quit that could not be saved: the tracker would stay in the tray, so the window stays and says so. Keeping it
        // in the tray is what happens anyway: the window closes.
        if (pick === 'quit') {
          warn(QUIT_NOT_SAVED);
          return reply(CLOSE_TALK.stay);
        }
      }
      return await close(reply);
    } finally {
      asking = false;
    }
  };
}

const STATE_WAIT = 10000; // ms the page waits for its state when the close button is pressed before it came
const sleep = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

const askWhatClosingDoes = () => showDialog({
  title: 'Close the tracker?',
  message: 'The tracker can keep running in the tray, so notifications still arrive, or it can quit.\n\n'
    + 'Your answer is kept. You can change it in ⚙ Settings.',
  buttons: [{ label: 'Cancel', value: null }, { label: CLOSE_CHOICES.quit, value: 'quit' },
    { label: CLOSE_CHOICES.tray, value: 'tray', primary: true }],
});

/** Answers the window's "close?" (only in the exe's window, where the page runs in WebView2). */
export function bindClosing() {
  const webview = window.chrome?.webview;
  if (!webview) return;
  const answer = createClosing({
    choice: () => state?.closeWindow,
    waitForChoice: async () => {
      for (let waited = 0; state?.closeWindow == null && waited < STATE_WAIT; waited += 100) await sleep(100);
    },
    saveEdits: () => armyDraft.flush(),
    ask: askWhatClosingDoes,
    warn: (message) => alertDialog(message, { title: 'The tracker did not quit' }),
    keep: async (pick) => {
      await post('/api/settings', { closeWindow: pick });
      if (state) state.closeWindow = pick;
    },
  });
  webview.addEventListener('message', (e) => {
    if (e.data === CLOSE_TALK.ask) answer((word) => webview.postMessage(word));
  });
}
