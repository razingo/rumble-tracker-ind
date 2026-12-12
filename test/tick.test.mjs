// The page's half-minute tick (web/scripts/tick.js): countdowns and "ago" times change in place, without drawing the
// tab again, and the tick says when something has run out so the tab is drawn once to move it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakePage } from './helpers.mjs';

const window = await fakePage();
const { document } = window;
const { tickPage, countdown } = await import('../web/scripts/tick.js');
const { setTimeLocale } = await import('../web/scripts/lib/format.js');
setTimeLocale('en-US');

const now = Date.UTC(2026, 10, 19, 12);
const page = (html) => { document.body.innerHTML = `<main id="p">${html}</main>`; return document.getElementById('p'); };

test('a countdown is written with its time, and an "ago" with the time it counts from', () => {
  const html = countdown(now + 2 * 3_600_000 + 5 * 60_000, now);
  assert.match(html, /^<span data-until="\d+">2h 5m<\/span>$/);
});

test('the tick changes the words of countdowns and "ago" times in place, leaving the other elements as they were', () => {
  const root = page(`<img id="pic" src="x.png"><p>Ends in ${countdown(now + 3_600_000, now)}</p>
    <p>last read <span data-ago="${new Date(now - 60_000).toISOString()}">1 minute ago</span></p>`);
  const pic = root.querySelector('#pic');
  const ended = tickPage(root, now + 30_000);
  assert.equal(ended, false);
  assert.equal(root.querySelector('[data-until]').textContent, '1h 0m', '59 min 30 s left, rounded up');
  assert.equal(root.querySelector('[data-ago]').textContent, '2 minutes ago', '90 seconds is rounded to 2 minutes');
  assert.equal(root.querySelector('#pic'), pic, 'the picture is not made again');
});

test('the tick reports a countdown that has run out, and an under-a-minute countdown reads "under 1 min", not "0m"', () => {
  const root = page(`<p>Ends in ${countdown(now + 40_000, now)}</p>`);
  assert.equal(tickPage(root, now + 10_000), false);
  assert.equal(root.querySelector('[data-until]').textContent, 'under 1 min');
  assert.equal(tickPage(root, now + 40_000), true, 'it has ended: the tab is drawn again to move it');
});
