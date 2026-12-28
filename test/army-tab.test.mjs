// The Army tab (web/scripts/army.js), drawn in a page with the tracker stood in for: Save writes over the army being
// edited, Save as copy makes a new one, a name and a tag typed but not confirmed are kept, a failed save says so, and
// the lists mark the minis already on the board.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakePage, RULES, until, mockFetch, click } from './helpers.mjs';

const window = await fakePage(`<!doctype html><body><div id="tab-army"></div><dialog id="messageDialog"></dialog></body>`);
const saved = [];
let refuse = false;
mockFetch((url, options) => {
  if (options?.method === 'POST' && url === '/api/armies/save') {
    if (refuse) return new Response(JSON.stringify({ error: 'The Armory is full.' }), { status: 400 });
    saved.push(JSON.parse(options.body).army);
  }
  return { ok: true, unchanged: true, rev: 1 };
}, false);
// (the page closes after the tests, with its timers; the tracker stays stood in for, as a save of the army being
// edited may still be waiting to go)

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

test('a slot says its position, type and tier, and what pressing it does; an empty one says where it is', () => {
  renderArmy();
  const slot = (i) => doc.querySelector(`[data-army-slot="${i}"]`);
  // (this leader has no slot types yet: its slots say so)
  assert.equal(slot(0).getAttribute('aria-label'), 'Leader: Remove thrall');
  assert.equal(slot(1).getAttribute('aria-label'), 'Slot 2, type not set: Remove grunt');
  assert.equal(slot(2).getAttribute('aria-label'), 'Slot 3, type not set, empty');
  assert.equal(slot(6).getAttribute('aria-label'), 'Slot 7, type not set, empty');
  assert.equal(slot(2).title, 'Slot 3 (type not set): drop a mini here, or pick one from the list');
});

test('with a type and a tier set, a slot names them by the words the page says', () => {
  const leader = { ...unit('u1', 'thrall'), army: Array.from({ length: 7 }, (_, i) => (i === 2 ? { type: 'Swarm', tier: 3, boost: false }
    : { type: i === 0 ? 'Leader' : 'Unit', tier: 0, boost: false })) };
  // (another account, so that the board is drawn from the draft it is given)
  setState({ account: 'acc3', rev: 1, units: [leader, unit('u2', 'grunt'), unit('u3', 'ogre')], currencies: [], savedArmies: [],
    draft: { ...army, id: null, minis: ['grunt', 'ogre', null, null, null, null] }, armyTags: [] });
  renderArmy();
  const label = (i) => doc.querySelector(`[data-army-slot="${i}"]`).getAttribute('aria-label');
  assert.equal(label(2), 'Slot 3, Swarm, tier 3: Remove ogre');
  assert.equal(label(3), 'Slot 4, Unit, empty');
  assert.equal(doc.querySelector('[data-army-slot="3"]').title, 'Slot 4 (Unit): drop a mini here, or pick one from the list');
});

test('a tile of the pool says its cost and level, as well as its name', () => {
  setState({ account: 'acc4', rev: 1, units: [unit('u1', 'thrall'), unit('u2', 'grunt')], currencies: [], savedArmies: [], draft: army,
    armyTags: [] });
  renderArmy();
  assert.equal(doc.querySelector('.pool-card[data-pool-slug="grunt"]').getAttribute('aria-label'), 'grunt, cost 3, level 5');
});

const RULES_7 = { ...RULES, armySlots: { ...RULES.armySlots, tiers: RULES.armySlots.tiers.map((t, i) => ({ ...t, name: `T${i}` })) } };
const drawn = (minis, file = {}) => {
  setTables(RULES_7, { minis, ...file });
  setState({ account: `acc-${Math.random()}`, rev: 1, units: [unit('u1', 'thrall'), unit('u2', 'grunt')], currencies: [], savedArmies: [],
    draft: { ...army, id: null }, armyTags: [] });
  renderArmy();
};

test('the leader\'s slot shows the large portrait, the other slots and the pools the small ones', () => {
  const both = (m) => ({ ...m, art: `art/${m.slug}.webp`, artSmall: `art-small/${m.slug}.webp` });
  drawn([both(mini('thrall', 'Leader')), both(mini('grunt', 'Unit'))]);
  const src = (selector) => doc.querySelector(selector).getAttribute('src');
  assert.equal(src('[data-army-slot="0"] .portrait'), '/static/art/thrall.webp');
  assert.equal(src('[data-army-slot="1"] .portrait'), '/static/art-small/grunt.webp');
  assert.equal(src('.pool-card[data-pool-slug="grunt"] img'), '/static/art-small/grunt.webp');
});

test('a mini of two factions has their icon by the file the game data names, or the PNG of data read by an earlier version', () => {
  const minis = [{ ...mini('thrall', 'Leader'), families: ['Undead', 'Alliance'] }, mini('grunt', 'Unit')];
  const icon = () => doc.querySelector('[data-army-slot="0"] .family-split img').getAttribute('src');
  drawn(minis, { pairIcons: { AllianceUndead: 'icons/fam/AllianceUndead.webp' } });
  assert.equal(icon(), '/static/icons/fam/AllianceUndead.webp');
  drawn(minis, { familyPairs: ['AllianceUndead'] });
  assert.equal(icon(), '/static/icons/fam/AllianceUndead.png');
});
