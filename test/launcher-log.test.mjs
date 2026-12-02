// The launcher's log (desktop/launcher/log.cjs): which file a start's lines go to and when, how the log is rotated,
// and that its lines carry no Windows user name. In a temporary folder, with a clock that stands still.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createLog, withoutUserName, withoutPersonal, MAX_LINE } from '../desktop/launcher/log.cjs';
import { scratchDir } from './helpers.mjs';

const AT = '2026-11-30T12:00:00.000Z';
const scratch = () => scratchDir('rt-log-');
const logOf = (more = {}) => createLog({ home: 'C:\\Users\\Jo Doe', user: 'Jo Doe', now: () => new Date(AT), ...more });
const line = (text) => `${AT} ${text}\n`;

test('the log\'s lines carry no Windows user name', () => {
  const clean = (text) => withoutUserName(text, 'C:\\Users\\Jo Doe', 'Jo Doe');
  assert.equal(clean('Data folder: C:\\Users\\Jo Doe\\AppData\\Roaming\\RumbleTracker'),
    'Data folder: ~\\AppData\\Roaming\\RumbleTracker');
  assert.equal(clean('unpacked in c:/users/jo doe/AppData/Local'), 'unpacked in ~/AppData/Local');
  assert.equal(clean('D:\\Games\\Jo Doe\\Warcraft Rumble'), 'D:\\Games\\<user>\\Warcraft Rumble');
  assert.equal(clean('Warcraft Rumble started: reading the save'), 'Warcraft Rumble started: reading the save');
  // only whole folder names: a folder that starts with the name, or a word that is the name, stays
  assert.equal(clean('C:\\Users\\Jo Doe2\\x and the Jo Doe show'), 'C:\\Users\\Jo Doe2\\x and the Jo Doe show');
  assert.equal(withoutUserName('Data folder: C:\\Users\\Data\\AppData, game data read', 'C:\\Users\\Data', 'Data'),
    'Data folder: ~\\AppData, game data read');
  // with nothing to leave out, a line stays as it is
  assert.equal(withoutUserName('C:\\Users\\Jo Doe\\x', '', ''), 'C:\\Users\\Jo Doe\\x');
});

test('a start\'s lines wait until its own log begins, and are written then in their order', () => {
  const s = scratch();
  try {
    const log = logOf();
    log.write('before the folder is known');
    log.use(s.at('tracker.log'));
    log.write('the folder is known, and may still be moved');
    assert.equal(s.has('tracker.log'), false, 'nothing is written yet');
    log.open();
    log.write('unpacked in C:\\Users\\Jo Doe\\AppData\\Local\\RumbleTracker\\app');
    assert.equal(s.read('tracker.log'), line('before the folder is known') + line('the folder is known, and may still be moved')
      + line('unpacked in ~\\AppData\\Local\\RumbleTracker\\app'));
    log.write('later');
    assert.ok(s.read('tracker.log').endsWith(line('later')));
  } finally {
    s.cleanup();
  }
});

test('a start\'s own log takes the place of the one before it, which is kept as the previous one', () => {
  const s = scratch();
  try {
    fs.writeFileSync(s.at('tracker.log'), 'the start before\n');
    fs.writeFileSync(s.at('tracker.previous.log'), 'the start before that\n');
    const log = logOf();
    log.use(s.at('tracker.log'));
    log.open();
    log.write('this start');
    assert.equal(s.read('tracker.log'), line('this start'));
    assert.equal(s.read('tracker.previous.log'), 'the start before\n');
  } finally {
    s.cleanup();
  }
});

test('a start that ends early adds its lines to the log that is there, and one that gives way writes nothing', () => {
  const s = scratch();
  try {
    fs.writeFileSync(s.at('tracker.log'), 'the tracker that runs\n');
    // it hands over to a running tracker: its folder is known, its own log never begins
    const second = logOf();
    second.use(s.at('tracker.log'));
    second.write('Already running: showing its window');
    second.flush();
    assert.equal(s.read('tracker.log'), 'the tracker that runs\n' + line('Already running: showing its window'));
    // from before there was a choice: no folder yet, but the old data folder's log
    const asking = logOf();
    asking.useOld(s.at('old.log'));
    asking.write('Stopped: the folder was not picked');
    asking.flush();
    assert.equal(s.read('old.log'), line('Stopped: the folder was not picked'));
    // another start is under way, which may be moving the folder: nothing is written
    const third = logOf();
    third.use(s.at('tracker.log'));
    third.useOld(s.at('old.log'));
    third.write('a line');
    third.drop();
    third.flush();
    assert.equal(s.read('tracker.log').split('\n').length, 3);
    assert.equal(s.read('old.log'), line('Stopped: the folder was not picked'));
    // with no log anywhere, the lines are let go of
    const nowhere = logOf();
    nowhere.write('a line');
    assert.doesNotThrow(() => nowhere.flush());
  } finally {
    s.cleanup();
  }
});

test('a log that has grown past its size goes on in a new file, with the full one kept as the previous one', () => {
  const s = scratch();
  try {
    const one = line('x'.repeat(40));
    const log = logOf({ max: one.length * 2 + 10 });
    log.use(s.at('tracker.log'));
    log.open();
    log.write('x'.repeat(40));
    log.write('x'.repeat(40));
    assert.equal(s.has('tracker.previous.log'), false);
    log.write('y'.repeat(40));
    assert.equal(s.read('tracker.previous.log'), one + one);
    assert.equal(s.read('tracker.log'), line('y'.repeat(40)));
    // a log that is there when the tracker starts writing counts with what it holds
    fs.writeFileSync(s.at('second.log'), one + one);
    const later = logOf({ max: one.length * 2 + 10 });
    later.use(s.at('second.log'));
    later.open();
    assert.equal(s.read('tracker.previous.log'), one + one, 'the log before it became the previous one');
  } finally {
    s.cleanup();
  }
});

test('a line is written as console.log takes it: text, an error with where it came from, the rest as data', () => {
  const s = scratch();
  try {
    const log = logOf();
    log.use(s.at('tracker.log'));
    log.open();
    log.write('port', 8765, { running: true }, null);
    log.write(new Error('could not start'));
    log.write('z '.repeat(MAX_LINE / 2) + 'z'.repeat(25));
    const written = s.read('tracker.log').split('\n');
    assert.equal(written[0], `${AT} port 8765 {"running":true} null`);
    assert.match(written[1], /^2026-11-30T12:00:00\.000Z Error: could not start$/);
    assert.match(written[2], /^\s+at /, 'the error\'s lines follow');
    assert.equal(written.at(-2), `${AT} ${'z '.repeat(MAX_LINE / 2)}… (25 more characters)`);
    // a log that can't be written to does not stop the tracker
    const lost = logOf();
    lost.use(s.at('no', 'such', 'folder', 'tracker.log'));
    lost.open();
    assert.doesNotThrow(() => lost.write('a line'));
  } finally {
    s.cleanup();
  }
});

test('the user name is found in every form a path takes in a message', () => {
  const home = 'C:\\Users\\John Smith', user = 'John Smith';
  const clean = (text) => withoutPersonal(text, home, user);
  assert.equal(clean('at file:///C:/Users/John%20Smith/AppData/Local/x.mjs:3:9'), 'at file:///~/AppData/Local/x.mjs:3:9');
  assert.equal(clean('{"dir":"C:\\\\Users\\\\John Smith\\\\Documents"}'), '{"dir":"~\\\\Documents"}');
  assert.equal(clean('temp C:\\Users\\JOHNSM~1\\AppData\\Local\\Temp\\x'), 'temp C:\\Users\\<user>\\AppData\\Local\\Temp\\x');
  assert.equal(clean('D:\\Games\\John%20Smith\\x'), 'D:\\Games\\<user>\\x');
  // a name with accents, written either way Unicode allows
  const zoe = (text) => withoutPersonal(text, 'C:\\Users\\Zoë', 'Zoë');
  assert.equal(zoe('C:\\Users\\Zoe\u0308\\x'), '~\\x');
  assert.equal(zoe('file:///C:/Users/Zo%C3%AB/x'), 'file:///~/x');
  assert.equal(zoe('D:\\ZOË\\x'), 'D:\\<user>\\x');
});

test('the log is cleaned as a report is: ids, e-mails, tokens and long values', () => {
  const clean = (text) => withoutPersonal(text, 'C:\\Users\\Jo', 'Jo');
  assert.equal(clean('state_0123456789abcdef0123456789abcdef.json'), 'state_<id>.json');
  assert.equal(clean('mail a@b.example, token eyJhbGciOiJI.eyJzdWIiOiIx.sig'), 'mail <email>, token <token>');
  assert.equal(clean(`save ${'A'.repeat(80)}`), 'save <data>');
  // a longer run of hex is not an id
  assert.equal(clean('0123456789abcdef0123456789abcdef0'), '0123456789abcdef0123456789abcdef0');
});

test('what is written to the log is cleaned', () => {
  const s = scratch();
  try {
    const log = logOf();
    log.use(s.at('tracker.log'));
    log.open();
    log.write('account 0123456789abcdef0123456789abcdef failed at file:///C:/Users/Jo%20Doe/x');
    assert.equal(s.read('tracker.log'), line('account <id> failed at file:///~/x'));
  } finally {
    s.cleanup();
  }
});
