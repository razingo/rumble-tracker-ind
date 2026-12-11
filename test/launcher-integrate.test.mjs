// The launcher's part for Windows integration (desktop/launcher/integrate.cjs): when the Start menu shortcut and the
// registry entries are written again, and where the shortcut is looked for. With a stand-in for the script that writes
// them, which says what it did and where the shortcut went, and files in a temporary folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import integrate from '../desktop/launcher/integrate.cjs';
import { scratchDir } from './helpers.mjs';

/** The script, standing in: what it writes is `lines`, and it makes the shortcut at `lnk` when it says it did. */
function script(lnk, lines = ['shortcut', `shortcut-at ${lnk}`, 'protocol']) {
  const runs = [];
  const run = async () => {
    runs.push(1);
    if (lines.includes('shortcut') && lnk) {
      fs.mkdirSync(path.dirname(lnk), { recursive: true });
    }
    return { err: null, out: `${lines.join('\r\n')}\r\n`, stderr: '' };
  };
  return { run, runs };
}
const start = (s, over) => {
  const told = [];
  return { told, go: (more = {}) => integrate.integrate({ stamp: s.at('integration.json'),
    exe: 'D:\\Games\\RumbleTracker.exe', version: '0.7.18',
    afterUpdate: false, say: () => {}, notify: (what) => told.push(what), exists: fs.existsSync, ...over, ...more }) };
};

test('the shortcut is looked for where the script put it, so a redirected Start menu does not run it at every start', async () => {
  const s = scratchDir('rt-integrate-');
  try {
    // (Windows' own folder for the programs is not the one under %APPDATA%: Folder Redirection puts it on a share)
    const lnk = s.at('share', 'Programs', 'Rumble Collection Tracker.lnk');
    const made = script(lnk);
    const { go, told } = start(s, { run: made.run });
    s.file('share/Programs/placeholder.txt', '');
    fs.writeFileSync(lnk, 'link');
    await go();
    assert.equal(made.runs.length, 1, 'the first start writes them');
    assert.deepEqual(JSON.parse(fs.readFileSync(s.at('integration.json'), 'utf8')),
      { exe: 'D:\\Games\\RumbleTracker.exe', version: '0.7.18', shortcut: lnk });
    await go();
    await go();
    assert.equal(made.runs.length, 1, 'the next starts leave them as they are');
    assert.ok(told.length >= 4, 'but the notifications are still told who they are from');
  } finally {
    s.cleanup();
  }
});

test('they are written again when the shortcut is gone, or the exe or version is not the one noted, ' +
  'or the note is an old one', async () => {
  const s = scratchDir('rt-integrate-again-');
  try {
    const lnk = s.at('Programs', 'Rumble Collection Tracker.lnk');
    fs.mkdirSync(s.at('Programs'));
    fs.writeFileSync(lnk, 'link');
    const made = script(lnk);
    const { go } = start(s, { run: made.run });
    await go();
    assert.equal(made.runs.length, 1);
    fs.rmSync(lnk);
    await go();
    assert.equal(made.runs.length, 2, 'the shortcut was deleted');
    fs.writeFileSync(lnk, 'link');
    await go({ version: '0.7.19' });
    assert.equal(made.runs.length, 3, 'another version');
    await go({ version: '0.7.19', exe: 'E:\\Elsewhere\\RumbleTracker.exe' });
    assert.equal(made.runs.length, 4, 'another place');
    fs.writeFileSync(s.at('integration.json'), JSON.stringify({ exe: 'D:\\Games\\RumbleTracker.exe', version: '0.7.18' }));
    await go();
    assert.equal(made.runs.length, 5, 'a note from before, which does not say where the shortcut is');
    fs.writeFileSync(s.at('integration.json'), '{"exe": ');
    await go();
    assert.equal(made.runs.length, 6, 'a note that is cut off');
  } finally {
    s.cleanup();
  }
});

test('nothing is noted when the script did not do all of it, so the next start tries again', async () => {
  const s = scratchDir('rt-integrate-fail-');
  try {
    const said = [];
    const made = script('', ['protocol']);
    const { go } = start(s, { run: made.run, say: (line) => said.push(line) });
    await go();
    assert.equal(fs.existsSync(s.at('integration.json')), false);
    await go();
    assert.equal(made.runs.length, 2);
    // after an update the icon is refreshed too, and a stamp waits for that
    const lnk = s.at('Programs', 'x.lnk');
    const noIcon = script(lnk, ['shortcut', `shortcut-at ${lnk}`, 'protocol']);
    await start(s, { run: noIcon.run }).go({ afterUpdate: true });
    assert.equal(fs.existsSync(s.at('integration.json')), false, 'no "icon" line after an update');
    const withIcon = script(lnk, ['shortcut', `shortcut-at ${lnk}`, 'protocol', 'icon']);
    await start(s, { run: withIcon.run }).go({ afterUpdate: true });
    assert.equal(fs.existsSync(s.at('integration.json')), true);
  } finally {
    s.cleanup();
  }
});
