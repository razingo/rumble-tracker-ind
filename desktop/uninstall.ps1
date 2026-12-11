# Removes the tracker from this PC, started by desktop/launcher.cjs for Uninstall in Settings. It waits for the tracker
# to stop (it writes its last backup and saves first), then removes the Start menu shortcut, the rumble-tracker: link,
# Start with Windows, the notification settings Windows kept for the tracker, the tracker's folder (the data, the
# unpacked program files and the window's WebView2 data), the note of where that folder is with what the note lists
# as left behind by a move, and the files of the release zip next to the exe; that folder too, once nothing else is
# left in it. Only folders named RumbleTracker are removed whole.
# Environment: RT_PARENT (the tracker's process id), RT_EXE, RT_HOME (the tracker's folder), RT_NOTE (the folder of
# the note in %APPDATA%) and RT_LOCAL (the usual place of the tracker's folder, in %LOCALAPPDATA%), which go whether
# the tracker's folder is there or elsewhere, as an earlier version may have left files in them, RT_TITLE (the
# shortcut's name), RT_FILES_ONLY (leave the shortcut, link, Start with Windows and notification settings, for the
# tests), RT_TRIES (how many seconds a file in use is tried for, 30 unless a test says less) and RT_MESSAGE_FILE (the
# last message is written to this file and not shown, for the tests).
# It always ends with a message: that everything is removed, or what is left and where the details are, as the tracker's
# own window is gone by then.
$ErrorActionPreference = 'SilentlyContinue'
$ProgressPreference = 'SilentlyContinue'

try { [void](Get-Process -Id ([int]$env:RT_PARENT)).WaitForExit(30000) } catch {}

# What could not be removed, by what it is, as { what: why }, for the message at the end.
$failed = [ordered]@{}
if (-not $env:RT_FILES_ONLY) {
  # each is removed, then looked for: an error here is not shown by Windows, so it is found out this way
  $shortcut = Join-Path ([Environment]::GetFolderPath('Programs')) "$($env:RT_TITLE).lnk"
  $runKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
  $toastKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Notifications\Settings\razingo.RumbleCollectionTracker'
  $hooks = @(
    @{ what = $shortcut
       remove = { Remove-Item -LiteralPath $shortcut -Force -ErrorAction Stop }
       there = { Test-Path -LiteralPath $shortcut } },
    @{ what = 'the rumble-tracker: link in the registry'
       remove = { Remove-Item -LiteralPath 'HKCU:\Software\Classes\rumble-tracker' -Recurse -Force -ErrorAction Stop }
       there = { Test-Path -LiteralPath 'HKCU:\Software\Classes\rumble-tracker' } },
    @{ what = 'Start with Windows (the Run key)'
       remove = { Remove-ItemProperty -LiteralPath $runKey -Name 'RumbleCollectionTracker' -Force -ErrorAction Stop }
       there = { $null -ne (Get-ItemProperty -LiteralPath $runKey -Name 'RumbleCollectionTracker' -ErrorAction SilentlyContinue) } },
    # under the tracker's app ID (AUMID in desktop/launcher.cjs)
    @{ what = 'the notification settings Windows kept for the tracker'
       remove = { Remove-Item -LiteralPath $toastKey -Recurse -Force -ErrorAction Stop }
       there = { Test-Path -LiteralPath $toastKey } }
  )
  foreach ($hook in $hooks) {
    $why = ''
    try { if (& $hook.there) { & $hook.remove } } catch { $why = $_.Exception.Message }
    if (& $hook.there) { $failed[$hook.what] = if ($why) { $why } else { 'it is still there' } }
  }
}

$exe = $env:RT_EXE
$folder = Split-Path -Parent $exe
$notices = Join-Path $folder 'THIRD-PARTY-NOTICES'
# (a path is first made whole, so that a RumbleTracker\..\Documents is the Documents it names, which is not removed)
$whole = { param($p) try { [IO.Path]::GetFullPath($p).TrimEnd('\', '/') } catch { $null } }
$own = @($env:RT_HOME, $env:RT_NOTE, $env:RT_LOCAL) | Where-Object { $_ } | ForEach-Object { & $whole $_ } |
  Where-Object { $_ -and (Split-Path -Leaf $_) -eq 'RumbleTracker' }
# What a move of the tracker's folder could not remove yet, as it was in use (the note's list): it goes too, where it
# is what a move leaves, something right in a folder named RumbleTracker or in its data folder. A folder the player
# made deeper inside is never in it (desktop/launcher/folder.cjs keeps the same rule).
$left = @()
if ($env:RT_NOTE) {
  try { $left = @((Get-Content -LiteralPath (Join-Path $env:RT_NOTE 'location.json') -Raw | ConvertFrom-Json).clear) } catch {}
}
# (whole paths only, as the launcher takes them: desktop/launcher/folder.cjs, soundNote)
$left = @($left | Where-Object { $_ -is [string] -and [IO.Path]::IsPathRooted($_) -and $_ -match '^([A-Za-z]:)?[\\/]' } |
  ForEach-Object { & $whole $_ } |
  Where-Object {
    $parent = Split-Path -Parent $_
    $_ -and ((Split-Path -Leaf $parent) -eq 'RumbleTracker' -or
      ((Split-Path -Leaf $parent) -eq 'data' -and (Split-Path -Leaf (Split-Path -Parent $parent)) -eq 'RumbleTracker'))
  })
# (README.md, LICENSE.txt and NOTICE.md go only where the release's notices folder is beside the exe: they are the
# release's own files there, and in a folder of the player's own they may be theirs)
# (RumbleTracker-launcher: the launcher's pop-up script and fonts, written to the temporary folder to be run;
# RumbleTracker-helpers: what the window and the integration compiled)
$targets = @($own) + $left + @($exe, "$exe.old", "$exe.failed", "$exe.new", (Join-Path $env:TEMP 'RumbleTracker-launcher'),
  (Join-Path $env:TEMP 'RumbleTracker-helpers')) +
  @(if (Test-Path -LiteralPath $notices) { 'README.md', 'LICENSE.txt', 'NOTICE.md' | ForEach-Object { Join-Path $folder $_ } }) +
  @('Node.js-LICENSE.txt', 'WebView2-LICENSE.txt', 'WebView2-NOTICE.txt', 'Font-LilitaOne-OFL.txt', 'Font-Nunito-OFL.txt',
    'Python-LICENSE.txt', 'UnityPy-LICENSE.txt', 'Pillow-LICENSE.txt', 'lz4-LICENSE.txt', 'Brotli-LICENSE.txt',
    'texture2ddecoder-LICENSE.txt', 'etcpak-LICENSE.txt', 'astc-encoder-py-LICENSE.txt', 'archspec-LICENSE-APACHE.txt',
    'archspec-LICENSE-MIT.txt', 'archspec-NOTICE.txt', 'fsspec-LICENSE.txt', 'attrs-LICENSE.txt', 'tpk_ar-LICENSE.txt',
    # (the last two came in the zip of an earlier version)
    'three.js-LICENSE.txt', 'vgmstream-COPYING.txt' |
    ForEach-Object { Join-Path $notices $_ })
# never a drive's root, whatever the environment says
$targets = $targets | Where-Object { $_ -and ([IO.Path]::GetFullPath($_)).Length -gt 3 }

# A junction or a link in a folder that is removed (one the player made, or a tool did) is taken out as itself first: a
# recursive delete that went through it would remove what it points to.
function Remove-Links($path) {
  $links = @()
  if ((Get-Item -LiteralPath $path -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) { $links += $path }
  elseif ((Get-Item -LiteralPath $path -Force).PSIsContainer) {
    $links += @(Get-ChildItem -LiteralPath $path -Recurse -Force -ErrorAction SilentlyContinue |
      Where-Object { $_.Attributes -band [IO.FileAttributes]::ReparsePoint } | ForEach-Object { $_.FullName })
  }
  foreach ($link in $links | Sort-Object Length -Descending) {
    try { [IO.Directory]::Delete($link) } catch { try { [IO.File]::Delete($link) } catch {} }
  }
}
# The window's WebView2 processes can take a moment to let go of their files, so locked ones are tried again.
$tries = if ($env:RT_TRIES -match '^\d+$') { [int]$env:RT_TRIES } else { 30 }
for ($i = 0; $i -lt $tries; $i++) {
  foreach ($t in $targets) {
    if (-not (Test-Path -LiteralPath $t)) { continue }
    try {
      Remove-Links $t
      if (Test-Path -LiteralPath $t) { Remove-Item -LiteralPath $t -Recurse -Force -ErrorAction Stop }
      $failed.Remove($t)
    } catch { $failed[$t] = $_.Exception.Message }
  }
  if (-not ($targets | Where-Object { Test-Path -LiteralPath $_ })) { break }
  Start-Sleep -Seconds 1
}
# What is left and why is written to a file in the temporary folder, and the message at the end says where.
$log = Join-Path $env:TEMP 'RumbleTracker-uninstall.log'
if ($failed.Count) {
  try { $failed.GetEnumerator() | ForEach-Object { "$($_.Key): $($_.Value)" } | Set-Content -Encoding UTF8 -LiteralPath $log } catch {}
}

# (the folders that list's files were in: the old data folder and the old RumbleTracker folder, once empty)
$shells = foreach ($t in $left) {
  $d = Split-Path -Parent $t
  $d
  if ((Split-Path -Leaf $d) -ne 'RumbleTracker') { Split-Path -Parent $d }
}
$shells = @($shells | Where-Object { $_ -and (Split-Path -Leaf $_) -in 'data', 'RumbleTracker' } | Sort-Object Length -Descending)
foreach ($dir in $shells + @($notices, $folder)) {
  if ((Test-Path -LiteralPath $dir) -and -not (Get-ChildItem -LiteralPath $dir -Force)) { Remove-Item -LiteralPath $dir -Force }
}

# The last message: the tracker's own window is gone by now, so this says how it went. (the folders removed above come
# first: one that is left empty is not left)
if ($failed.Count) {
  $list = @($failed.Keys | Sort-Object | Select-Object -First 10) -join "`n"
  $more = if ($failed.Count -gt 10) { "`n(and $($failed.Count - 10) more)" } else { '' }
  $final = "The tracker was removed, except for these, which another program had open. " +
    "You can delete them yourself:`n`n$list$more`n`nThe details are in $log."
  $icon = 'Warning'
} else {
  $final = 'The tracker was removed from this PC.'
  $icon = 'Information'
}
if ($env:RT_MESSAGE_FILE) {
  try { Set-Content -Encoding UTF8 -LiteralPath $env:RT_MESSAGE_FILE -Value $final } catch {}
} elseif (-not $env:RT_FILES_ONLY) {
  try {
    Add-Type -AssemblyName System.Windows.Forms
    [void][System.Windows.Forms.MessageBox]::Show($final, $env:RT_TITLE, 'OK', $icon)
  } catch {}
}
