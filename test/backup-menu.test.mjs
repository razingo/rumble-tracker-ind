// The Backup menu (web/scripts/backup.js) from the keyboard, and the dialog after a restore: closing it with Esc
// changes nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { realPage, RULES, ACC, until, mockFetch, click } from './helpers.mjs';
import { localDay, shortDay } from '../web/scripts/lib/format.js';
import { DAY } from '../web/scripts/lib/constants.js';

const window = await realPage('');
const doc = window.document;
const state = { rev: 1, account: ACC, accounts: [{ id: ACC, label: 'Main', name: '', units: 1 }], units: [], currencies: [],
  plans: {}, armies: [], armyTags: [], changes: [], activeEvents: [], problems: 0, update: {}, appVersion: '1.0.0', gameRunning: false,
  lastScan: null, lastError: null, dataStatus: { dataVersion: 'd1' }, standalone: false };
const posted = [];
let backups = []; // the automatic ones, newest first
mockFetch((url, options) => {
  if (options?.method === 'POST') posted.push(url);
  if (url.startsWith('/api/restore')) return { restored: ['names'], labels: { names: 'Names' } };
  if (url.startsWith('/api/backups')) return { backups };
  if (url.startsWith('/api/state')) return state;
  return {};
}, false);
const { setTables } = await import('../web/scripts/core.js');
const { bindBackupMenu } = await import('../web/scripts/backup.js');
setTables(RULES, { minis: [] });
bindBackupMenu();
const key = (el, k) => el.dispatchEvent(new window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));

test('Esc closes the Backup menu and gives the focus back to its button', () => {
  const button = doc.querySelector('#backupButton'), menu = doc.querySelector('#backupMenu');
  click(button);
  assert.equal(menu.hidden, false);
  assert.equal(button.getAttribute('aria-expanded'), 'true');
  doc.querySelector('#backupImport').focus();
  key(doc.querySelector('#backupImport'), 'Escape');
  assert.equal(menu.hidden, true);
  assert.equal(doc.activeElement, button);
  assert.equal(button.getAttribute('aria-expanded'), 'false');
});

test('moving the focus out of the open menu closes it', () => {
  const menu = doc.querySelector('#backupMenu');
  click(doc.querySelector('#backupButton'));
  const outside = doc.querySelector('#quitButton');
  doc.querySelector('#backupImport').dispatchEvent(new window.FocusEvent('focusout', { bubbles: true, relatedTarget: outside }));
  assert.equal(menu.hidden, true);
});

test('Esc on the dialog after a restore is OK: it does not undo the restore', async () => {
  const input = doc.querySelector('#backupFile');
  const file = { text: async () => JSON.stringify({ created: '2026-01-01T00:00:00Z' }) };
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  input.dispatchEvent(new window.Event('change', { bubbles: true }));
  const dlg = doc.querySelector('#messageDialog');
  await until(() => dlg.open && /Restore this backup/.test(dlg.textContent));
  const labels = [...dlg.querySelectorAll('button')].map((b) => b.textContent);
  dlg.close(String(labels.indexOf('Restore')));
  await until(() => dlg.open && /Backup restored/.test(dlg.textContent));
  assert.deepEqual([...dlg.querySelectorAll('button')].map((b) => b.textContent), ['OK', 'Undo restore']);
  dlg.returnValue = '';
  dlg.close();
  await until(() => !dlg.open);
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); // (turns for an undo, were there one)
  assert.deepEqual(posted, ['/api/restore'], 'nothing was undone');
});

test('the newest backup is Today\'s, also when a flight west made its day begin again', async () => {
  const day = (n) => localDay(new Date().setHours(12, 0, 0, 0) + n * DAY);
  const shown = async (...days) => {
    backups = days.map((n) => ({ day: day(n), created: new Date().toISOString(), size: 1 }));
    const menu = doc.querySelector('#backupMenu');
    if (!menu.hidden) click(doc.querySelector('#backupButton'));
    doc.querySelector('#backupList').innerHTML = '';
    click(doc.querySelector('#backupButton'));
    await until(() => doc.querySelectorAll('[data-backup-day]').length === days.length);
    return [...doc.querySelectorAll('[data-backup-day]')].map((b) => [b.querySelector('span').textContent, b.dataset.backupLabel]);
  };
  const named = (n) => [shortDay(`${day(n)}T12:00:00`), shortDay(`${day(n)}T12:00:00`)];
  assert.deepEqual(await shown(0, -1), [['Today', 'today'], named(-1)]);
  assert.deepEqual(await shown(1, 0, -1), [['Today', 'today'], named(0), named(-1)]);
  assert.deepEqual(await shown(400, 0), [named(400), ['Today', 'today']], 'a clock that was wrong once');
  assert.deepEqual(await shown(-1), [named(-1)], 'none written today');
});
