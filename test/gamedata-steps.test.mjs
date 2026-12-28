// The steps that build the tracker's tables from the game's files (tools/gamedata: build_guid_index, build_rules,
// build_minis, army_boards), each run as the build runs it, on a few made-up game objects in a bundle: a changed table
// in the game, a missing object or a renamed field fails here and not in the tracker. The expected tables are worked
// out from the made-up objects.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { bundle, scratchDir, own, RULES, MINIS, PVP } from './helpers.mjs';
import { guidOfSaveId } from '../tools/gamedata/unityfs.mjs';

/** A guid of 32 hex digits from a number. */
const guid = (n) => n.toString(16).padStart(32, '0');
/** A game data object as the game's files hold it (what the builders look for is its "$type", "guid" and "name"). */
const object = (type, id, name, fields = {}) => `{"$type": "Gryphon.Data.${type}", "guid": "${id}", "name": "${name}"`
  + `${JSON.stringify(fields).slice(1, -1) ? `, ${JSON.stringify(fields).slice(1, -1)}` : ''}}`;

/** A folder of a made-up game: bundles (name -> the objects in it), a game data folder with files, a working folder. */
function game(bundles, gamedata = {}) {
  const dir = scratchDir('rt-steps-');
  for (const [name, objects] of Object.entries(bundles)) {
    writeFileSync(dir.file(`bundles/${name}`, ''), bundle({ data: Buffer.from(`${objects.join('\n')}\n`) }));
  }
  for (const [name, value] of Object.entries(gamedata)) dir.file(`gamedata/${name}`, JSON.stringify(value));
  const env = { RUMBLE_BUNDLES: dir.at('bundles'), RUMBLE_GAMEDATA: dir.at('gamedata'), RUMBLE_WORK: dir.at('work') };
  dir.file('work/.keep');
  /** Runs a step: { status, out } (what it printed). */
  const step = (script, ...args) => {
    const r = spawnSync(process.execPath, [own('tools/gamedata', script), ...args], { env: { ...process.env, ...env }, encoding: 'utf8' });
    return { status: r.status, out: `${r.stdout}${r.stderr}` };
  };
  return { ...dir, step, json: (...rel) => JSON.parse(readFileSync(dir.at(...rel), 'utf8')) };
}

test('build_guid_index: every guid with a name is indexed with its type and the bundle it is in', () => {
  const g = game({ 'unitdata_unit_a.bundle': [object('ArmyBoard', guid(1), 'Player_Thrall_ArmyBoard'),
    `{"guid": "${guid(2)}", "name": "Plain"}`], 'other.bundle': ['nothing of use here'] });
  try {
    const run = g.step('build_guid_index.mjs', g.at('work/index.json'));
    assert.equal(run.status, 0, run.out);
    assert.deepEqual(g.json('work/index.json'), {
      [guid(1)]: { name: 'Player_Thrall_ArmyBoard', type: 'ArmyBoard', bundle: 'unitdata_unit_a.bundle' },
      [guid(2)]: { name: 'Plain', type: '?', bundle: 'unitdata_unit_a.bundle' },
    });
  } finally {
    g.cleanup();
  }
});

test('build_guid_index: when most bundles cannot be read the build stops, not writes a table with most of the game missing', () => {
  const g = game({ 'a.bundle': [object('X', guid(1), 'One')] });
  try {
    for (const bad of ['b', 'c', 'd']) g.file(`bundles/${bad}.bundle`, 'not a bundle');
    const run = g.step('build_guid_index.mjs', g.at('work/index.json'));
    assert.notEqual(run.status, 0);
    assert.match(run.out, /Most of the game's data files could not be read/);
    assert.ok(!g.has('work/index.json'));
  } finally {
    g.cleanup();
  }
});

// the currencies by the ids the tracker's own part of rules.json gives them (the save's ids; the game's are a shuffle)
const IDS = { arcEnergy: '24539c7985f8dc57d5b90e909c2fccab', epicCore: 'd4c2be6ba93da5dc2f185c484aca18aa' };
const SEED_RULES = { rarities: [{ name: 'Common' }, { name: 'Rare' }, { name: 'Epic' }], currencyIds: IDS,
  armySlots: { count: 7, tiers: [{ bonus: 0 }, { bonus: 1 }, { bonus: 2 }, { bonus: 3 }, { bonus: 4 }] } };
const progression = (without = []) => [
  object('LevelProgressionData', guid(10), 'Levels', { m_miniExperiencePerLevel: [10, 20, 40] }),
  object('ProgressionRarityTable', guid(11), 'Troops_Table', { m_rarities: [guid(12), guid(13), guid(14)] }),
  object('Rarity', guid(12), 'Common', { m_rarityPointsCost: 0, m_upgradeCost: [], m_numUnlockedTalentSlots: 0, m_numBonusLevels: 0 }),
  object('Rarity', guid(13), 'Rare', { m_rarityPointsCost: 5, m_numUnlockedTalentSlots: 1, m_numBonusLevels: 1,
    m_upgradeCost: [{ m_currencyType: guidOfSaveId(IDS.arcEnergy), m_currencyAmount: 100 }] }),
  // (an amount can be given as the guid of a SharedInt, and the other currency makes the core)
  object('Rarity', guid(14), 'Epic', { m_rarityPointsCost: 10, m_numUnlockedTalentSlots: 2, m_numBonusLevels: 4,
    m_upgradeCost: [{ m_currencyType: guidOfSaveId(IDS.arcEnergy), m_currencyAmount: guid(15) },
      { m_currencyType: guidOfSaveId(IDS.epicCore), m_currencyAmount: 1 }] }),
  object('SharedInt', guid(15), 'EpicArc', { m_value: '300' }),
  object('StoreSettings', guid(16), 'Store', { m_defaultTalentCost: 500 }),
  object('ArmyManagerSettings', guid(17), 'Army', { m_valorUpgradeCurrencyCost: 60 }),
].filter((o) => !without.some((type) => o.includes(`Data.${type}"`)));

test('build_rules: the levels, upgrades, talent slots and prices are read from the game, the rest of rules.json is kept', () => {
  const g = game({ 'support_progression.bundle': progression() }, { 'rules.json': SEED_RULES });
  try {
    const run = g.step('build_rules.mjs');
    assert.equal(run.status, 0, run.out);
    const rules = g.json('gamedata/rules.json');
    assert.deepEqual(rules.xpToNext, { 1: 10, 2: 20, 3: 40 });
    assert.equal(rules.maxXpLevel, 4, 'one more than the levels with an XP cost');
    assert.deepEqual(rules.rarityUpgrade, [{ to: 1, stars: 5, arcEnergy: 100, core: null },
      { to: 2, stars: 10, arcEnergy: 300, core: 'epicCore' }]);
    assert.deepEqual(rules.talentSlotsByRarity, [0, 1, 2]);
    assert.equal(rules.talentCostCoins, 500);
    assert.equal(rules.armySlots.diamondValorCost, 60);
    assert.equal(rules.armySlots.count, 7, 'the tracker\'s own part stays');
    // the XP level, the top rarity's 4 levels, the most talent slots (2) and the best army slot's bonus (4)
    assert.equal(rules.maxLevel, 4 + 4 + 2 + 4);
    assert.deepEqual(rules.currencyIds, IDS);
  } finally {
    g.cleanup();
  }
});

test('build_rules: a table the game no longer has stops the build and says which', () => {
  const wanted = { LevelProgressionData: /The XP table not found/, ProgressionRarityTable: /The rarities not found/,
    StoreSettings: /A talent's price not found/, ArmyManagerSettings: /A Diamond slot's cost not found/ };
  for (const [type, message] of Object.entries(wanted)) {
    const g = game({ 'support_progression.bundle': progression([type]) }, { 'rules.json': SEED_RULES });
    try {
      const run = g.step('build_rules.mjs');
      assert.notEqual(run.status, 0, type);
      assert.match(run.out, message, type);
      assert.ok(!('xpToNext' in g.json('gamedata/rules.json')) || type !== 'LevelProgressionData', 'nothing half written');
    } finally {
      g.cleanup();
    }
  }
});

const SAVE_ID = '00112233445566778899aabbccddeeff';
const miniObjects = () => [
  object('L10N.UserFacingStringTable', guid(20), 'Strings', { Locales: [{ LocaleId: 'enUS', LocalizedTable: guid(21) }] }),
  object('L10N.UserFacingStringContainer', guid(21), 'Strings_enUS', { Data: [{ Id: 's1', Value: 'Footmen' },
    { Id: 's2', Value: '<b>Tank</b>' }, { Id: 's3', Value: 'Health' }, { Id: 's4', Value: 'Brave soldiers.<br>Cheap.' }] }),
  object('ArmyManagerSettings', guid(22), 'Army', { m_loadoutCodePrefix: 'rumblo:',
    m_shortIds: [{ m_miniGuid: guidOfSaveId(SAVE_ID), m_shortId: 7 }] }),
  object('Mini', guidOfSaveId(SAVE_ID), 'Mini_Footmen', { m_collectionNameRef: 's1', m_descriptionRef: 's4', m_gold: 3,
    m_family: guid(23), m_balanceType: guid(24), m_balanceRoles: [guid(25)], m_stats: guid(26) }),
  object('Family', guid(23), 'FamilyAlliance'),
  object('BalanceType', guid(24), 'SquadBalanceType'),
  object('BalanceRole', guid(25), 'TankBalanceRole', { m_displayNameRef: 's2' }),
  object('StatCollection', guid(26), 'Stats', { m_numericStatSources: [{ m_stat: guid(27), m_dataSource: guid(28) }] }),
  object('StatData', guid(27), 'Health', { m_displayNameRef: 's3', m_displayAsInt: true, m_statGrowthType: 'Percent' }),
  object('NumericDataSourceConstant', guid(28), 'HealthSource', { m_value: 100 }),
];
const MINI_FILES = { 'unit_ids.json': { units: { [SAVE_ID]: 'footmen' } }, 'army_code_minis.json': { talentOrder: {} },
  'minis.json': { minis: [] } };

test('build_minis: a mini is written with its name, faction, role, damage type, cost and stats, and its army code number', () => {
  const g = game({ 'unitdata_x.bundle': miniObjects() }, MINI_FILES);
  try {
    const run = g.step('build_minis.mjs');
    assert.equal(run.status, 0, run.out);
    const { minis, families } = g.json('gamedata/minis.json');
    assert.equal(minis.length, 1);
    const [m] = minis;
    assert.deepEqual([m.slug, m.name, m.category, m.family, m.role, m.damageType, m.cost],
      ['footmen', 'Footmen', 'Unit', 'Alliance', 'Tank', 'Squad', 3]);
    assert.equal(m.description, 'Brave soldiers.\nCheap.');
    // the stat grows by a tenth a level, rounded: 100, 110, 121, ... for 31 levels
    assert.equal(m.stats.Health.length, 31);
    assert.deepEqual(m.stats.Health.slice(0, 3), [100, 110, 121]);
    assert.deepEqual(families, ['Alliance']);
    const codes = g.json('gamedata/army_code_minis.json');
    assert.deepEqual([codes.prefix, codes.shortIds], ['rumblo:', { 7: 'footmen' }]);
  } finally {
    g.cleanup();
  }
});

test('build_minis: a portrait is named in both sizes, and the icons of Leader, Wildcard and the faction pairs by their files', () => {
  const objects = miniObjects();
  const footmen = objects.findIndex((o) => o.includes('Mini_Footmen'));
  objects[footmen] = object('Mini', guidOfSaveId(SAVE_ID), 'Mini_Footmen', { m_collectionNameRef: 's1', m_gold: 3, m_family: guid(23),
    m_portraitImage: `${guid(31)},Indicator_Footmen_Pose` });
  const g = game({ 'unitdata_x.bundle': objects }, MINI_FILES);
  try {
    const run = g.step('build_minis.mjs');
    assert.equal(run.status, 0, run.out);
    const file = g.json('gamedata/minis.json');
    assert.deepEqual([file.minis[0].art, file.minis[0].artSmall], ['art/footmen.webp', 'art-small/footmen.webp']);
    assert.deepEqual([file.tagIcons.Leader, file.tagIcons.Wildcard], ['icons/Leader.webp', 'icons/Wildcard.webp']);
    assert.equal(Object.keys(file.pairIcons).length, 10);
    // (named by hand in the script, and made from the lists of sprites)
    const listed = (list) => Object.keys(JSON.parse(readFileSync(own(`tools/gamedata/${list}`), 'utf8')));
    assert.deepEqual(listed('tag_sprites.json').map((n) => `icons/${n}.webp`).sort(), ['icons/Leader.webp', 'icons/Wildcard.webp']);
    assert.deepEqual(Object.values(file.pairIcons), listed('family_pair_sprites.json').map((n) => `icons/fam/${n}.webp`));
    assert.equal(file.pairIcons.AllianceHorde, 'icons/fam/AllianceHorde.webp');
  } finally {
    g.cleanup();
  }
});

test('build_minis: a mini the game no longer defines is kept out and said so, and one only the army list names is added', () => {
  const objects = miniObjects();
  const newId = 'ffeeddccbbaa99887766554433221100';
  objects[2] = object('ArmyManagerSettings', guid(22), 'Army', { m_shortIds: [{ m_miniGuid: guidOfSaveId(SAVE_ID), m_shortId: 7 },
    { m_miniGuid: guidOfSaveId(newId), m_shortId: 8 }] });
  objects.push(object('Mini', guidOfSaveId(newId), 'Mini_Grunts', { m_collectionNameRef: 's5', m_family: guid(23) }),
    object('L10N.UserFacingStringContainer', guid(29), 'More_enUS', { Data: [{ Id: 's5', Value: 'Grunts' }] }));
  objects.push(object('L10N.UserFacingStringTable', guid(30), 'More', { Locales: [{ LocaleId: 'enUS', LocalizedTable: guid(29) }] }));
  const files = { ...MINI_FILES, 'unit_ids.json': { units: { [SAVE_ID]: 'footmen', '1234567890abcdef1234567890abcdef': 'gone' } } };
  const g = game({ 'unitdata_x.bundle': objects }, files);
  try {
    const run = g.step('build_minis.mjs');
    assert.equal(run.status, 0, run.out);
    assert.match(run.out, /no game definition for gone/);
    assert.match(run.out, /new in the game: grunts/);
    assert.deepEqual(g.json('gamedata/minis.json').minis.map((m) => m.slug), ['footmen', 'grunts']);
    assert.equal(g.json('gamedata/unit_ids.json').units[newId], 'grunts');
  } finally {
    g.cleanup();
  }
});

test('build_minis: without the game\'s list of minis for army codes the build stops', () => {
  const g = game({ 'unitdata_x.bundle': miniObjects().filter((o) => !o.includes('ArmyManagerSettings')) }, MINI_FILES);
  try {
    const run = g.step('build_minis.mjs');
    assert.notEqual(run.status, 0);
    assert.match(run.out, /list of minis for army codes was not found/);
    assert.deepEqual(g.json('gamedata/minis.json'), { minis: [] }, 'the table that was there is kept');
  } finally {
    g.cleanup();
  }
});

const board = () => object('ArmyBoard, Assembly', guid(40), 'Player_Thrall_ArmyBoard', { m_leaderMini: guid(41),
  m_autoAcquiredFamilySlots: [{ m_family: guid(42) }, { m_family: guid(43) }], m_autoAcquiredTraitSlots: [{ m_trait: guid(44) }],
  m_possibleSlotTraits: [guid(45)], m_possibleSlotBalanceRoles: [guid(46)], m_possibleSlotBalanceTypes: [guid(47)] });
const INDEX = { [guid(41)]: { name: 'Mini_Thrall' }, [guid(42)]: { name: 'Family_Horde' }, [guid(43)]: { name: 'Family_Beast' },
  [guid(44)]: { name: 'Trait_Chieftain' }, [guid(45)]: { name: 'Trait_Mounted' }, [guid(46)]: { name: 'Tank_BalanceRole' },
  [guid(47)]: { name: 'AOE_BalanceType' } };
const LEADERS = { minis: [{ slug: 'thrall', name: 'Thrall', category: 'Leader', fixedArmySlots: ['Horde', 'Beast', 'Old'],
  armySlotUpgrades: ['Old'] }, { slug: 'jaina', name: 'Jaina', category: 'Leader' }, { slug: 'footmen', name: 'Footmen' }] };

test('army_boards: a leader\'s board is found by its name and, with --write, its slots go into minis.json', () => {
  const g = game({ 'unitdata_unit_leaders.bundle': [board()] }, { 'minis.json': LEADERS });
  try {
    g.file('work/index.json', JSON.stringify(INDEX));
    const looked = g.step('army_boards.mjs', g.at('work/index.json'));
    assert.equal(looked.status, 0, looked.out);
    assert.match(looked.out, /DIFF Thrall/);
    assert.match(looked.out, /no board for Jaina/);
    assert.deepEqual(g.json('gamedata/minis.json'), LEADERS, 'without --write nothing is changed');
    const wrote = g.step('army_boards.mjs', g.at('work/index.json'), '--write');
    assert.equal(wrote.status, 0, wrote.out);
    assert.match(wrote.out, /updated 1 leaders/);
    const [thrall, jaina] = g.json('gamedata/minis.json').minis;
    assert.deepEqual(thrall.fixedArmySlots, ['Horde', 'Beast', 'Chieftain']);
    // the family slots first, then what the board lets the player pick (AOE as the tracker spells it)
    assert.deepEqual(thrall.armySlotUpgrades, ['Horde', 'Beast', 'Mounted', 'Tank', 'AoE']);
    assert.equal('fixedArmySlots' in jaina, false, 'a leader with no board keeps what it has');
  } finally {
    g.cleanup();
  }
});

test('army_boards: a board two leaders would take goes to neither', () => {
  const g = game({ 'unitdata_unit_leaders.bundle': [board()] }, { 'minis.json': { minis: [
    { slug: 'thrall', name: 'Thrall', category: 'Leader', fixedArmySlots: ['A'] },
    { slug: 'thrall-reforged', name: 'Thrall Reforged', category: 'Leader', fixedArmySlots: ['B'] }] } });
  try {
    g.file('work/index.json', JSON.stringify(INDEX));
    const run = g.step('army_boards.mjs', g.at('work/index.json'), '--write');
    assert.equal(run.status, 0, run.out);
    assert.match(run.out, /WARNING: Thrall shares a board with another leader/);
    assert.deepEqual(g.json('gamedata/minis.json').minis.map((m) => m.fixedArmySlots), [['A'], ['B']]);
  } finally {
    g.cleanup();
  }
});

/** Every path of keys in a value, as 'a.b', with an array's items as 'a[]' and a table of numbers as 'a.*'. */
function keyPaths(value, at = '', out = new Set()) {
  if (Array.isArray(value)) {
    for (const item of value) keyPaths(item, `${at}[]`, out);
  } else if (value && typeof value === 'object') {
    const keys = Object.keys(value);
    if (keys.length && keys.every((k) => /^\d+$/.test(k))) keyPaths(Object.values(value)[0], `${at}.*`, out);
    else for (const k of keys) keyPaths(value[k], at ? `${at}.${k}` : k, out.add(at ? `${at}.${k}` : k) && out);
  }
  return out;
}
// (currencyIds is a table by currency name: a test may name one the game's list does not have)
const missingFrom = (fixture, real) => [...keyPaths(fixture)].filter((p) => !real.has(p) && !p.startsWith('currencyIds.'));
const shipped = (name) => JSON.parse(readFileSync(own('gamedata', name), 'utf8'));

// (the shipped tables are built from the game, so they are not in a fresh checkout or on CI)
const haveGameData = existsSync(new URL('../gamedata/rules.json', import.meta.url));
test('the made-up tables of the tests have only keys the real tables have, so a renamed field fails here', { skip: !haveGameData }, () => {
  assert.deepEqual(missingFrom(RULES, keyPaths(shipped('rules.json'))), [], 'rules.json');
  assert.deepEqual(missingFrom({ minis: MINIS }, keyPaths(shipped('minis.json'))), [], 'minis.json');
  assert.deepEqual(missingFrom(PVP, keyPaths(shipped('pvp.json'))), [], 'pvp.json');
  // what the rules builder writes itself, as it writes it from a bundle (not only as it was last shipped)
  const g = game({ 'support_progression.bundle': progression() }, { 'rules.json': SEED_RULES });
  try {
    assert.equal(g.step('build_rules.mjs').status, 0);
    const built = keyPaths(g.json('gamedata/rules.json'));
    const theirs = ['rarityUpgrade', 'xpToNext', 'maxXpLevel', 'talentSlotsByRarity'];
    assert.deepEqual(missingFrom(Object.fromEntries(theirs.map((k) => [k, RULES[k]])), built), []);
  } finally {
    g.cleanup();
  }
});

test('the fixture check can fail: a field the real tables do not have is reported', { skip: !haveGameData }, () => {
  assert.deepEqual(missingFrom({ xpToNext: { 1: 10 }, renamed: [{ a: 1 }] }, keyPaths(shipped('rules.json'))), ['renamed', 'renamed[].a']);
});

test('the shop table has the parts its page and notifications use, in the shape they use them', { skip: !haveGameData }, () => {
  const store = shipped('store.json');
  for (const part of ['offers', 'gridRarity', 'xpBoosts', 'tomes', 'rules']) {
    assert.ok(store[part] && typeof store[part] === 'object', part);
  }
  for (const [id, offer] of Object.entries(store.offers)) {
    assert.match(id, /^[0-9a-f]{32}$/, 'an offer is named by its guid');
    assert.equal(typeof offer.name, 'string', `the name of ${id}`); // (notify.mjs tells a free gift by it)
  }
  for (const [id, rarity] of Object.entries(store.gridRarity)) {
    assert.equal(typeof rarity.name, 'string', id); // (web/scripts/grid.js: the grid price and colour)
    assert.ok(rarity.coins === null || Number.isFinite(rarity.coins), `the price of ${id}`);
  }
  for (const [id, boost] of Object.entries(store.xpBoosts)) {
    assert.equal(typeof boost.name, 'string', id);
    assert.ok(boost.coins === null || Number.isFinite(boost.coins), `the price of ${id}`);
  }
  assert.ok(Number.isFinite(store.rules.refreshSeconds));
});
