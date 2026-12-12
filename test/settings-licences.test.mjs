// The Licences link in Settings (web/scripts/settings.js): it shows the licence texts the tracker sends, in the window.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakePage, until, mockFetch, click } from './helpers.mjs';

const window = await fakePage('<!doctype html><body><button id="settingsButton"></button><dialog id="settingsDialog"></dialog></body>');
const { setState } = await import('../web/scripts/core.js');
const { bindSettings } = await import('../web/scripts/settings.js');
bindSettings();
setState({ accounts: [] });
const dlg = window.document.querySelector('#settingsDialog');
const asked = mockFetch((url) => {
  if (url.endsWith('/api/licences')) {
    return { files: [{ name: 'NOTICE.md', text: '# Notices <b>x</b>' },
      { name: 'THIRD-PARTY-NOTICES/Node.js-LICENSE.txt', text: 'MIT text' }] };
  }
  if (url.endsWith('/api/notifications')) return { settings: { enabled: true, types: {}, quiet: { on: false, from: '22:00', to: '07:00' } },
    types: [], log: [], pending: 0, playing: false, away: null };
  return {};
});

test('Settings has a Licences link that shows each licence text in the window, as plain text', async () => {
  click(window.document.querySelector('#settingsButton'));
  const link = await until(() => dlg.querySelector('[data-open-licences]'));
  click(link);
  const box = await until(() => window.document.querySelector('#licencesDialog[open]'));
  await until(() => box.querySelector('pre'));
  assert.ok(asked.some((r) => r.url.endsWith('/api/licences')));
  assert.deepEqual([...box.querySelectorAll('summary')].map((s) => s.textContent),
    ['NOTICE.md', 'THIRD-PARTY-NOTICES/Node.js-LICENSE.txt']);
  assert.equal(box.querySelector('pre').textContent, '# Notices <b>x</b>', 'shown as text, not as markup');
  assert.equal(box.querySelector('pre b'), null);
});
