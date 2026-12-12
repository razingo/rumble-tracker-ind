// Stands in for reg.exe in the tests of the registry read (test/prefs-read.test.mjs): it is run as
// `node fake-reg.mjs <mode> <counter file> export <key> <pipe> /y` and, like reg.exe, writes the export to the pipe.
//   ok       connects twice (a check, then the export), as reg.exe does; the export has one account's units
//   missing  exits with code 1 without connecting, as reg.exe does for a key that is not there
//   denied   exits with code 1 after connecting, saying access is denied
//   flaky    fails the first time it is run, then is as ok
//   hang     never ends
import net from 'node:net';
import { appendFileSync, readFileSync } from 'node:fs';

const [mode, counter] = process.argv.slice(2);
const pipe = process.argv.at(-2);
appendFileSync(counter, 'x');
const runs = readFileSync(counter, 'utf8').length;
const ACCOUNT = '0000000000000001'.repeat(2);
const hex = (text) => [...Buffer.from(`${text}\0`, 'latin1')].map((b) => b.toString(16).padStart(2, '0')).join(',');
const EXPORT = `Windows Registry Editor Version 5.00\r\n\r\n[HKEY_CURRENT_USER\\Software\\Test]\r\n`
  + `"${ACCOUNT}_prod-actual_MiniProgressionManagerState_v1_h1"=hex:${hex('AQID')}\r\n`;

const send = (data) => new Promise((resolve) => {
  const socket = net.connect(pipe, () => socket.end(data, resolve));
});

if (mode === 'hang') setInterval(() => {}, 1000);
else if (mode === 'missing') {
  process.stderr.write('ERROR: The system was unable to find the specified registry key or value.\n');
  process.exit(1);
} else if (mode === 'denied' || (mode === 'flaky' && runs === 1)) {
  await send('');
  process.stderr.write('ERROR: Access is denied.\n');
  process.exit(1);
} else {
  await send('');
  await send(Buffer.from(EXPORT, 'utf16le'));
}
