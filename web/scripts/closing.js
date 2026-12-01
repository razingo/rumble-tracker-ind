// The window's close button, in RumbleTracker.exe. The window (desktop/window.ps1) asks the page before it closes, and
// the page answers "close", or "stay" when the question below was canceled. With "Ask me", it first asks whether to
// keep running in the tray or quit, and saves the answer, which the server then follows (server/main.mjs). An army
// edit not saved yet is saved before the window closes.
// The window waits only a moment for an answer (desktop/talk.cjs has the words and the wait), so the page answers
// from what it already holds: what closing does is in its state, and nothing is asked of the tracker first.
import { armyDraft } from './army-draft.js';
import { post, state } from './core.js';
import { showDialog } from './dialogs.js';
import { CLOSE_CHOICES, CLOSE_TALK } from './lib/constants.js';

/**
 * What answers the window's question. Handed in: choice() gives what closing does ('ask', 'tray', 'quit', or nothing
 * when it is not known), saveEdits() saves an army edit not saved yet, ask() puts the question to the player and
 * resolves to 'tray', 'quit' or nothing (canceled), keep(pick) saves that answer. Returns answer(reply), where
 * reply(word) tells the window.
 */
export function createClosing({ choice, saveEdits, ask, keep }) {
  let asking = false;
  const close = async (reply) => {
    await saveEdits();
    reply(CLOSE_TALK.close);
  };
  return async function answer(reply) {
    // (the window asks again when the button is pressed again: the question is already on the page)
    if (asking) return reply(CLOSE_TALK.asking);
    if (choice() !== 'ask') return close(reply);
    // told at once, before anything is waited for: the window stops its clock
    reply(CLOSE_TALK.asking);
    asking = true;
    try {
      const pick = await ask();
      if (!pick) return reply(CLOSE_TALK.stay);
      await keep(pick);
      await close(reply);
    } catch {
      await close(reply); // (the answer could not be saved: the window closes, and the tracker stays in the tray)
    } finally {
      asking = false;
    }
  };
}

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
    saveEdits: () => armyDraft.flush(),
    ask: askWhatClosingDoes,
    keep: async (pick) => {
      await post('/api/settings', { closeWindow: pick });
      if (state) state.closeWindow = pick;
    },
  });
  webview.addEventListener('message', (e) => {
    if (e.data === CLOSE_TALK.ask) answer((word) => webview.postMessage(word));
  });
}
