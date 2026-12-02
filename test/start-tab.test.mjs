// The tab the page starts on (web/scripts/core.js): the address's #tab, else the last one kept, when the page has it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakePage } from './helpers.mjs';

const html = '<!doctype html><body><button data-tab="collection"></button><button data-tab="army"></button></body>';

/** The tab a page starts on, with `kept` in its storage and `hash` in its address. */
async function startsOn(kept, hash, t) {
  const window = await fakePage(html, `http://localhost:8765/${hash}`);
  if (kept !== undefined) window.localStorage.setItem('tab', JSON.stringify(kept));
  const { ui } = await import(`../web/scripts/core.js?${t}`);
  return ui.tab;
}

test('the page starts on the tab in the address, else the last one, and on Collection when neither is a tab', async () => {
  assert.equal(await startsOn('army', '', 'a'), 'army');
  assert.equal(await startsOn('army', '#collection', 'b'), 'collection', 'the address first');
  assert.equal(await startsOn('army', '#nonsense', 'c'), 'army', 'an address that is no tab is passed over');
  assert.equal(await startsOn('renamed-tab', '', 'd'), 'collection', 'a kept tab the page no longer has');
  assert.equal(await startsOn(undefined, '', 'e'), 'collection');
});
