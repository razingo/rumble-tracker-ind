// The steps of the game-data build (tools/gamedata/build.mjs): how they are run, when a program among them is stopped,
// and which of them are due.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { writeFile, readFile, mkdir, rm } from 'node:fs/promises';
import { runSteps, runProgram, versionsOf, withTools, stepsDue, stepVersions, checkTables, workWhole, openWork,
  closeWork, leftBy } from '../tools/gamedata/build.mjs';
import { slugOf } from '../tools/gamedata/game_objects.mjs';
import { testContext, fakeGame, until } from './helpers.mjs';

/**
 * Steps that end when the test says so, so the order is the test's and not the clock's. `step(name)` logs
 * "<name> starts" and "<name> ends"; `end(name)` lets it end and waits until it has.
 */
function heldSteps() {
  const log = [], gates = new Map();
  const gate = (name) => {
    if (!gates.has(name)) {
      let open;
      gates.set(name, { held: new Promise((r) => { open = r; }), open });
    }
    return gates.get(name);
  };
  const step = (name) => async () => {
    log.push(`${name} starts`);
    await gate(name).held;
    log.push(`${name} ends`);
    return [`${name} out`];
  };
  const end = async (name) => {
    gate(name).open();
    await until(() => log.includes(`${name} ends`));
  };
  return { log, step, end };
}

/** From such a log: the pairs of steps that ran at the same time, and the most that did. */
function overlaps(log) {
  const running = new Set(), pairs = [];
  let most = 0;
  for (const line of log) {
    const [name, what] = line.split(' ');
    if (what === 'ends') {
      running.delete(name);
      continue;
    }
    for (const other of running) pairs.push([other, name].sort().join('+'));
    running.add(name);
    most = Math.max(most, running.size);
  }
  return { pairs, most };
}

test('runs steps side by side, each after the ones it waits for', async () => {
  const progress = [];
  const { log, step, end } = heldSteps();
  const running = runSteps([
    ['a', [], step('a')],
    ['b', [], step('b')],
    ['c', ['a', 'b'], step('c')],
    ['d', ['c'], step('d')],
  ], { atOnce: 2, onStep: (done, total, label) => progress.push([done, total, label]) });
  for (const name of ['b', 'a', 'c', 'd']) await end(name);
  const lines = await running;
  assert.deepEqual(log, ['a starts', 'b starts', 'b ends', 'a ends', 'c starts', 'c ends', 'd starts', 'd ends']);
  assert.equal(overlaps(log).most, 2);
  assert.deepEqual(lines.sort(), ['a out', 'b out', 'c out', 'd out']);
  assert.deepEqual(progress[0], [0, 4, 'a, b']);
  assert.equal(progress.at(-1)[0], 3, 'the last report is before the last step ends');
});

test('steps that are to be kept apart never run at the same time, and the others still run beside them', async () => {
  const kept = heldSteps();
  const steps = (s) => [['a', [], s.step('a')], ['b', [], s.step('b')], ['c', [], s.step('c')], ['d', ['c'], s.step('d')]];
  const running = runSteps(steps(kept), { atOnce: 4, apart: { a: ['b'], b: ['a'] } });
  for (const name of ['c', 'd', 'a', 'b']) await kept.end(name);
  await running;
  const { pairs } = overlaps(kept.log);
  assert.ok(!pairs.includes('a+b'), 'a and b did not overlap');
  assert.ok(pairs.includes('a+c'), 'another step ran beside the first of them');
  assert.ok(kept.log.indexOf('b starts') > kept.log.indexOf('a ends'), 'the second of the two starts once the first is done');
  // without the rule they do run together
  const free = heldSteps();
  const again = runSteps(steps(free), { atOnce: 4 });
  for (const name of ['a', 'b', 'c', 'd']) await free.end(name);
  await again;
  assert.ok(overlaps(free.log).pairs.includes('a+b'));
});

test('a failed step stops the rest, once the running ones have finished', async () => {
  const { log, step, end } = heldSteps();
  let settled = false;
  const failed = assert.rejects(runSteps([
    ['bad', [], async () => { throw new Error('broke'); }],
    ['slow', [], step('slow')],
    ['after', ['slow'], step('after')],
  ], { atOnce: 2 }).finally(() => { settled = true; }), /broke/);
  await new Promise(setImmediate); // (the failed step has been seen by now)
  assert.equal(settled, false, 'the running step is waited for');
  await end('slow');
  await failed;
  assert.deepEqual(log, ['slow starts', 'slow ends']);
});

test('the real builder: everything is due without a stamp; data is kept when the game is not here', () => {
  assert.equal(stepsDue(null, null), 'all');
  assert.equal(stepsDue('C:\\game', { gameBuild: '1.0.0.1' }), 'all', 'a stamp from before steps had versions');
  assert.deepEqual(stepsDue('C:\\no\\such\\game', { gameBuild: '1.0.0.1', steps: stepVersions(), hashes: {} }), []);
});

test('a step that waits for one that ran runs only when that one made something else', async () => {
  const run = async (only, changed, follows = {}, starts = {}) => {
    const order = [];
    const step = (name) => async () => { order.push(name); };
    await runSteps([
      ['index', [], step('index')],
      ['minis', [], step('minis')],
      ['boards', ['index', 'minis'], step('boards')],
      ['events', ['minis'], step('events')],
      ['rewards', ['events'], step('rewards')],
      ['store', [], step('store')],
    ], { atOnce: 1, only: only && new Set(only), ran: (name) => changed.includes(name), follows,
      remade: (name) => starts[name] || [] });
    return order;
  };
  assert.deepEqual(await run(['minis'], []), ['minis'], 'the same came out: nothing after it runs');
  assert.deepEqual(await run(['minis'], ['minis']), ['minis', 'boards', 'events']);
  assert.deepEqual(await run(['minis'], ['minis', 'events']), ['minis', 'boards', 'events', 'rewards']);
  assert.deepEqual(await run(['minis'], [], { minis: ['boards'] }), ['minis', 'boards'], 'a step that follows runs anyway');
  assert.deepEqual(await run(['store', 'index'], ['store']), ['index', 'store']);
  // a step that writes into what another made has that one run first, so it never builds on its own last result
  assert.deepEqual(await run(['boards'], [], { minis: ['boards'] }, { boards: ['minis'] }), ['minis', 'boards']);
  assert.deepEqual(await run(['index'], ['index'], { minis: ['boards'] }, { boards: ['minis'] }), ['index', 'minis', 'boards']);
  assert.deepEqual(await run(null, []), ['index', 'minis', 'boards', 'events', 'rewards', 'store'], 'everything, when asked');
  assert.deepEqual(await run([], ['minis']), []);
});

test('the real builder: a step is due when its own script or inputs changed, everything when the game did', async () => {
  const { dir, cleanup } = await testContext();
  try {
    const game = await fakeGame(dir);
    await writeFile(path.join(game, '.build.info'), 'Branch!STRING:0|Active!DEC:1|Version!STRING:0\neu|1|2.0.0.1\n');
    const steps = stepVersions();
    const hashes = {};
    assert.deepEqual(stepsDue(game, { gameBuild: '2.0.0.1', steps, hashes }), []);
    assert.equal(stepsDue(game, { gameBuild: '1.9.9.9', steps, hashes }), 'all');
    assert.deepEqual(stepsDue(game, { gameBuild: '2.0.0.1', hashes, steps: { ...steps, Store: 'older', 'Card frames': undefined } }),
      ['Store', 'Card frames']);
    assert.equal(stepsDue(game, { gameBuild: '2.0.0.1', steps }), 'all', 'a stamp from before the output was hashed');
  } finally {
    await cleanup();
  }
});

test('a working folder is trusted only when the last build left it whole', async () => {
  const { dir, cleanup } = await testContext();
  try {
    const work = path.join(dir, 'work');
    await mkdir(path.join(work, 'lists'), { recursive: true });
    await mkdir(path.join(work, '.venv'));
    await writeFile(path.join(work, 'index.json'), '{"a":1}');
    await writeFile(path.join(work, 'lists', 'index.json'), '[1,2,3]');
    await writeFile(path.join(work, '.venv', 'pip.json'), '{}');
    assert.equal(workWhole(work), true, 'a folder from before sizes were written down is taken as it is');
    // a build of everything that never finished
    openWork(work, true);
    assert.equal(workWhole(work), false);
    closeWork(work);
    assert.equal(workWhole(work), true);
    assert.deepEqual(JSON.parse(await readFile(path.join(work, 'sizes.json'), 'utf8')), { 'index.json': 7, 'lists/index.json': 7 });
    // a file cut off, then gone
    await writeFile(path.join(work, 'lists', 'index.json'), '[1,');
    assert.equal(workWhole(work), false);
    await rm(path.join(work, 'lists', 'index.json'));
    assert.equal(workWhole(work), false);
    // a build of some steps that did not finish: its steps are still due, and write their files again
    openWork(work, false);
    assert.equal(workWhole(work), true);
    await writeFile(path.join(work, 'sizes.json'), '{"index.js');
    assert.equal(workWhole(work), false, 'the sizes themselves cut off');
  } finally {
    await cleanup();
  }
});

test('an image step clears what it made last time, but not a picture it dropped that another step still shows', () => {
  const made = { 'Event rewards': ['rewards/gold.webp', 'rewards/tome.webp', 'rewards/skin.webp'],
    'PvP rewards': ['rewards/gold.webp', 'rewards/tome.webp', 'rewards/frame.webp'] };
  // the PvP rewards no longer name the tome (the event rewards do) nor the frame (nobody does)
  assert.deepEqual(leftBy(made, 'PvP rewards', ['rewards/gold.webp']), ['rewards/gold.webp', 'rewards/frame.webp']);
  assert.deepEqual(leftBy(made, 'Portraits', ['art/a.webp']), [], 'a step that runs for the first time');
});

test('a program that is not done in time is stopped, and its step fails', async () => {
  await assert.rejects(runProgram(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], process.env, { minutes: 0.005 }),
    /was not done after 0.005 minutes and was stopped/);
  assert.deepEqual(await runProgram(process.execPath, ['-e', 'console.log(1)'], process.env), ['1']);
});

test("a step's version follows its files and its settings", async () => {
  const { dir, cleanup } = await testContext();
  try {
    await writeFile(path.join(dir, 'a.py'), 'one');
    const sources = { Icons: ['a.py'], Tables: ['a.py'] };
    const before = versionsOf(sources, dir, { Icons: ['icons', '64'] });
    assert.deepEqual(versionsOf(sources, dir, { Icons: ['icons', '64'] }), before);
    const resized = versionsOf(sources, dir, { Icons: ['icons', '96'] });
    assert.notEqual(resized.Icons, before.Icons, 'another size: the step is due');
    assert.equal(resized.Tables, before.Tables, 'and only that step');
    await writeFile(path.join(dir, 'a.py'), 'two');
    assert.notEqual(versionsOf(sources, dir, { Icons: ['icons', '64'] }).Tables, before.Tables);
  } finally {
    await cleanup();
  }
});

test('the tools a step uses count in its version, and only in that step', async () => {
  const { dir, cleanup } = await testContext();
  try {
    await writeFile(path.join(dir, 'a.py'), 'one');
    const sources = { Icons: ['a.py'], Frames: ['a.py'], Tables: ['a.py'] };
    const versions = (python) => versionsOf(sources, dir, withTools({ Icons: ['64'] }, ['Icons', 'Frames'], python));
    const before = versions({ python: '3.14.10', packages: { pillow: '13.0.0' } });
    const newPillow = versions({ python: '3.14.10', packages: { pillow: '13.1.0' } });
    assert.notEqual(newPillow.Icons, before.Icons);
    assert.notEqual(newPillow.Frames, before.Frames, 'a step without settings of its own counts them too');
    assert.equal(newPillow.Tables, before.Tables, 'a step Python does not run stays as it was');
    // without the private Python (a Python found on the PC), the settings stand alone
    assert.deepEqual(withTools({ Icons: ['64'] }, ['Icons'], null), { Icons: ['64'] });
  } finally {
    await cleanup();
  }
});

test('tables a broken read left are refused, a normal patch\'s are not', async () => {
  const { dir, cleanup } = await testContext();
  try {
    const mini = (slug) => ({ slug, name: slug, art: `art/${slug}.webp` });
    const write = async (tables) => {
      const all = { 'unit_ids.json': { units: { a1: 'footman', b2: 'ghoul' } }, 'minis.json': { minis: [mini('footman'), mini('ghoul')] },
        'events.json': { events: [{ id: 'e' }] }, 'store.json': { offers: { daily: {} } }, 'pvp.json': { ranks: [{}] },
        'rules.json': { xpToNext: { 1: 2 }, rarityUpgrade: [{ to: 1 }] }, 'army_code_minis.json': { shortIds: { 1: 'footman' } },
        ...tables };
      for (const [file, value] of Object.entries(all)) await writeFile(path.join(dir, file), JSON.stringify(value));
      // (the portraits the minis name)
      await mkdir(path.join(dir, 'art'), { recursive: true });
      for (const m of all['minis.json'].minis) if (m.art && !m.noArt) await writeFile(path.join(dir, m.art), 'art');
    };
    await write({});
    checkTables(dir);
    await write({ 'minis.json': { minis: [mini('footman'), mini('ghoul'), mini('new-mini')] } }); // a patch added one
    checkTables(dir);
    await write({ 'minis.json': { minis: [mini('footman')] } });
    assert.throws(() => checkTables(dir), /1 minis, where 2 are known/);
    // the tracker may know a mini before the installed game has it: one of ten missing is no broken read
    const ten = Array.from({ length: 10 }, (_, i) => `mini-${i}`);
    await write({ 'unit_ids.json': { units: Object.fromEntries(ten.map((s, i) => [`id${i}`, s])) },
      'minis.json': { minis: ten.slice(0, 9).map(mini) } });
    checkTables(dir);
    await write({ 'unit_ids.json': { units: { a1: 'footman', b2: 'ghoul' } } });
    await write({ 'minis.json': { minis: [mini('footman'), { slug: 'ghoul', name: 'Ghoul' }] } });
    assert.throws(() => checkTables(dir), /1 minis without a name or portrait \(ghoul\)/);
    // a portrait or two missing is no broken read; most of them missing is
    await rm(path.join(dir, 'art'), { recursive: true, force: true });
    await write({ 'unit_ids.json': { units: Object.fromEntries(ten.map((s, i) => [`id${i}`, s])) },
      'minis.json': { minis: ten.map((s, i) => ({ ...mini(s), noArt: i > 0 })) } });
    assert.throws(() => checkTables(dir), /9 minis whose portrait is missing/);
    await rm(path.join(dir, 'art'), { recursive: true, force: true });
    await write({ 'unit_ids.json': { units: Object.fromEntries(ten.map((s, i) => [`id${i}`, s])) },
      'minis.json': { minis: ten.map((s, i) => ({ ...mini(s), ...(i ? {} : { noArt: true }) })) } });
    checkTables(dir);
    await write({ 'unit_ids.json': { units: { a1: 'footman', b2: 'ghoul' } } });
    await write({ 'events.json': { events: [] }, 'pvp.json': {} });
    assert.throws(() => checkTables(dir), /no events; no PvP ranks/);
    // the rules and the army code numbers are read from the game too
    await write({ 'rules.json': { rarities: [] }, 'army_code_minis.json': { talentOrder: {} } });
    assert.throws(() => checkTables(dir), /no level or upgrade rules; no army code numbers/);
    await writeFile(path.join(dir, 'store.json'), '{nope');
    assert.throws(() => checkTables(dir), /not usable/);
  } finally {
    await cleanup();
  }
});

test('a mini the game adds gets its key from its name', () => {
  assert.equal(slugOf('Old Murk-Eye'), 'old-murk-eye');
  assert.equal(slugOf("Anub'arak"), 'anub-arak');
  assert.equal(slugOf('S.A.F.E. Pilot'), 's-a-f-e-pilot');
  assert.equal(slugOf('  Écho  Isles '), 'echo-isles');
  assert.equal(slugOf(null), '');
});

test('UnityPy and Pillow are pinned to one version, from source and in the exe', async () => {
  for (const name of ['UnityPy', 'Pillow']) {
    const pin = async (file) => new RegExp(`'${name}==([\\d.]+)'`, 'i').exec(await readFile(new URL(file, import.meta.url), 'utf8'))?.[1];
    assert.ok(await pin('../tools/fetch-python.mjs'), name);
    assert.equal(await pin('../tools/gamedata/build.mjs'), await pin('../tools/fetch-python.mjs'), name);
  }
});
