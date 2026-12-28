// Runs the PowerShell scripts of desktop/ as the launcher starts them, for the tests of the window
// (desktop-window.test.mjs) and of the tray icon and Windows integration (desktop.test.mjs).
import { execFile } from 'node:child_process';
import path from 'node:path';
import { POWERSHELL } from '../server/platform/windows/system.mjs';
import look from '../desktop/look.cjs';
import picker from '../desktop/picker.cjs';
import talk from '../desktop/talk.cjs';
import { DESKTOP } from './helpers.mjs';

export const { lookForScripts } = look;
export const { talkForScripts } = talk;

export const encoded = (script) => Buffer.from(script, 'utf16le').toString('base64');
export const LIB = path.join(DESKTOP, 'webview2');
// As the launcher starts the window program: a short command that runs the file in RT_SCRIPT (desktop/launcher.cjs)
export const windowArgs = ['-NoProfile', '-NonInteractive', '-Sta', '-ExecutionPolicy', 'Bypass', '-EncodedCommand',
  encoded('. ([ScriptBlock]::Create([IO.File]::ReadAllText($env:RT_SCRIPT)))')];
export const run = (env, script = 'window.ps1') => new Promise((resolve, reject) => {
  execFile(POWERSHELL, windowArgs, { windowsHide: true, env: { ...process.env, RT_SCRIPT: path.join(DESKTOP, script),
    RT_LOOK: lookForScripts(), RT_PICKER: picker.pickerForScripts(), RT_TALK: talkForScripts(), ...env } },
    (e, stdout, stderr) => (e ? reject(new Error(stderr || e.message)) : resolve(stdout)));
});
