// The Army tab (web/scripts/army.js), drawn in a page with the tracker stood in for: Save writes over the army being
// edited, Save as copy makes a new one, a name and a tag typed but not confirmed are kept, a failed save says so, and
// the lists mark the minis already on the board.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { fakePage, RULES, until } from './helpers.mjs';

const window = await fakePage(`<!doctype html><body><div id="tab-army"></div><dialog id="messageDialog"></dialog></body>`);
window.HTMLDialogElement.prototype.showModal = function show() { this.open = true; };
window.HTMLDialogElement.prototype.close = function close() { this.open = false; };
const saved = [];
let refuse = false;
globalThis.fetch = async (url, options) => {
  if (options?.method === 'POST' && String(url) === '/api/armies/save') {
    if (refuse) return new Response(JSON.stringify({ error: 'The Armory is full.' }), { status: 400 });
    saved.push(JSON.parse(options.body).army);
  }
  return new Response(JSON.stringify({ ok: true, unchanged: true, rev: 1 }), { headers: { 'content-type': 'application/json' } });
};
// (the page closes after the tests, with its timers; the tracker stays stood in for, as a save of the army being
// edited may still be waiting to go)
after(() => window.close());

const { setTables, setState, ui } = await import('../web/scripts/core.js');
const { renderArmy, bindArmy } = await import('../web/scripts/army.js');
const { builder } = await import('../web/scripts/army-draft.js');
const mini = (slug, category) => ({ slug, name: slug, category, cost: 3, family: 'Horde', role: 'Melee', art: `${slug}.png`,
  traits: [], talents: [], stats: {} });
setTables({ ...RULES, armySlots: { ...RULES.armySlots, tiers: RULES.armySlots.tiers.map((t, i) => ({ ...t, name: `T${i}` })) } },
  { minis: [mini('thrall', 'Leader'), mini('grunt', 'Unit'), mini('ogre', 'Unit')] });
const unit = (id, slug) => ({ id, slug, rarity: 1, level: 5, xpLevel: 2, xp: 0, xpNeeded: 20, stars: 1, talents: 0, talentPicks: [] });
const army = { id: 'a1', name: 'Raid', leader: 'thrall', minis: ['grunt', null, null, null, null, null], talents: {}, tags: [],
  description: '' };
setState({ account: 'acc', rev: 1, units: [unit('u1', 'thrall'), unit('u2', 'grunt'), unit('u3', 'ogre')], currencies: [],
  savedArmies: [army], draft: army, armyTags: [] });
ui.tab = 'army';
bindArmy();
const doc = window.document;
const click = (el) => el.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
const action = (name) => doc.querySelector(`[data-army-action="${name}"]`);

test('an empty board draws while the account owns a mini the game data doesn\'t know yet', () => {
  const draft = { ...army, id: null, leader: null, minis: [null, null, null, null, null, null] };
  // (u9: a mini a patch added, that the game data doesn't name yet)
  setState({ account: 'acc2', rev: 1, units: [unit('u1', 'thrall'), unit('u9', null)], currencies: [], savedArmies: [],
    draft, armyTags: [] });
  renderArmy();
  assert.match(doc.querySelector('.army-title').textContent, /New army/);
  setState({ account: 'acc', rev: 1, units: [unit('u1', 'thrall'), unit('u2', 'grunt'), unit('u3', 'ogre')], currencies: [],
    savedArmies: [army], draft: army, armyTags: [] });
});

test('the lists mark the minis already on the board', () => {
  renderArmy();
  const card = (slug) => doc.querySelector(`.pool-card[data-pool-slug="${slug}"]`);
  assert.ok(card('grunt').classList.contains('used'));
  assert.ok(!card('ogre').classList.contains('used'));
});

test('Save writes over the army being edited, with a name and a tag typed but not confirmed', async () => {
  renderArmy();
  doc.querySelector('#armyName').value = 'Molten Core';
  doc.querySelector('#armyTagInput').value = 'raid';
  click(action('save'));
  await until(() => saved.length === 1);
  assert.deepEqual([saved[0].id, saved[0].name, saved[0].tags], ['a1', 'Molten Core', ['raid']]);
});

test('Save as copy makes another army and goes on with it', async () => {
  renderArmy();
  click(action('saveas'));
  await until(() => saved.length === 2);
  assert.notEqual(saved[1].id, 'a1');
  // (once the tracker has answered, the copy is the one being edited)
  await until(() => builder.draft.id === saved[1].id);
  assert.deepEqual(saved[1].minis, army.minis);
});

test('a save the tracker refuses says so, and why', async () => {
  refuse = true;
  renderArmy();
  click(action('save'));
  const dialog = doc.querySelector('#messageDialog');
  await until(() => dialog.open);
  assert.match(dialog.textContent, /Not saved[\s\S]*The Armory is full\./);
  refuse = false;
});
