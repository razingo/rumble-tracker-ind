# Where a running program's file is right now, run by desktop/launcher.cjs right before an update and an uninstall. A
# running exe can be moved or renamed; the path it started with is then a file that is not there, while Windows still
# knows the real one (QueryFullProcessImageName). Writes that path, or nothing when Windows does not say.
# Environment: RT_PID (the program's process id).
$ErrorActionPreference = 'Stop'
Add-Type -Namespace RtFresh -Name Image -MemberDefinition '
  [DllImport("kernel32.dll")] public static extern IntPtr OpenProcess(uint access, bool inherit, int id);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
  public static extern bool QueryFullProcessImageName(IntPtr process, int flags, System.Text.StringBuilder name, ref int size);
  [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr handle);'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
$h = [RtFresh.Image]::OpenProcess(0x1000, $false, [int]$env:RT_PID)
try {
  $name = New-Object System.Text.StringBuilder 2048
  $size = 2048
  if ([RtFresh.Image]::QueryFullProcessImageName($h, 0, $name, [ref]$size)) { [Console]::Out.Write($name.ToString()) }
} finally {
  [void][RtFresh.Image]::CloseHandle($h)
}
