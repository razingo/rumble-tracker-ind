// Closing the exe's window: the page's part of its talk with the window (web/scripts/closing.js), with the window
// stood in for, and the words of that talk, which are written once (desktop/talk.cjs) for the window program, the
// launcher and the page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import talk from '../desktop/talk.cjs';
import { createClosing } from '../web/scripts/closing.js';
import { CLOSE_TALK, CLOSE_CHOICES } from '../web/scripts/lib/constants.js';
import { liveState } from '../server/state.mjs';
import { fakePage, until, mockFetch } from './helpers.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * A page whose close button was pressed. `did` is what happened, in order; the window hears what is in `heard`. With
 * `held`, saving the army edit waits until the test calls `save()`.
 */
function page({ choice, pick, keepFails = false, held = false, later } = {}) {
  const did = [], heard = [];
  const answers = [];
  let save = () => {};
  const saved = held ? new Promise((done) => { save = done; }) : null;
  const closing = createClosing({
    choice: () => choice,
    // (the page's state comes: with `later`, what closing does is then known)
    waitForChoice: async () => {
      did.push('waited for the state');
      if (later !== undefined) choice = later;
    },
    warn: (message) => did.push(`warned: ${message}`),
    saveEdits: async () => {
      did.push('edits saving');
      await saved;
      did.push('edits saved');
    },
    ask: () => { did.push('asked'); return new Promise((answer) => { answers.push(answer); if (pick !== undefined) answer(pick); }); },
    keep: async (what) => { did.push(`keep ${what}`); if (keepFails) throw new Error('The tracker does not answer.'); },
  });
  const press = () => closing((word) => { heard.push(word); did.push(`said ${word}`); });
  return { did, heard, press, answers, save: () => save() };
}

test('the words of the talk are written once, and the page\'s are held equal to them', () => {
  assert.deepEqual(CLOSE_TALK, talk.PAGE);
  assert.deepEqual(JSON.parse(talk.talkForScripts()), { page: talk.PAGE, window: talk.WINDOW, closeWait: talk.CLOSE_WAIT });
  assert.equal(talk.CLOSE_WAIT, 1500);
  for (const words of [talk.PAGE, talk.WINDOW]) {
    assert.equal(new Set(Object.values(words)).size, Object.keys(words).length, 'no word means two things');
  }
  // a line that starts like another must not be taken for it: the longer one is looked for first
  assert.ok(talk.WINDOW.noWebviewClosed.startsWith(talk.WINDOW.noWebview));
  // the window program and the launcher's part write none of the words out: they read them
  // (what a line says in a comment is no code: a line's own comment and one at its end are left out)
  const code = (file, comment) => readFileSync(path.join(ROOT, ...file), 'utf8').split(/\r?\n/)
    .map((line) => line.replace(comment, '')).filter((line) => line.trim());
  const script = code(['desktop', 'window.ps1'], /(^|\s)#\s.*$/);
  // (the name of an event of Node's, as child.on('close'), is no word of the talk)
  const part = code(['desktop', 'launcher', 'window.cjs'], /(^|\s)\/\/\s.*$/).map((line) => line.replace(/\.on\('\w+'/g, '.on('));
  for (const word of [...Object.values(talk.PAGE), ...Object.values(talk.WINDOW)]) {
    const quoted = new RegExp(`['"]${word.replace(/[?]/g, '\\?')}['"\\\\ ]`);
    assert.deepEqual(script.filter((line) => quoted.test(line)), [], `window.ps1 does not spell out "${word}"`);
    assert.deepEqual(part.filter((line) => quoted.test(line)), [], `window.cjs does not spell out "${word}"`);
  }
});

test('with the tracker kept in the tray, or quit, the window closes once an army edit is saved', async () => {
  for (const choice of ['tray', 'quit']) {
    const p = page({ choice, held: true });
    const pressed = p.press();
    await Promise.resolve();
    assert.deepEqual(p.heard, [], 'nothing is said before the edit is safe');
    p.save();
    await pressed;
    assert.deepEqual(p.did, ['edits saving', 'edits saved', 'said close'], choice);
  }
});

test('pressed before the page has its state: the page waits for it, then does as usual', async () => {
  const asks = page({ choice: undefined, later: 'ask', pick: 'tray' });
  await asks.press();
  assert.deepEqual(asks.did, ['said asking', 'waited for the state', 'asked', 'keep tray', 'edits saving', 'edits saved',
    'said close'], 'the window is told at once, so it waits');
  // a state that never comes: the window closes, and the tracker follows its saved setting
  const unknown = page({ choice: undefined });
  await unknown.press();
  assert.deepEqual(unknown.heard, ['asking', 'close']);
  assert.ok(!unknown.did.includes('asked'));
});

test('with "Ask me", the window is told at once that the page is asking, and then what was picked is kept', async () => {
  const p = page({ choice: 'ask' });
  const pressed = p.press();
  assert.deepEqual(p.did, ['said asking', 'asked'], 'told before anything is waited for, so the window stops its clock');
  // the close button pressed again while the question is up: still asking, and no second question
  await p.press();
  assert.deepEqual(p.heard, ['asking', 'asking']);
  assert.equal(p.did.filter((x) => x === 'asked').length, 1);
  p.answers[0]('quit');
  await pressed;
  assert.deepEqual(p.did.slice(3), ['keep quit', 'edits saving', 'edits saved', 'said close']);
  assert.ok(Object.hasOwn(CLOSE_CHOICES, 'quit') && Object.hasOwn(CLOSE_CHOICES, 'tray'));
  // the question can be put again afterwards
  const again = page({ choice: 'ask', pick: 'tray' });
  await again.press();
  await again.press();
  assert.equal(again.did.filter((x) => x === 'asked').length, 2);
  assert.deepEqual(again.heard, ['asking', 'close', 'asking', 'close']);
});

test('canceling the question keeps the window, and so does a Quit that can\'t be saved', async () => {
  const canceled = page({ choice: 'ask', pick: null });
  await canceled.press();
  assert.deepEqual(canceled.did, ['said asking', 'asked', 'said stay'], 'nothing is kept and nothing closes');
  const failing = page({ choice: 'ask', pick: 'quit', keepFails: true });
  await failing.press();
  assert.deepEqual(failing.did, ['said asking', 'asked', 'keep quit', 'warned: Your choice could not be saved, so the '
    + 'tracker did not quit. Close the window to try again, or use Quit the tracker in the tray menu.', 'said stay'],
  'the tracker would not quit: the window stays, and says why');
  // keeping it in the tray that can't be saved: the window closes, and the tracker stays in the tray, as picked
  const tray = page({ choice: 'ask', pick: 'tray', keepFails: true });
  await tray.press();
  assert.deepEqual(tray.did.slice(-4), ['keep tray', 'edits saving', 'edits saved', 'said close']);
});

test('the state the page holds says what closing does, in the exe; run from source there is nothing to close', () => {
  const ctx = (standalone, closeWindow) => ({ standalone, user: { appSettings: { closeWindow } }, scan: {}, game: { running: () => null },
    errorLog: { list: () => [] }, appUpdate: { view: () => null }, official: false });
  assert.equal(liveState(ctx(true, 'quit')).closeWindow, 'quit');
  assert.equal(liveState(ctx(false, 'quit')).closeWindow, null, 'from source there is no window of the tracker\'s to close');
});

test('in the window, the page answers "close?" without asking the tracker anything', async (t) => {
  const window = await fakePage();
  const heard = [];
  let listener = null;
  window.chrome = { webview: { addEventListener: (type, fn) => { listener = fn; }, postMessage: (word) => heard.push(word) } };
  // (the window waits only a moment: a question to the tracker could make it close without the answer)
  const asked = mockFetch(() => { throw new Error('the tracker was asked'); }, t);
  const { bindClosing } = await import('../web/scripts/closing.js');
  const { setState } = await import('../web/scripts/core.js');
  bindClosing();
  for (const closeWindow of ['tray', 'quit']) {
    heard.length = 0;
    setState({ closeWindow });
    listener({ data: CLOSE_TALK.ask });
    await until(() => heard.length);
    assert.deepEqual(heard, [CLOSE_TALK.close], closeWindow);
  }
  assert.deepEqual(asked, []);
});
