// Windows programs the tracker runs. Full paths, so a program of the same name elsewhere on the PATH is never used.
import { existsSync } from 'node:fs';
import path from 'node:path';

// (desktop/launcher.cjs has its own copy of these two, as it runs before the app's files are unpacked)
const WINDOWS = process.env.SystemRoot || 'C:\\Windows';
const SYSTEM32 = path.join(WINDOWS, 'System32');

export const POWERSHELL = path.join(SYSTEM32, 'WindowsPowerShell', 'v1.0', 'powershell.exe');
export const REG = path.join(SYSTEM32, 'reg.exe');
export const CMD = path.join(SYSTEM32, 'cmd.exe');
export const TASKLIST = path.join(SYSTEM32, 'tasklist.exe');
export const EXPLORER = path.join(WINDOWS, 'explorer.exe');
export const TAR = path.join(SYSTEM32, 'tar.exe'); // (the tools unpack what they fetch with it)

/** PowerShell's arguments for running `script` without the user's profile or any prompt. */
export const powershellArgs = (script) => ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script];

/**
 * The full path of the program `name` (with its .exe) in the first folder of the PATH that has it, or null. Only whole
 * paths count: the current folder, which Windows tries first for a bare name, is never looked in.
 */
export function onPath(name, env = process.env) {
  for (const dir of String(env.PATH ?? env.Path ?? '').split(path.delimiter)) {
    if (!dir || !path.isAbsolute(dir)) continue;
    const file = path.join(dir, name);
    if (existsSync(file)) return file;
  }
  return null;
}

/**
 * The Pythons a build from source may use, by their full paths: { py, python }. py is Python's launcher, installed
 * for everyone in the Windows folder or for one user in their own programs; python is python.exe on the PATH. Either is
 * null when the PC has none.
 */
export function pythonPrograms(env = process.env) {
  const launchers = [path.join(WINDOWS, 'py.exe'),
    env.LOCALAPPDATA ? path.join(env.LOCALAPPDATA, 'Programs', 'Python', 'Launcher', 'py.exe') : null];
  return { py: launchers.find((f) => f && existsSync(f)) ?? onPath('py.exe', env), python: onPath('python.exe', env) };
}

export const DRIVE_WAIT_MS = 2000; // a drive that has not answered by then is left out of the list of disks
