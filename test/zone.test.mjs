// The PC's time zone while the tracker runs (server/zone.mjs): a new one is taken over, and one the tracker set itself
// is told apart from one it was started with.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createZoneWatch, isZone } from '../server/zone.mjs';
import zoneEnv from '../desktop/launcher/env.cjs';
import { inQuietHours } from '../server/notifications/notify.mjs';
import { when, setTimeLocale } from '../web/scripts/lib/format.js';
import { POWERSHELL, powershellArgs } from '../server/platform/windows/system.mjs';
import { timeZone } from '../server/platform/windows/zone.mjs';
import { windows } from './helpers.mjs';

const { OWN_ZONE, withoutOwnZone } = zoneEnv;
const at = Date.UTC(2026, 10, 19, 18); // 18:00 UTC

test('a new time zone counts at once for quiet hours and times, and so does the one after it', async (t) => {
  const had = process.env.TZ, home = Intl.DateTimeFormat().resolvedOptions().timeZone;
  t.after(() => {
    setTimeLocale(undefined);
    delete process.env[OWN_ZONE];
    process.env.TZ = had ?? home; // (taking it out does not bring the PC's own zone back)
  });
  delete process.env.TZ;
  setTimeLocale('en-US');
  let answer = 'Europe/Warsaw';
  const said = [];
  const zone = createZoneWatch({ ask: async () => answer, from: 'Europe/Warsaw', log: (line) => said.push(line) });
  assert.equal(await zone.check(), false, 'the zone it started in');
  const night = { on: true, from: '02:00', to: '05:00' };
  answer = 'Asia/Tokyo';
  assert.equal(await zone.check(), true);
  assert.equal(new Date(at).getHours(), 3);
  assert.equal(when(at), 'Fri, Nov 20, 3:00 AM');
  assert.equal(inQuietHours(night, new Date(at)), true);
  answer = 'America/New_York';
  assert.equal(await zone.check(), true, 'the second change');
  assert.equal(when(at), 'Thu, Nov 19, 1:00 PM');
  assert.equal(inQuietHours(night, new Date(at)), false);
  assert.equal(await zone.check(), false, 'the same again');
  assert.deepEqual(said, ['Time zone: Asia/Tokyo', 'Time zone: America/New_York']);
});

test('a zone that changed before the first answer is taken over with it, also when Windows did not answer at first', async () => {
  for (const answers of [['Asia/Tokyo'], [null, 'Asia/Tokyo']]) {
    const env = {};
    const zone = createZoneWatch({ ask: async () => answers.shift(), from: 'Europe/Warsaw', env, log: () => {} });
    while (answers.length > 1) assert.equal(await zone.check(), false);
    assert.equal(await zone.check(), true);
    assert.equal(env.TZ, 'Asia/Tokyo');
  }
});

test('no answer, or one that is no time zone, leaves the zone as it is', async () => {
  const env = {};
  const answers = ['Europe/Warsaw', null, 'No/Such Zone', '', 'Europe/Warsaw'];
  const zone = createZoneWatch({ ask: async () => answers.shift(), from: 'Europe/Warsaw', env, log: () => {} });
  for (let i = 0; i < 5; i++) assert.equal(await zone.check(), false);
  assert.deepEqual(env, {});
});

test('a TZ the tracker was started with is the player\'s choice: Windows is not asked', async () => {
  const env = { TZ: 'UTC' };
  const zone = createZoneWatch({ ask: () => assert.fail('asked'), env, log: () => {} });
  assert.equal(await zone.check(), false);
  assert.deepEqual(env, { TZ: 'UTC' });
});

test('a zone the tracker set before it was started again does not stick: the PC\'s own is taken at the first check', async () => {
  const env = { TZ: 'Asia/Tokyo', [OWN_ZONE]: 'Asia/Tokyo' };
  const zone = createZoneWatch({ ask: async () => 'Europe/Warsaw', from: 'Asia/Tokyo', env, log: () => {} });
  assert.equal(await zone.check(), true);
  assert.deepEqual(env, { TZ: 'Europe/Warsaw', [OWN_ZONE]: 'Europe/Warsaw' });
});

test('the window is started without a zone the tracker set, and with one the player set', () => {
  assert.deepEqual(withoutOwnZone({ TZ: 'Asia/Tokyo', [OWN_ZONE]: 'Asia/Tokyo', PATH: 'x' }), { PATH: 'x' });
  assert.deepEqual(withoutOwnZone({ TZ: 'UTC', PATH: 'x' }), { TZ: 'UTC', PATH: 'x' });
});

test('Windows says the PC\'s zone by a name dates understand, also while the tracker has set another', {
  skip: !windows && 'Windows only', timeout: 60000 }, async () => {
  let said;
  const run = (file, args, options, done) => execFile(file, args, options, (err, out) => {
    said = out;
    done(err, out);
  });
  const [own, other] = await Promise.all([timeZone({ run }), timeZone({ env: { ...process.env, TZ: 'Pacific/Apia' } })]);
  assert.ok(isZone(own), String(own));
  assert.equal(other, own);
  // (all three parts are there, and the minutes are those Windows counts by: the offset without summer time)
  assert.match(said, /^\S+ [01] \d+$/);
  const offset = '[Console]::Out.Write([TimeZoneInfo]::Local.BaseUtcOffset.TotalMinutes)';
  const { stdout } = await promisify(execFile)(POWERSHELL, powershellArgs(offset));
  assert.equal(Number(said.split(' ')[2]) | 0, -Number(stdout) | 0);
});

const answering = (out, err = null) => timeZone({ run: (file, args, options, done) => done(err, out, '') });

test('Windows that does not answer gives no zone', async () => {
  assert.equal(await answering('', new Error('blocked')), null);
  assert.equal(await answering(''), null);
  assert.equal(await answering('Asia/Tokyo 0 4294966756\r\n'), 'Asia/Tokyo');
});

test('a PC whose clock is kept off summer time has the fixed zone Node.js starts with there', async () => {
  // (Windows' "Adjust for daylight saving time automatically" is off: the zone, 1, the minutes from the PC's time to
  // UTC as the registry holds them)
  assert.equal(await answering('Europe/Warsaw 1 4294967236'), 'Etc/GMT-1');
  assert.equal(await answering('America/New_York 1 300'), 'Etc/GMT+5');
  assert.equal(await answering('Europe/London 1 0'), 'Etc/UTC');
  assert.equal(await answering('Europe/London 1 '), 'Europe/London', 'the minutes could not be read');
  assert.equal(await answering('Australia/Adelaide 1 4294966726'), 'Australia/Adelaide', 'no fixed zone has half an hour');
  const july = (timeZone) => new Date('2026-07-01T10:00:00Z').toLocaleTimeString('en-GB', { timeZone });
  assert.deepEqual([july('Etc/GMT-1'), july('Europe/Warsaw')], ['11:00:00', '12:00:00']);
  assert.equal(july('Etc/GMT+5'), '05:00:00');
});
