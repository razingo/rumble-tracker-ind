// The Armory tab (web/scripts/armory.js), drawn in a page with the tracker stood in for: what a card saves when its
// name is changed or cleared, and that an army gone meanwhile is not said to be saved.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakePage, RULES, until, mockFetch } from './helpers.mjs';

const window = await fakePage('<!doctype html><body><div id="tab-armory"></div><dialog id="messageDialog"></dialog></body>');
window.CSS.escape ??= (s) => String(s);
const saved = [];
let imported = { ok: true, added: 0 }; // (what the tracker answers an import with)
mockFetch((url, options) => {
  if (options?.method === 'POST') saved.push([url, JSON.parse(options.body)]);
  if (url === '/api/armory/import') return imported;
  return options?.method === 'POST' ? { ok: true, army: { rev: 2 } } : { unchanged: true, rev: 1 };
});
const { setTables, setState, ui } = await import('../web/scripts/core.js');
const { renderArmory, bindArmory } = await import('../web/scripts/armory.js');
setTables(RULES, { minis: [{ slug: 'thrall', name: 'Thrall', category: 'Leader', cost: 4, family: 'Horde', art: 'a.png',
  traits: [], talents: [] }] });
const army = (id, name) => ({ id, name, leader: 'thrall', minis: [null, null, null, null, null, null], talents: {},
  tags: [], description: '' });
setState({ account: 'acc', rev: 1, units: [], currencies: [], savedArmies: [army('a1', 'Raid'), army('a2', 'PvP')] });
ui.tab = 'armory';
bindArmory();
const doc = window.document;
const nameOf = (id) => doc.querySelector(`[data-armory-id="${id}"] [data-armory-field="name"]`);
const change = (field, value) => {
  field.value = value;
  field.dispatchEvent(new window.Event('change', { bubbles: true }));
};

test('a new name on a card is saved, and the card says so', async () => {
  renderArmory();
  change(nameOf('a1'), ' Molten Core ');
  await until(() => saved.length === 1);
  // (only the name is sent: what another window changed of the army stays)
  assert.deepEqual(saved[0], ['/api/armies/change', { account: 'acc', id: 'a1', change: { name: 'Molten Core' } }]);
  await until(() => /Saved\./.test(doc.querySelector('[data-armory-id="a1"] .armory-message')?.textContent || ''));
});

test('a cleared name is not saved, and the field shows the name the army keeps', () => {
  saved.length = 0;
  renderArmory();
  change(nameOf('a2'), '   ');
  assert.equal(saved.length, 0);
  assert.equal(nameOf('a2').value, 'PvP');
});

test('a card of an army deleted meanwhile saves nothing, and says nothing was saved', async () => {
  saved.length = 0;
  renderArmory();
  const field = nameOf('a2');
  // (deleted on the Army tab)
  setState({ account: 'acc', rev: 2, units: [], currencies: [], savedArmies: [army('a1', 'Molten Core')] });
  change(field, 'Renamed');
  // (a card saved after it shows the one before it was passed over: the changes are handled in their order)
  change(nameOf('a1'), 'Later');
  await until(() => /Saved\./.test(doc.querySelector('[data-armory-id="a1"] .armory-message')?.textContent || ''));
  assert.deepEqual(saved.map(([url, body]) => [url, body.id]), [['/api/armies/change', 'a1']], 'only the army that is there');
  assert.doesNotMatch(doc.querySelector('[data-armory-id="a2"]')?.textContent || '', /Saved\./);
});

// Importing a file, and the tag filter
const typed = (el, value) => {
  el.value = value;
  el.dispatchEvent(new window.Event('input', { bubbles: true }));
};
const pick = (text) => {
  const input = doc.querySelector('#armoryFile');
  Object.defineProperty(input, 'files', { value: [{ text: async () => text }], configurable: true });
  input.dispatchEvent(new window.Event('change', { bubbles: true }));
};
const said = async () => {
  const dialog = doc.querySelector('#messageDialog');
  await until(() => dialog.open);
  const text = dialog.textContent;
  dialog.close();
  return text;
};
const cards = () => doc.querySelectorAll('[data-armory-id]').length;

test('the search and the tag filter are cleared by an import, so the new armies show', async () => {
  const tagged = { ...army('t1', 'Tagged'), tags: ['pvp'] };
  setState({ account: 'acc', rev: 3, units: [], currencies: [], armyTags: [{ tag: 'pvp', count: 1 }],
    savedArmies: [army('a1', 'Raid'), tagged] });
  renderArmory();
  typed(doc.querySelector('#armorySearch'), 'Tagged');
  doc.querySelector('[data-armory-tag-filter]').click();
  assert.equal(cards(), 1);
  imported = { ok: true, added: 1, duplicates: 0, full: 0, noLeader: 0, leftOut: 0 };
  pick(JSON.stringify({ format: 'rumble-tracker-armory', version: 1, armies: [] }));
  await said();
  assert.equal(doc.querySelector('#armorySearch').value, '');
  assert.equal(doc.querySelector('[data-armory-tag-filter]').getAttribute('aria-pressed'), 'false');
  assert.equal(cards(), 2);
});

test('an import says how many armies had no leader and were skipped', async () => {
  imported = { ok: true, added: 2, duplicates: 1, full: 0, noLeader: 3, leftOut: 0 };
  pick('{}');
  assert.match(await said(), /Added 2 armies\. 1 army was already in the Armory\. 3 armies had no leader and were skipped\./);
  imported = { ok: true, added: 0, duplicates: 0, full: 0, noLeader: 1, leftOut: 0 };
  pick('{}');
  assert.match(await said(), /No armies were added\. 1 army had no leader and was skipped\./);
});

test('a tag pressed in one spelling is unpressed when the tags now spell it another way', () => {
  setState({ account: 'acc', rev: 4, units: [], currencies: [], armyTags: [{ tag: 'PvP', count: 1 }],
    savedArmies: [army('a1', 'Raid'), { ...army('t1', 'Tagged'), tags: ['PvP'] }] });
  renderArmory();
  const press = () => doc.querySelector('[data-armory-tag-filter]').click();
  press();
  assert.equal(cards(), 1);
  // another army's tag comes first now, in lower case
  setState({ account: 'acc', rev: 5, units: [], currencies: [], armyTags: [{ tag: 'pvp', count: 2 }],
    savedArmies: [{ ...army('a1', 'Raid'), tags: ['pvp'] }, { ...army('t1', 'Tagged'), tags: ['PvP'] }] });
  renderArmory();
  assert.equal(doc.querySelector('[data-armory-tag-filter]').getAttribute('aria-pressed'), 'true');
  press();
  assert.equal(doc.querySelector('[data-armory-tag-filter]').getAttribute('aria-pressed'), 'false');
  assert.equal(cards(), 2);
});

test('the search and the pressed tags come back after the page is loaded again', async () => {
  setState({ account: 'acc', rev: 6, units: [], currencies: [], armyTags: [{ tag: 'pvp', count: 1 }],
    savedArmies: [army('a1', 'Raid'), { ...army('t1', 'Tagged'), tags: ['pvp'] }] });
  renderArmory();
  typed(doc.querySelector('#armorySearch'), 'tag');
  doc.querySelector('[data-armory-tag-filter]').click();
  const again = await import('../web/scripts/armory.js?reloaded');
  again.renderArmory();
  assert.equal(doc.querySelector('#armorySearch').value, 'tag');
  assert.equal(doc.querySelector('[data-armory-tag-filter]').getAttribute('aria-pressed'), 'true');
  window.localStorage.setItem('armoryView', JSON.stringify({ q: 5, tags: 'x' }));
  const damaged = await import('../web/scripts/armory.js?damaged');
  damaged.renderArmory();
  assert.equal(doc.querySelector('#armorySearch').value, '');
});

test('an empty slot on a card says where it is', async () => {
  setState({ account: 'acc', rev: 1, units: [], currencies: [], savedArmies: [army('a7', 'Fresh')] });
  // (the page loaded again, with nothing searched for: a copy of the module starts from what is kept)
  window.localStorage.removeItem('armoryView');
  const fresh = await import('../web/scripts/armory.js?fresh');
  fresh.renderArmory();
  const tips = [...doc.querySelectorAll('[data-armory-id="a7"] .armory-mini.empty')].map((s) => s.title);
  assert.deepEqual(tips, ['Slot 2: empty', 'Slot 3: empty', 'Slot 4: empty', 'Slot 5: empty', 'Slot 6: empty', 'Slot 7: empty']);
});

test('a card names its minis and talents for screen readers, and shows the small portraits, or the large ones without them', async () => {
  const talent = { name: 'Bloodlust', icon: 'talents/bloodlust.webp', description: '' };
  const mini = (more) => ({ slug: 'thrall', name: 'Thrall & Co', category: 'Leader', cost: 4, family: 'Horde', art: 'art/thrall.webp',
    traits: [], talents: [talent], ...more });
  const unit = { id: 'u1', slug: 'thrall', rarity: 1, level: 5, xpLevel: 2, xp: 0, xpNeeded: 20, stars: 1, talents: 1, talentPicks: [0] };
  setState({ account: 'acc', rev: 1, units: [unit], currencies: [], savedArmies: [{ ...army('a8', 'Named'), talents: { thrall: 0 } }] });
  const { renderArmory: draw } = await import('../web/scripts/armory.js?named');
  const pictures = () => [...doc.querySelectorAll('[data-armory-id="a8"] .armory-leader img')].map((i) => [i.alt, i.getAttribute('src')]);
  setTables(RULES, { minis: [mini({ artSmall: 'art-small/thrall.webp' })] });
  draw();
  assert.deepEqual(pictures(), [['Thrall & Co', '/static/art-small/thrall.webp'], ['Bloodlust', '/static/talents/bloodlust.webp']]);
  // (game data read by an earlier version has only the large ones)
  setTables(RULES, { minis: [mini()] });
  draw();
  assert.deepEqual(pictures()[0], ['Thrall & Co', '/static/art/thrall.webp']);
});
