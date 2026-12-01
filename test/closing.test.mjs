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
import { fakePage, until } from './helpers.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * A page whose close button was pressed. `did` is what happened, in order; the window hears what is in `heard`. With
 * `held`, saving the army edit waits until the test calls `save()`.
 */
function page({ choice, pick, keepFails = false, held = false } = {}) {
  const did = [], heard = [];
  const answers = [];
  let save = () => {};
  const saved = held ? new Promise((done) => { save = done; }) : null;
  const closing = createClosing({
    choice: () => choice,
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
  const part = code(['desktop', 'launcher', 'window.cjs'], /(^|\s)\/\/\s.*$/);
  for (const word of [...Object.values(talk.PAGE), ...Object.values(talk.WINDOW)]) {
    const quoted = new RegExp(`['"]${word.replace(/[?]/g, '\\?')}['"\\\\ ]`);
    assert.deepEqual(script.filter((line) => quoted.test(line)), [], `window.ps1 does not spell out "${word}"`);
    assert.deepEqual(part.filter((line) => quoted.test(line)), [], `window.cjs does not spell out "${word}"`);
  }
  assert.match(readFileSync(path.join(ROOT, 'desktop', 'window.ps1'), 'utf8'), /if \(-not \$env:RT_TALK\) \{ throw /);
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
  // what closing does is not known (the page has no state yet): the window closes, and the tracker follows its setting
  const unknown = page({ choice: undefined });
  await unknown.press();
  assert.deepEqual(unknown.heard, ['close']);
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

test('canceling the question keeps the window, and an answer that can\'t be saved still closes it', async () => {
  const canceled = page({ choice: 'ask', pick: null });
  await canceled.press();
  assert.deepEqual(canceled.did, ['said asking', 'asked', 'said stay'], 'nothing is kept and nothing closes');
  const failing = page({ choice: 'ask', pick: 'quit', keepFails: true });
  await failing.press();
  assert.deepEqual(failing.did, ['said asking', 'asked', 'keep quit', 'edits saving', 'edits saved', 'said close'],
    'the window closes; the tracker then does what its setting says, which is still "Ask me": it stays in the tray');
});

test('the state the page holds says what closing does, in the exe; run from source there is nothing to close', () => {
  const ctx = (standalone, closeWindow) => ({ standalone, user: { appSettings: { closeWindow } }, scan: {}, game: { running: () => null },
    errorLog: { list: () => [] }, appUpdate: { view: () => null }, official: false });
  assert.equal(liveState(ctx(true, 'quit')).closeWindow, 'quit');
  assert.equal(liveState(ctx(false, 'quit')).closeWindow, null, 'from source there is no window of the tracker\'s to close');
});

test('in the window, the page answers "close?" without asking the tracker anything', async () => {
  const window = await fakePage();
  const heard = [];
  let listener = null;
  window.chrome = { webview: { addEventListener: (type, fn) => { listener = fn; }, postMessage: (word) => heard.push(word) } };
  const realFetch = globalThis.fetch, asked = [];
  // (the window waits only a moment: a question to the tracker could make it close without the answer)
  globalThis.fetch = async (url) => { asked.push(String(url)); throw new Error('the tracker was asked'); };
  try {
    const { bindClosing } = await import('../web/scripts/closing.js');
    const { setState } = await import('../web/scripts/core.js');
    bindClosing();
    for (const closeWindow of ['tray', 'quit']) {
      heard.length = 0;
      setState({ closeWindow });
      listener({ data: CLOSE_TALK.ask });
      assert.ok(await until(() => heard.length), closeWindow);
      assert.deepEqual(heard, [CLOSE_TALK.close], closeWindow);
    }
    assert.deepEqual(asked, []);
  } finally {
    globalThis.fetch = realFetch;
  }
});
