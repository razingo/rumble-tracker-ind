// Reading the game data as a whole (tools/gamedata/build.mjs): every step is described once (STEPS), and the read is
// run here from start to end in a temporary folder, with stand-ins for what runs a step (no game, no Python). The
// helpers around it have their own tests (steps.test.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scratchDir } from './helpers.mjs';
import { STEPS, APART, sourcesOf, TABLE_FILES, stepVersions, buildGameData, BuildError,
  workWhole } from '../tools/gamedata/build.mjs';

const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'tools', 'gamedata');
const names = STEPS.map((step) => step.name);

test('every step is described whole: its files are there, and the steps it names are steps', () => {
  assert.equal(new Set(names).size, names.length, 'no name twice');
  for (const step of STEPS) {
    for (const file of sourcesOf(step)) assert.ok(fs.existsSync(path.join(HERE, file)), `${step.name}: ${file} is in tools/gamedata`);
    for (const other of [...step.needs, ...(step.follows || []), ...(step.startsFrom || [])]) {
      assert.ok(names.includes(other), `${step.name} names ${other}`);
    }
    // a step waits only for steps before it, so the list's order is one they can run in
    for (const other of step.needs) assert.ok(names.indexOf(other) < names.indexOf(step.name), `${step.name} comes after ${other}`);
    const kinds = [!!step.does, !!step.images, !!(step.script && !step.does)].filter(Boolean).length;
    assert.equal(kinds, 1, `${step.name} is run one way: by its script, as an image step, or by work of its own`);
    if (step.script?.endsWith('.mjs')) assert.ok(step.makes?.length, `${step.name}, a table step, says what it makes`);
    if (step.script?.endsWith('.py') || step.images) assert.ok(step.needs.includes('Python'), `${step.name} waits for Python`);
    if (step.images) {
      const [, list] = step.images;
      // the list of sprites is kept by hand here (and is then one of the step's files), or a step it waits for
      // writes it
      const byHand = fs.existsSync(path.join(HERE, list));
      const writers = STEPS.filter((other) => (other.makes || []).includes(`work:${list}`)).map((other) => other.name);
      assert.ok(byHand ? step.reads?.includes(list) : writers.some((name) => step.needs.includes(name)),
        `${step.name}: ${list} is ${byHand ? 'counted in its version' : 'written by a step it waits for'}`);
    }
    for (const other of step.startsFrom || []) assert.ok(step.needs.includes(other), `${step.name} waits for what it starts from`);
  }
  // image steps that write into one folder are kept apart, each way round: they may list the same picture
  const folder = (name) => STEPS.find((step) => step.name === name).images[0];
  assert.deepEqual(APART['Event rewards'], ['PvP rewards']);
  for (const [name, others] of Object.entries(APART)) {
    for (const other of others) {
      assert.equal(folder(other), folder(name), `${name} and ${other} write into one folder`);
      assert.ok(APART[other].includes(name), `${other} is kept apart from ${name} too`);
    }
  }
  const sharing = STEPS.filter((step) => step.images && STEPS.some((o) => o !== step && o.images?.[0] === step.images[0]));
  assert.deepEqual(Object.keys(APART).sort(), sharing.map((step) => step.name).sort(), 'and none that shares a folder is missed');
  // every step but setting up Python has a version, and a table step's files are what is hashed after it
  assert.deepEqual(Object.keys(stepVersions()).sort(), names.filter((name) => name !== 'Python').sort());
  assert.deepEqual(Object.keys(TABLE_FILES), STEPS.filter((step) => step.makes).map((step) => step.name));
  // a file two steps make is one the later of them writes into: it then follows the earlier one
  for (const [i, step] of STEPS.entries()) {
    for (const later of STEPS.slice(i + 1)) {
      if ((later.makes || []).some((file) => (step.makes || []).includes(file))) {
        assert.ok(step.follows?.includes(later.name) && later.startsFrom?.includes(step.name),
          `${later.name} writes into what ${step.name} made`);
      }
    }
  }
});

// A game that is only its version and an empty folder of bundles, and stand-ins that write small files where the
// real scripts would write tables and images.
function scratch() {
  const s = scratchDir('rt-build-');
  s.file('game/.build.info', 'Branch!STRING:0|Active!DEC:1|Version!STRING:0\nus|1|1.2.3.4\n');
  fs.mkdirSync(s.at('game', 'Data', 'StreamingAssets', 'Bundles'), { recursive: true });
  // (the files under a folder, by their path from it)
  const files = (rel) => s.files(`${rel}/`).map((f) => f.slice(rel.length + 1));
  return { ...s, files, stamp: () => JSON.parse(fs.readFileSync(s.at('out', 'gamedata.json'), 'utf8')) };
}
const TABLES = {
  'minis.json': { minis: [{ slug: 'footman', name: 'Footman', art: 'art/mini_art-1.webp' }] }, 'unit_ids.json': { units: { a: 'footman' } },
  'army_code_minis.json': { shortIds: { footman: 1 } }, 'rules.json': { xpToNext: [1], rarityUpgrade: [1] },
  'events.json': { events: [{}] }, 'store.json': { offers: { a: {} } }, 'pvp.json': { ranks: [{}] }, 'guid_index.json': {},
};
/**
 * What runs a step, stood in for. `change`: { step: anything } is written into what that step makes; `fail`: a script's
 * name; `starting(script, env)` is called as a script starts, before it writes anything.
 */
function standIns({ change = {}, fail = null, ran = [], starting = () => {} } = {}) {
  const write = (file, value) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
  };
  return {
    ran,
    python: async () => 'python-for-the-test',
    script: async (file, args, env) => {
      const script = path.basename(file);
      ran.push(script);
      starting(script, env);
      if (fail === script) throw new Error(`${script} failed:\nit was told to`);
      const step = STEPS.find((s) => s.script === script);
      for (const made of step.makes) {
        const name = made.replace(/^work:/, '');
        const body = TABLES[name] ? { ...TABLES[name], changed: change[step.name] ?? 0, by: name === 'minis.json' ? step.name : undefined }
          : [`${name.replace(/_sprites\.json$/, '')}-1`, `${name.replace(/_sprites\.json$/, '')}-${change[step.name] ?? 2}`];
        write(path.join(made.startsWith('work:') ? env.RUMBLE_WORK : env.RUMBLE_GAMEDATA, name), body);
      }
      return [`${script} done`];
    },
    program: async (command, args) => {
      assert.equal(command, 'python-for-the-test');
      assert.deepEqual(args.slice(0, 2), ['-I', '-B'], 'isolated, and writing no bytecode beside the scripts');
      const [, , script, to, list] = args;
      ran.push(path.basename(script));
      if (path.basename(script) === 'extract_event_icons.py') write(path.join(to, 'generic.webp'), 'icon');
      else if (path.basename(script) === 'make_card_frames.py') write(path.join(list, 'frame-common.webp'), 'frame');
      else {
        const listed = JSON.parse(fs.readFileSync(list, 'utf8'));
        for (const n of Array.isArray(listed) ? listed : Object.keys(listed)) write(path.join(to, n.endsWith('.png') ? n : `${n}.webp`), n);
        if (path.basename(list) === 'store_sprites.json') return ['store-9 NOT FOUND in the bundles'];
      }
      return [];
    },
  };
}
const read = (s, due, run, more = {}) => buildGameData({ game: s.at('game'), out: s.at('out'), work: s.at('work'), due, run, ...more });

test('a first read runs every step, and writes down what each made', async () => {
  const s = scratch();
  try {
    const seen = [], seeded = {};
    // (what a table step finds when it starts: the tracker's own tables it builds on, put in place for it)
    const starting = (script, env) => {
      for (const file of STEPS.find((step) => step.script === script).seeds || []) {
        seeded[file] = fs.readFileSync(path.join(env.RUMBLE_GAMEDATA, file), 'utf8') === fs.readFileSync(path.join(HERE, 'seed', file),
          'utf8');
      }
    };
    const r = await read(s, 'all', standIns({ starting }), { onStep: (done, total, label) => seen.push([done, total, label]) });
    assert.deepEqual(seeded, { 'rules.json': true, 'minis.json': true, 'unit_ids.json': true, 'army_code_minis.json': true });
    assert.equal(r.gameBuild, '1.2.3.4');
    assert.deepEqual([...r.steps].sort(), [...names].sort(), 'every step ran');
    assert.deepEqual(r.missing, ['store-9 NOT FOUND in the bundles'], 'an image the game files did not have is told of');
    assert.deepEqual(seen.at(-1), [names.length, names.length, 'Done']);
    const stamp = s.stamp();
    assert.deepEqual([stamp.format, stamp.gameBuild], [3, '1.2.3.4']);
    assert.deepEqual(stamp.steps, stepVersions());
    assert.deepEqual(Object.keys(stamp.hashes).sort(), [...names].sort());
    assert.deepEqual(stamp.made['Store art'], ['store/store-1.webp', 'store/store-2.webp']);
    assert.deepEqual(stamp.made['Event icons'], ['events/generic.webp']);
    assert.deepEqual(stamp.made['Card frames'], ['ui/frame-common.webp']);
    assert.ok(!('Store' in stamp.made), 'a table step\'s files are known from its description');
    assert.deepEqual(s.files('out/store'), ['store-1.webp', 'store-2.webp']);
    // the tracker's own tables were put in place, and a later step wrote into what an earlier one made
    assert.equal(JSON.parse(fs.readFileSync(s.at('out', 'minis.json'), 'utf8')).by, 'Army boards');
    assert.equal(workWhole(s.at('work')), true, 'the working folder is left whole for the next read');
    assert.ok(!fs.existsSync(s.at('work', 'frames')), 'what was only needed on the way is gone');
  } finally {
    s.cleanup();
  }
});

test('two steps that write the same pictures never do so at once, and each is hashed with its files whole', async () => {
  const s = scratch();
  try {
    // a stand-in that takes its time, and notes which folders are being written at any moment
    const writing = new Map(), clashes = [];
    const run = standIns();
    const program = run.program;
    run.program = async (command, args) => {
      const to = path.basename(args[2]);
      if (writing.get(to)) clashes.push(to);
      writing.set(to, (writing.get(to) || 0) + 1);
      // (a step writing the shared folder waits for the work queued now, so a second one would start meanwhile if the
      // build let it)
      if (to === 'rewards') for (let i = 0; i < 20; i++) await new Promise((done) => { setImmediate(done); });
      const lines = await program(command, args);
      writing.set(to, writing.get(to) - 1);
      return lines;
    };
    await read(s, 'all', run);
    assert.deepEqual(clashes, [], 'no folder was written into by two steps at once');
    // each image step's note is the hash of its files as they are at the end
    const first = s.stamp();
    const again = await read(s, 'all', standIns());
    assert.equal(again.steps.length, names.length);
    assert.deepEqual(s.stamp().hashes, first.hashes, 'a second read of the same game notes the same');
  } finally {
    s.cleanup();
  }
});

test('a later read runs what is due, and what waits for it only when it came out different', async () => {
  const s = scratch();
  try {
    await read(s, 'all', standIns());
    const first = s.stamp();
    // the store's step is due, and makes the same as last time: nothing else runs
    const same = await read(s, ['Store'], standIns());
    assert.deepEqual(same.steps, ['Store']);
    assert.deepEqual(s.stamp().hashes, first.hashes);
    assert.deepEqual(s.stamp().made, first.made, 'what the other steps made is carried over');
    // it makes something else: the step that draws its pictures runs too, and clears the ones no longer listed
    const run = standIns({ change: { Store: 7 } });
    const changed = await read(s, ['Store'], run);
    assert.deepEqual(changed.steps, ['Store', 'Store art']);
    assert.deepEqual(run.ran, ['build_store.mjs', 'extract_reward_icons.py']);
    assert.deepEqual(s.files('out/store'), ['store-1.webp', 'store-7.webp'], 'the picture no longer listed is gone');
    assert.notEqual(s.stamp().hashes.Store, first.hashes.Store);
    assert.equal(s.stamp().hashes.PvP, first.hashes.PvP);
    assert.deepEqual(s.files('out/art'), ['mini_art-1.webp', 'mini_art-2.webp'], 'other steps\' pictures stay');
    // a step another writes into: that one runs after it whatever came out, and nothing else when it is the same
    const minis = await read(s, ['Minis'], standIns());
    assert.deepEqual(minis.steps, ['Minis', 'Army boards']);
    assert.equal(JSON.parse(fs.readFileSync(s.at('out', 'minis.json'), 'utf8')).by, 'Army boards');
    // ... and the step that writes into it starts from what the first made, so that one runs first when only it is due
    const boards = await read(s, ['Army boards'], standIns());
    assert.deepEqual(boards.steps, ['Minis', 'Army boards']);
    // different minis: every step that waits for them runs
    const more = await read(s, ['Minis'], standIns({ change: { Minis: 5 } }));
    assert.deepEqual([...more.steps].sort(), ['Army boards', 'Events', 'Minis', 'Portraits', 'Small portraits', 'Talent icons',
      'Trait icons']);
  } finally {
    s.cleanup();
  }
});

test('the small portraits are the same minis as the large ones, at 128 pixels in a folder of their own', async () => {
  const step = (name) => STEPS.find((s) => s.name === name);
  const [dir, list, size, prefer] = step('Small portraits').images;
  assert.deepEqual([dir, size], ['art-small', '128']);
  assert.deepEqual([list, prefer], [step('Portraits').images[1], step('Portraits').images[3]]);
  assert.equal(step('Portraits').images[2], '256');
  const s = scratch();
  try {
    await read(s, 'all', standIns());
    assert.deepEqual(s.files('out/art-small'), s.files('out/art'));
  } finally {
    s.cleanup();
  }
});

test('the PNG icons an earlier version made are gone once the icons are made again', async () => {
  const s = scratch();
  try {
    await read(s, 'all', standIns());
    // (as version 0.8.0 left them: the same icons, noted and written as PNG)
    const steps = ['Leader and Wildcard icons', 'Family pair icons', 'Currency icons'];
    const stamp = s.stamp();
    const old = [];
    for (const name of steps) {
      stamp.made[name] = stamp.made[name].map((f) => f.replace(/\.webp$/, '.png'));
      old.push(...stamp.made[name].filter((f) => f.endsWith('.png')));
    }
    for (const f of old) s.file(`out/${f}`);
    fs.writeFileSync(s.at('out', 'gamedata.json'), JSON.stringify(stamp));
    await read(s, steps, standIns());
    assert.equal(old.length, 25);
    assert.deepEqual(old.filter((f) => s.has('out', f)), []);
    for (const dir of ['currency', 'icons', 'icons/fam']) assert.deepEqual(s.files(`out/${dir}`).filter((f) => f.endsWith('.png')), []);
  } finally {
    s.cleanup();
  }
});

test('every icon the tables name by hand is one an image step makes', () => {
  const made = STEPS.filter((s) => s.images && fs.existsSync(path.join(HERE, s.images[1]))).flatMap((s) =>
    Object.keys(JSON.parse(fs.readFileSync(path.join(HERE, s.images[1]), 'utf8')))
      .map((n) => `${s.images[0]}/${n.endsWith('.png') ? n : `${n}.webp`}`));
  const icons = JSON.parse(fs.readFileSync(path.join(HERE, 'seed', 'rules.json'), 'utf8')).currencyIcons;
  assert.equal(Object.keys(icons).length, 13);
  for (const file of Object.values(icons)) {
    assert.ok(made.includes(file), file);
    assert.match(file, /\.webp$/);
  }
});

test('a step that fails stops the read, and the data there was stays as it was noted', async () => {
  const s = scratch();
  try {
    await read(s, 'all', standIns());
    const before = fs.readFileSync(s.at('out', 'gamedata.json'), 'utf8');
    await assert.rejects(read(s, ['PvP', 'Store'], standIns({ fail: 'build_pvp.mjs', change: { Store: 3 } })), /build_pvp\.mjs failed/);
    assert.equal(fs.readFileSync(s.at('out', 'gamedata.json'), 'utf8'), before, 'the note of what was read is not written anew');
    // the steps are still due at the next read, which then goes through
    const again = await read(s, ['PvP', 'Store'], standIns({ change: { Store: 3 } }));
    assert.deepEqual([...again.steps].sort(), ['PvP', 'Store', 'Store art']);
    // tables that are plainly broken (a patch changed the game's files) fail the read as well
    const empty = standIns();
    const script = empty.script;
    empty.script = async (file, args, env) => {
      const lines = await script(file, args, env);
      if (path.basename(file) === 'build_events.mjs') fs.writeFileSync(path.join(env.RUMBLE_GAMEDATA, 'events.json'), '{"events":[]}');
      return lines;
    };
    await assert.rejects(read(s, ['Events'], empty), /not usable: no events/);
  } finally {
    s.cleanup();
  }
});

test('without what earlier steps left in the working folder, or without the game, the read does what it can', async () => {
  const s = scratch();
  try {
    await read(s, 'all', standIns());
    // the working folder lost a file the steps build on: everything is read again, whatever was due
    fs.rmSync(s.at('work', 'guid_index.json'));
    fs.mkdirSync(s.at('out', 'left-over'));
    const all = await read(s, ['Store'], standIns());
    assert.equal(all.steps.length, names.length);
    assert.ok(!fs.existsSync(s.at('out', 'left-over')), 'a read of everything starts with no folder of pictures');
    // no game: a problem the player can fix, and the page asks for the game's folder
    const noGame = await read(s, 'all', standIns(), { game: s.at('nowhere') }).catch((e) => e);
    assert.ok(noGame instanceof BuildError && noGame.needsFolder);
    assert.match(noGame.message,
      /^The game's files were not found in .*\. Start the game once so it can download its files, then try again\.$/);
    const none = await buildGameData({ game: null, out: s.at('out'), work: s.at('work'), run: standIns() }).catch((e) => e);
    assert.equal(none.message, 'Warcraft Rumble was not found on this PC. Install the game and start it once, then try again.');
  } finally {
    s.cleanup();
  }
});

test('bundles that can\'t be read are named, and most of them failing stops the table', async () => {
  const { dataObjects } = await import('../tools/gamedata/game_objects.mjs');
  const s = scratchDir('rt-bundles-');
  const warned = [];
  const warn = console.warn;
  console.warn = (line) => warned.push(line);
  try {
    const bad = ['a.bundle', 'b.bundle'].map((n) => s.file(n, 'not a bundle'));
    assert.throws(() => dataObjects(bad), /Most of the game's data files could not be read/);
    assert.match(warned[0], /2 of 2 bundles could not be read: a\.bundle, b\.bundle/);
    assert.deepEqual(dataObjects([]), {}, 'nothing to read is no failure');
  } finally {
    console.warn = warn;
    s.cleanup();
  }
});
