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
    afterUpdate: false, say: () => {}, notify: (what) => told.push(what), exists: fs.existsSync,
    readLink: async () => integrate.linkCommand('D:\\Games\\RumbleTracker.exe'), ...over, ...more }) };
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

test('the link in the registry is read at every start: one that is missing or is another exe\'s is written again', async () => {
  const s = scratchDir('rt-integrate-link-');
  try {
    const lnk = s.at('Programs', 'Rumble Collection Tracker.lnk');
    fs.mkdirSync(s.at('Programs'));
    fs.writeFileSync(lnk, 'link');
    const made = script(lnk);
    let link = integrate.linkCommand('D:\\Games\\RumbleTracker.exe');
    const { go } = start(s, { run: made.run, readLink: async () => link });
    await go();
    await go();
    assert.equal(made.runs.length, 1, 'the link is there as it was written: nothing is run');
    link = null; // a cleaner took it
    await go();
    assert.equal(made.runs.length, 2);
    link = integrate.linkCommand('E:\\Portable\\RumbleTracker.exe'); // another copy wrote it
    await go();
    assert.equal(made.runs.length, 3);
    link = '"D:\\Games\\RumbleTracker.exe"'; // the link of an earlier version, which cannot carry a tab
    await go();
    assert.equal(made.runs.length, 4);
    assert.equal(integrate.linkCommand('D:\\Games\\RumbleTracker.exe'), '"D:\\Games\\RumbleTracker.exe" "%1"');
  } finally {
    s.cleanup();
  }
});

test('when the link could not be written, notifications are not branded, and the log says so', async () => {
  const s = scratchDir('rt-integrate-nolink-');
  try {
    const lnk = s.at('Programs', 'Rumble Collection Tracker.lnk');
    const said = [];
    const { go, told } = start(s, { run: async () => ({ err: null, out: `shortcut\r\nshortcut-at ${lnk}\r\n`,
      stderr: 'protocol: Access to the registry key is denied.\r\n' }), say: (line) => said.push(line) });
    await go();
    assert.deepEqual(told, [], 'no app ID: a toast with a name but a click that does nothing is worse than a plain one');
    assert.match(said.join(' '), /protocol: Access to the registry key is denied/);
  } finally {
    s.cleanup();
  }
});

test('a link of the form rumble-tracker:open?tab=calendar gives its tab, and any other gives none', () => {
  const tab = integrate.tabOfLink;
  assert.equal(tab('rumble-tracker:open?tab=calendar'), 'calendar');
  assert.equal(tab('rumble-tracker:open?tab=pvp/'), 'pvp');
  assert.equal(tab('rumble-tracker:open'), '');
  assert.equal(tab('rumble-tracker:open?tab=nothing'), '');
  assert.equal(tab('rumble-tracker:open?tab=calendar&x=1'), '');
  assert.equal(tab('--background'), '');
  assert.equal(tab(undefined), '');
  assert.equal(integrate.linkInArgs(['--background', 'rumble-tracker:open?tab=grid']), 'rumble-tracker:open?tab=grid');
  assert.equal(integrate.linkInArgs(['--background']), null);
});

test('the launcher\'s list of tabs is the page\'s', async () => {
  const { TABS } = await import('../web/scripts/lib/constants.js');
  assert.deepEqual(integrate.TABS, TABS);
});

test('the command of the registry\'s link is read out of what reg.exe prints, or is none', () => {
  const out = '\r\nHKEY_CURRENT_USER\\Software\\Classes\\rumble-tracker\\shell\\open\\command\r\n'
    + '    (Default)    REG_SZ    "D:\\Games\\Rumble Tracker.exe" "%1"\r\n\r\n';
  assert.equal(integrate.defaultOf(out), '"D:\\Games\\Rumble Tracker.exe" "%1"');
  assert.equal(integrate.defaultOf('ERROR: The system was unable to find the specified registry key or value.'), null);
  assert.equal(integrate.defaultOf(''), null);
});
