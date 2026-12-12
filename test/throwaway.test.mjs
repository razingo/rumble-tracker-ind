// Whether the exe runs from a place Windows clears (desktop/launcher/throwaway.cjs): the temporary folder, and the
// folder Explorer unpacks a zip into when an exe is opened from inside it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import throwaway from '../desktop/launcher/throwaway.cjs';

const env = { TEMP: 'C:\\Users\\Jo\\AppData\\Local\\Temp', LOCALAPPDATA: 'C:\\Users\\Jo\\AppData\\Local' };

test('an exe in the temporary folder, or in what Explorer unpacks a zip into, is in a throw-away place', () => {
  const yes = (p) => assert.equal(throwaway.isThrowAway(p, env), true, p);
  const no = (p) => assert.equal(throwaway.isThrowAway(p, env), false, p);
  yes('C:\\Users\\Jo\\AppData\\Local\\Temp\\RumbleTracker.exe');
  yes('c:\\users\\jo\\appdata\\local\\temp\\sub\\RumbleTracker.exe'); // (whatever the case)
  yes('C:\\Users\\Jo\\AppData\\Local\\Temp\\Temp1_RumbleTracker-0.7.18-win-x64.zip\\RumbleTracker.exe');
  yes('D:\\Stuff\\Temp2_tracker (1).zip\\RumbleTracker.exe'); // (the zip's folder is where it is, on any disk)
  yes('C:\\Users\\Jo\\AppData\\Local\\Temp\\..\\Temp\\RumbleTracker.exe'); // (made whole first)
  no('D:\\Games\\RumbleTracker\\RumbleTracker.exe');
  no('C:\\Users\\Jo\\Downloads\\RumbleTracker.exe');
  no('C:\\Users\\Jo\\AppData\\Local\\RumbleTracker\\RumbleTracker.exe');
  // (a folder that only starts with the same letters)
  no('C:\\Users\\Jo\\AppData\\Local\\Temporary Things\\RumbleTracker.exe');
  no('C:\\Users\\Jo\\AppData\\Local\\Temp\\..\\Programs\\RumbleTracker.exe');
});

test('with no temporary folder named, the usual one under the user\'s local folder still counts', () => {
  assert.equal(throwaway.isThrowAway('C:\\Users\\Jo\\AppData\\Local\\Temp\\x.exe',
    { LOCALAPPDATA: 'C:\\Users\\Jo\\AppData\\Local' }), true);
  assert.equal(throwaway.isThrowAway('C:\\Users\\Jo\\x.exe', {}), false);
});

test('the words the pop-up and Settings say are plain sentences', () => {
  assert.match(throwaway.WARNING.head, /Keep RumbleTracker\.exe in a folder you will not clean up/);
  assert.match(throwaway.WARNING.text, /temporary folder/);
  assert.match(throwaway.SWITCH_REFUSED, /^Not saved\. Move RumbleTracker\.exe out of the temporary folder first/);
});
