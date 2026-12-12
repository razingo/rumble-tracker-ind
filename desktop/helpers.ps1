# What desktop/window.ps1 and desktop/integration.ps1 share: compiling their C# helpers. The launcher hands its path in
# RT_HELPERS, checked like the scripts right before the run; from source it is beside them.
#
# Compiling takes a moment, so the helpers are kept in RT_CACHE, a folder in the user's own temporary folder (other
# Windows users can't write there), as <name>-<checksum of their source>.dll. Beside each is the checksum the DLL had
# when it was compiled, and a kept DLL is loaded only when it still has it. Without RT_CACHE, or when keeping them
# fails, they are compiled in memory.

# A SHA-256 as lower-case hex.
function Get-Sha256Hex([byte[]]$bytes) {
  $sha = [Security.Cryptography.SHA256]::Create()
  try { -join ($sha.ComputeHash($bytes) | ForEach-Object { $_.ToString('x2') }) } finally { $sha.Dispose() }
}

# Loads the helpers `source` (C#) under `name`, compiled once and kept, with the assemblies they use.
function Use-Helpers([string]$name, [string]$source, [string[]]$references = @()) {
  $using = @{ TypeDefinition = $source }
  if ($references.Count) { $using.ReferencedAssemblies = $references }
  $dir = $env:RT_CACHE
  if ($dir) {
    $key = (Get-Sha256Hex ([Text.Encoding]::UTF8.GetBytes($source))).Substring(0, 16)
    $dll = Join-Path $dir "$name-$key.dll"
    $note = "$dll.sha256"
    # What a compile that was stopped halfway left in the temporary folder (an old one: another may be under way)
    $old = [DateTime]::UtcNow.AddMinutes(-10)
    Get-ChildItem -LiteralPath ([IO.Path]::GetTempPath()) -Filter 'RumbleTracker-*.dll' -ErrorAction SilentlyContinue |
      Where-Object { $_.LastWriteTimeUtc -lt $old } | Remove-Item -Force -ErrorAction SilentlyContinue
    # (and the half-written copies of a compile that was cut off: they are named by the process that made them)
    Get-ChildItem -LiteralPath $dir -Filter '*.tmp' -ErrorAction SilentlyContinue |
      Where-Object { $_.LastWriteTimeUtc -lt $old } | Remove-Item -Force -ErrorAction SilentlyContinue
    try {
      if ((Test-Path -LiteralPath $dll) -and (Test-Path -LiteralPath $note) -and
        (Get-Sha256Hex ([IO.File]::ReadAllBytes($dll))) -eq [IO.File]::ReadAllText($note).Trim()) {
        Add-Type -LiteralPath $dll
        return
      }
    } catch {
      # compiled again below
    }
    # (compiled in the temporary folder, then copied: Add-Type can't write to a path with [ or ] in it)
    $made = Join-Path ([IO.Path]::GetTempPath()) "RumbleTracker-$name-$PID.dll"
    try {
      New-Item -ItemType Directory -Force -Path $dir | Out-Null
      Add-Type @using -OutputAssembly $made -OutputType Library
      $bytes = [IO.File]::ReadAllBytes($made)
      [IO.File]::WriteAllBytes("$dll.$PID.tmp", $bytes)
      Remove-Item -Force -ErrorAction SilentlyContinue -LiteralPath $dll, $note
      [IO.File]::Move("$dll.$PID.tmp", $dll)
      [IO.File]::WriteAllText($note, (Get-Sha256Hex $bytes))
      # the helpers of other versions of the source, unless another window still has them loaded
      Get-ChildItem -LiteralPath $dir -Filter "$name-*" -ErrorAction SilentlyContinue |
        Where-Object { $_.FullName -ne $dll -and $_.FullName -ne $note } | Remove-Item -Force -ErrorAction SilentlyContinue
      Add-Type -LiteralPath $dll
      return
    } catch {
      # not kept: compiled in memory below (and said, once: the launcher puts what a script writes here in its log)
      $why = ([string]$_.Exception.Message -replace '\s+', ' ').Trim()
      [Console]::Error.WriteLine("Helpers: the compiled $name helper could not be kept ($why), so it is compiled again at " +
        'every start. The window opens 1 to 2 seconds slower.')
    } finally {
      Remove-Item -Force -ErrorAction SilentlyContinue -LiteralPath $made, "$dll.$PID.tmp"
    }
  }
  Add-Type @using
}
