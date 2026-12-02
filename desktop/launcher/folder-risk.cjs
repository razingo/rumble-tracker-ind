// Whether the tracker's folder is in a place that others could change: a folder other Windows users on this PC can
// write to (D:\ and C:\Users\Public let them, by default), or a drive that is not a disk inside this PC (a network
// share, mapped or not, a drive made with subst, a removable drive). The data can live there, but the program is
// unpacked there too, and anyone who can change that folder can change the program. The tracker warns, once per
// folder, and goes on when the player says so. A \\server path is refused before this (desktop/picker.cjs).
'use strict';

const HEAD = 'Others can change this folder';
const BUTTONS = 'Pick another folder|Use it anyway';
const ADVICE = 'Your data can live there, but the program runs best from a folder only you can change, on a disk inside '
  + 'this PC: anyone who can change that folder can change the program.';

/** What a look at the folder found (FOLDER_LOOK's answer), as the warning's text, or null when it is fine. */
function riskOf(home, found) {
  if (!found) return null;
  const where = found.subst ? 'on a drive made with subst'
    : found.type === 'Network' ? 'on a network drive'
      : found.type === 'Removable' ? 'on a removable drive' : null;
  if (where) return `${home} is ${where}. ${ADVICE}`;
  const others = [].concat(found.others || []).filter((o) => typeof o === 'string');
  if (others.length) {
    // (by their names without the domain: Authenticated Users, Users)
    const who = [...new Set(others.map((o) => o.split(/[\\/]/).pop()))].slice(0, 3).join(', ');
    return `Other Windows users of this PC can change the files in ${home} (${who}). ${ADVICE}`;
  }
  return null;
}

// The look, in PowerShell: the drive's type, whether it is a subst drive, and who else may write to the folder (or,
// when it is not there yet, to what is made in the nearest folder above it). Prints one line of JSON.
// (Allowed write rights only; the user, SYSTEM, Administrators, the creator-owner, the owner and Windows' own services
// don't count.)
const FOLDER_LOOK = `$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$p = [IO.Path]::GetFullPath($env:RT_FOLDER)
$out = @{ type = ''; subst = $false; others = @() }
$root = [IO.Path]::GetPathRoot($p)
try { $out.type = [string]([IO.DriveInfo]::new($root).DriveType) } catch {}
if ($root -match '^[A-Za-z]:') {
  try {
    $drive = $root.Substring(0, 2)
    $out.subst = [bool](& (Join-Path $env:SystemRoot 'System32\\subst.exe') | Where-Object { $_.StartsWith("$drive\\:") })
  } catch {}
}
try {
  $d = $p
  while ($d -and -not (Test-Path -LiteralPath $d)) { $d = Split-Path -Parent $d }
  $me = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  $mine = @($me, 'S-1-5-18', 'S-1-5-32-544', 'S-1-3-0', 'S-1-3-4')
  $write = 0x2 -bor 0x4 -bor 0x40 -bor 0x10000 -bor 0x40000 -bor 0x80000 -bor 0x10000000 -bor 0x40000000
  $sid = [Security.Principal.SecurityIdentifier]
  foreach ($r in (Get-Acl -LiteralPath $d).GetAccessRules($true, $true, $sid)) {
    if ($r.AccessControlType -ne 'Allow' -or (([int64]$r.FileSystemRights) -band $write) -eq 0) { continue }
    if ($d -ne $p -and -not ($r.InheritanceFlags -band [Security.AccessControl.InheritanceFlags]::ContainerInherit)) { continue }
    $who = $r.IdentityReference.Value
    if ($mine -contains $who -or $who.StartsWith('S-1-5-80-')) { continue }
    try { $who = $r.IdentityReference.Translate([Security.Principal.NTAccount]).Value } catch {}
    $out.others += $who
  }
} catch {}
[Console]::Out.Write(($out | ConvertTo-Json -Compress))`;

/**
 * Looks at the folder `home` and resolves to the warning's text, or null. `run(script, env)` runs PowerShell and
 * resolves to what it printed. A look that fails warns of nothing.
 */
async function folderRisk(home, run) {
  try {
    return riskOf(home, JSON.parse(String(await run(FOLDER_LOOK, { RT_FOLDER: home }) || '').trim()));
  } catch {
    return null;
  }
}

module.exports = { HEAD, BUTTONS, riskOf, folderRisk, FOLDER_LOOK };
