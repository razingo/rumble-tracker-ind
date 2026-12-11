// The game data banner (web/scripts/update.js): game data with no game build, and a failed read while the data is not
// old, are each said, in their own words.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakePage } from './helpers.mjs';

const window = await fakePage('<!doctype html><body><div id="dataBanner" hidden></div></body>');
const { setState } = await import('../web/scripts/core.js');
const { renderDataBanner } = await import('../web/scripts/update.js');
const banner = window.document.querySelector('#dataBanner');
const shown = (dataStatus) => {
  setState({ dataStatus });
  renderDataBanner();
  return banner.hidden ? null : banner.textContent.replace(/\s+/g, ' ').trim();
};

test('game data with no game build says so, with what the tracker does about it', () => {
  assert.equal(shown({ stale: true, dataBuild: null, gameBuild: '16.1.2.119766', canRead: true }),
    'The game data has no version. The tracker\'s game data does not say which game version it was read from, so new '
    + 'minis, events or shop offers may be missing or unnamed. The tracker reads the new game data from your game install '
    + 'shortly. Your own progress is read from the game as usual.');
});

test('a failed read is said while the data is not old', () => {
  assert.equal(shown({ stale: false, dataBuild: '16.1.2.119766', gameBuild: '16.1.2.119766', readError: 'broken' }),
    'Reading the game data did not work. The tracker tries again in about an hour and a half. If it keeps failing, a newer '
    + 'version of the tracker may be able to read it, and Report a problem has the details.');
  assert.equal(shown({ stale: false, dataBuild: '16.1.2.119766', gameBuild: '16.1.2.119766' }), null);
});
