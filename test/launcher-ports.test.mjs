// The ports the exe may use, from the environment it is started in (desktop/launcher/ports.cjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const { portOf, portsFrom } = createRequire(import.meta.url)('../desktop/launcher/ports.cjs');

test('a port is a whole number from 1 to 65535, in any other text it is ignored', () => {
  assert.equal(portOf('9000'), 9000);
  assert.equal(portOf(' 8800 '), 8800);
  assert.equal(portOf('65535'), 65535);
  for (const bad of ['0', '65536', '70000', '-5', '12.5', '8e3', 'abc', 'ddddd', '', ' ', undefined, null]) {
    assert.equal(portOf(bad), null, String(bad));
  }
});

test('RUMBLE_PORT forces one port, RUMBLE_FIRST_PORT moves the range of 20, and the shell\'s PORT is not read', () => {
  assert.deepEqual(portsFrom({ RUMBLE_PORT: '9000' }), [9000]);
  assert.equal(portsFrom({}).length, 20);
  assert.deepEqual([portsFrom({})[0], portsFrom({})[19]], [8765, 8784]);
  assert.deepEqual([portsFrom({ RUMBLE_FIRST_PORT: '9100' })[0], portsFrom({ RUMBLE_FIRST_PORT: '9100' })[19]], [9100, 9119]);
  assert.equal(portsFrom({ PORT: '9000' })[0], 8765);
  assert.equal(portsFrom({ RUMBLE_PORT: 'nope', RUMBLE_FIRST_PORT: '0' })[0], 8765, 'text that is no port is ignored');
  assert.equal(portsFrom({ RUMBLE_PORT: '9000', RUMBLE_FIRST_PORT: '9100' }).length, 1, 'a forced port wins');
  assert.equal(Math.max(...portsFrom({ RUMBLE_FIRST_PORT: '65530' })), 65535, 'the range stops at the last port');
});
