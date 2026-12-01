// The PvP tab (web/scripts/pvp.js), in a page: a past season's row works from the keyboard as a button does.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { fakePage } from './helpers.mjs';

const window = await fakePage(`<!doctype html><body><div id="tab-pvp"><table><tbody>
  <tr class="pvp-past-row" data-pvp-past="s26" role="button" tabindex="0"><td>Season 26</td></tr>
  <tr><td><input type="text"></td></tr></tbody></table></div></body>`);
const { bindPvp } = await import('../web/scripts/pvp.js');
bindPvp();

test('Enter or Space on a past season\'s row clicks it, as on a button; other keys, and the keys in a field, do not', () => {
  const doc = window.document;
  const row = doc.querySelector('tr[data-pvp-past]'), field = doc.querySelector('input');
  const clicks = [];
  doc.querySelector('#tab-pvp').addEventListener('click', (e) => clicks.push(e.target), { capture: true });
  const press = (el, key) => {
    const e = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    el.dispatchEvent(e);
    return e.defaultPrevented;
  };
  assert.equal(press(row, 'Enter'), true, 'the key does nothing else (Space would scroll the page)');
  assert.equal(press(row, ' '), true);
  assert.deepEqual(clicks, [row, row]);
  press(row, 'a');
  press(field, 'Enter');
  press(field, ' ');
  assert.equal(clicks.length, 2);
});

// the page this file made is closed with it, so no timers or listeners outlive it
after(() => window.close());
