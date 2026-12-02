// The page's own message and question dialogs (web/scripts/dialogs.js), in place of the browser's alert and confirm.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakePage, until } from './helpers.mjs';

const window = await fakePage('<!doctype html><body><dialog id="messageDialog"></dialog></body>');
const { showDialog, confirmDialog, alertDialog } = await import('../web/scripts/dialogs.js');
const dlg = window.document.querySelector('#messageDialog');
const press = (label) => [...dlg.querySelectorAll('button')].find((b) => b.textContent === label).click();

test('a confirmation resolves to true for OK and false for Cancel, and shows its paragraphs', async () => {
  const yes = confirmDialog('Delete it?\n\nThis can\'t be undone.', { title: 'Delete', ok: 'Delete', danger: true });
  await until(() => dlg.open);
  assert.equal(dlg.querySelectorAll('.message-body p').length, 2);
  assert.match(dlg.querySelector('h2').textContent, /Delete/);
  assert.ok(dlg.querySelector('button.button.danger'), 'the primary button warns when it destroys');
  dlg.querySelector('button.button').form.dispatchEvent(new window.Event('submit', { cancelable: true }));
  dlg.close('1');
  assert.equal(await yes, true);
  const no = confirmDialog('Sure?');
  await until(() => dlg.open);
  dlg.close('0');
  assert.equal(await no, false);
});

test("closing a dialog with Esc gives the first button's value, and text in a message is never taken as markup", async () => {
  const shown = showDialog({ message: '<b>bold</b>', buttons: [{ label: 'One', value: 1 }, { label: 'Two', value: 2 }] });
  await until(() => dlg.open);
  assert.equal(dlg.querySelector('.message-body b'), null);
  assert.match(dlg.querySelector('.message-body').textContent, /<b>bold<\/b>/);
  dlg.returnValue = '';
  dlg.close();
  assert.equal(await shown, 1, 'Cancel goes first, so Esc cancels');
});

test('dialogs come one at a time, in the order they were asked for', async () => {
  const order = [];
  const first = alertDialog('First').then(() => order.push('first'));
  const second = alertDialog('Second').then(() => order.push('second'));
  await until(() => dlg.open);
  assert.match(dlg.textContent, /First/);
  assert.doesNotMatch(dlg.textContent, /Second/, 'the second waits');
  dlg.close('0');
  await first;
  await until(() => dlg.open && /Second/.test(dlg.textContent));
  dlg.close('0');
  await second;
  assert.deepEqual(order, ['first', 'second']);
});

test('a dialog is named by its heading, and a dangerous question opens on Cancel, not on the button that does it', async () => {
  const yes = confirmDialog('Quit?', { title: 'Quit the tracker?', ok: 'Quit', danger: true });
  await until(() => dlg.open);
  const heading = dlg.querySelector('h2');
  assert.equal(dlg.getAttribute('aria-labelledby'), heading.id);
  assert.equal(window.document.activeElement.textContent, 'Cancel');
  dlg.close('0');
  assert.equal(await yes, false);

  const plain = confirmDialog('Keep going?', { ok: 'Go' });
  await until(() => dlg.open);
  assert.equal(dlg.getAttribute('aria-labelledby'), null, 'with no heading the label of the page stays');
  assert.equal(window.document.activeElement.textContent, 'Go', 'an ordinary question opens on its main button');
  dlg.close('1');
  await plain;
});
