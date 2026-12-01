// How the page writes a reward, the same on every tab (web/scripts/lib/reward-text.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { amountMark, rewardLine, underPicture } from '../web/scripts/lib/reward-text.js';

test('a reward in a line of text: its name, then how many, and nothing for one', () => {
  assert.equal(rewardLine({ label: 'Coins', amount: 500 }), 'Coins ×500');
  assert.equal(rewardLine({ label: 'Coins', amount: 500 }, 600), 'Coins ×600', 'with the account\'s coin bonus');
  assert.equal(rewardLine({ label: 'Rare Core', amount: 1 }), 'Rare Core');
  assert.equal(rewardLine({ label: 'Footmen', mini: 'footmen' }), 'Footmen');
  assert.equal(rewardLine({ label: 'Footmen', mini: 'footmen', amount: 2 }), 'Footmen ×2');
  assert.equal(rewardLine({ label: 'Modest Star Point Tome', kind: 'tome' }), 'Modest Star Point Tome');
  assert.equal(amountMark(12000), '×12,000');
});

test('under a reward\'s picture: how many, a choice, or the name of what has no count', () => {
  assert.equal(underPicture({ label: 'Coins', amount: 500 }), '×500');
  assert.equal(underPicture({ label: 'Rare Core', amount: 1 }), '');
  assert.equal(underPicture({ label: 'Modest Star Point Tome', kind: 'tome' }), '');
  assert.equal(underPicture({ label: 'Footmen', mini: 'footmen', amount: 3 }), '×3');
  assert.equal(underPicture({ label: 'Troop Choice', kind: 'choice', choices: 3 }), 'Pick 1 of 3');
  assert.equal(underPicture({ label: 'Arthas avatar', kind: 'avatar' }), 'Arthas avatar');
});
