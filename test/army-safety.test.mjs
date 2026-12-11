// The Army tab never loses work (web/scripts/army.js, army-parts.js, armory.js): Save keeps what was placed while it
// was on its way, a save over an army changed in another window asks first, replacing an army with unsaved changes
// asks first, an Armory card sends only what it changed, and a draft that can't be saved says so. Drawn in a page with
// the tracker stood in for.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakePage, RULES, until, mockFetch, click } from './helpers.mjs';

const window = await fakePage(`<!doctype html><body><div id="tab-army"></div><div id="tab-armory"></div>
  <dialog id="messageDialog"></dialog></body>`);
window.CSS.escape ??= (s) => String(s);
// What the tracker does with each POST: `tracker.answer(url, body)` answers it (a Response for a refusal).
const tracker = { posts: [], answer: () => ({ ok: true }) };
mockFetch(async (url, options) => {
  if (options?.method !== 'POST') return { unchanged: true, rev: 1 };
  const body = JSON.parse(options.body);
  tracker.posts.push([url, body]);
  return tracker.answer(url, body);
}, false);
const refusal = (status, body) => new Response(JSON.stringify(body), { status });

const { setTables, setState, state, ui } = await import('../web/scripts/core.js');
const { renderArmy, bindArmy } = await import('../web/scripts/army.js');
const { renderArmory, bindArmory } = await import('../web/scripts/armory.js');
const { armyDraft, builder, emptyDraft, SAVE_AFTER } = await import('../web/scripts/army-draft.js');
const mini = (slug, category) => ({ slug, name: slug, category, cost: 3, family: 'Horde', role: 'Melee', art: `${slug}.png`,
  traits: [], talents: [], stats: {} });
setTables({ ...RULES, armySlots: { ...RULES.armySlots, tiers: RULES.armySlots.tiers.map((t, i) => ({ ...t, name: `T${i}` })) } },
  { minis: [mini('thrall', 'Leader'), mini('grunt', 'Unit'), mini('ogre', 'Unit')] });
const unit = (id, slug) => ({ id, slug, rarity: 1, level: 5, xpLevel: 2, xp: 0, xpNeeded: 20, stars: 1, talents: 0, talentPicks: [] });
const raid = { id: 'a1', name: 'Raid', leader: 'thrall', minis: ['grunt', null, null, null, null, null], talents: {}, tags: [],
  description: '', rev: 3 };
/** The page's state, with the saved army `raid` and the draft `draft`. */
const reset = (draft = raid, savedArmy = raid) => {
  setState({ account: 'acc', rev: 1, units: [unit('u1', 'thrall'), unit('u2', 'grunt'), unit('u3', 'ogre')], currencies: [],
    savedArmies: [structuredClone(savedArmy)], draft: structuredClone(draft), armyTags: [] });
  armyDraft.forget();
  tracker.posts.length = 0;
  tracker.answer = () => ({ ok: true });
};
reset();
ui.tab = 'army';
bindArmy();
bindArmory();
const doc = window.document;
const action = (name) => doc.querySelector(`[data-army-action="${name}"]`);
const dialog = doc.querySelector('#messageDialog');
/** Presses the dialog's button labelled `label`. */
const answer = async (label) => {
  await until(() => dialog.open);
  const b = [...dialog.querySelectorAll('button')].find((x) => x.textContent.trim() === label);
  assert.ok(b, `the dialog has ${label}`);
  dialog.close(b.value);
};
const saves = () => tracker.posts.filter(([url]) => url === '/api/armies/save');
const placeOgre = () => click(doc.querySelector('.pool-card[data-pool-slug="ogre"]'));

test('Save sends the revision the army was opened at, and keeps the minis placed while it was on its way', async () => {
  reset();
  renderArmy();
  let let1;
  const held = new Promise((r) => { let1 = r; });
  tracker.answer = async (url, body) => {
    if (url !== '/api/armies/save') return { ok: true, draftRev: 1 };
    await held;
    return { ok: true, army: { ...body.army, rev: 4 } };
  };
  click(action('save'));
  await until(() => saves().length === 1);
  assert.equal(saves()[0][1].base, 3);
  placeOgre(); // (while the save is on its way)
  assert.equal(builder.draft.minis.filter(Boolean).length, 2);
  let1();
  await until(() => /Saved "Raid"/.test(doc.querySelector('#tab-army').textContent));
  assert.deepEqual(builder.draft.minis.filter(Boolean), ['grunt', 'ogre'], 'the mini placed meanwhile stays');
  assert.equal(builder.draft.rev, 4, 'and the next save is made on the new revision');
});

test('a save over an army changed in another window asks first: Save over it, Save as a copy, or Cancel', async () => {
  reset();
  renderArmy();
  const theirs = { ...raid, name: 'Raid, renamed elsewhere', rev: 5 };
  tracker.answer = (url, body) => {
    if (url !== '/api/armies/save') return { ok: true, draftRev: 1 };
    if (body.base !== undefined && body.base !== 5) return refusal(409, { error: 'changed', code: 'changed', army: theirs });
    return { ok: true, army: { ...body.army, rev: 6 } };
  };
  click(action('save'));
  await until(() => dialog.open);
  assert.match(dialog.textContent, /Changed in another window[\s\S]*"Raid" was changed in another window since you opened it\./);
  assert.deepEqual([...dialog.querySelectorAll('button')].map((b) => b.textContent.trim()), ['Cancel', 'Save as a copy',
    'Save over it']);
  await answer('Cancel');
  assert.equal(saves().length, 1, 'nothing more was sent');
  click(action('save'));
  await answer('Save over it');
  await until(() => saves().length === 3);
  assert.equal(saves()[2][1].base, undefined, 'saved over it on purpose');
  assert.equal(saves()[2][1].army.id, 'a1');
});

test('New, a pick in Saved armies and Import code ask before they replace an army with unsaved changes', async () => {
  reset();
  renderArmy();
  click(action('new'));
  await until(() => builder.draft.id === null);
  assert.equal(dialog.open, false, 'an unchanged saved army is replaced without a question');
  // a new army with a mini on it: asked
  reset({ ...emptyDraft(), leader: 'thrall' });
  renderArmy();
  click(action('new'));
  await until(() => dialog.open);
  assert.match(dialog.textContent, /Replace the army on the board\?/);
  assert.match(dialog.textContent, /The army on the board has changes that are not saved in the Armory\. They are lost if you go on\./);
  await answer('Keep editing');
  assert.equal(builder.draft.leader, 'thrall', 'kept');
  // the Saved armies list goes back to what it showed
  const list = doc.querySelector('#armySaved');
  list.value = 'a1';
  list.dispatchEvent(new window.Event('change', { bubbles: true }));
  await answer('Keep editing');
  await until(() => doc.querySelector('#armySaved').value === '');
  assert.equal(builder.draft.leader, 'thrall');
  doc.querySelector('#armySaved').value = 'a1';
  doc.querySelector('#armySaved').dispatchEvent(new window.Event('change', { bubbles: true }));
  await answer('Replace');
  await until(() => builder.draft.id === 'a1');
  // a saved army with a changed board: asked
  placeOgre();
  click(action('new'));
  await answer('Replace');
  await until(() => builder.draft.id === null && builder.draft.leader === null);
});

test('Edit on an Armory card asks too when the army on the board has unsaved changes', async () => {
  reset({ ...emptyDraft(), leader: 'thrall' });
  ui.tab = 'armory';
  renderArmory();
  click(doc.querySelector('[data-armory-id="a1"] [data-armory-action="edit"]'));
  await answer('Keep editing');
  assert.equal(builder.draft?.id ?? null, null, 'the board is as it was');
  ui.tab = 'army';
});

test('an Armory card sends only the field it changed, and a draft editing that army follows its revision', async () => {
  reset();
  renderArmy(); // (the draft edits a1)
  tracker.answer = (url, body) => (url === '/api/armies/change' ? { ok: true, army: { ...raid, ...body.change, rev: 4 } }
    : { ok: true, draftRev: 1 });
  renderArmory();
  const name = doc.querySelector('[data-armory-id="a1"] [data-armory-field="name"]');
  name.value = 'Molten Core';
  name.dispatchEvent(new window.Event('change', { bubbles: true }));
  await until(() => tracker.posts.some(([url]) => url === '/api/armies/change'));
  const [, sent] = tracker.posts.find(([url]) => url === '/api/armies/change');
  assert.deepEqual(sent, { account: 'acc', id: 'a1', change: { name: 'Molten Core' } });
  await until(() => builder.draft.rev === 4 && builder.draft.name === 'Molten Core');
});

test('a draft that can\'t be saved says so on the Army tab, and stops with a Try again button', async () => {
  reset();
  renderArmy();
  tracker.answer = (url) => (url === '/api/draft'
    ? refusal(400, { error: 'The tracker could not save this.', code: 'stale' }) : { ok: true });
  placeOgre();
  await new Promise((r) => setTimeout(r, SAVE_AFTER + 50));
  await until(() => /This army is not saved: The tracker could not save this\./.test(doc.querySelector('#tab-army').textContent));
  tracker.answer = () => ({ ok: true, draftRev: 1 });
  click(action('retry'));
  await until(() => !/not saved/.test(doc.querySelector('#tab-army').textContent));
});

test('an army saved before revisions were kept counts as revision 1, so another window\'s change is still asked about', async () => {
  const old = { ...raid };
  delete old.rev;
  reset(old, old);
  renderArmy();
  click(action('save'));
  await until(() => saves().length === 1);
  assert.equal(saves()[0][1].base, 1);
});
