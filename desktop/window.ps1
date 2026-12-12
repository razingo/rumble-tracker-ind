# The tracker's window and tray icon in one process (Windows Forms, the page in WebView2), started by
# desktop/launcher.cjs. The window has a title bar of its own, in the page's look. It is built when it's opened and
# disposed when it's closed, so the tracker in the tray doesn't keep a browser engine running.
# To the launcher, one line each on standard output: "closed" (the user closed the window),
# "quit" (Quit the tracker), "shutdown" (Windows is signing out or shutting down), "game 1" / "game 0" (whether
# Warcraft Rumble runs; sent when it changes), "no-webview <reason>" (WebView2 can't run, so instead of the window and
# tray icon it shows how to install WebView2; for the log), "no-webview-closed" (that was closed: the tracker stops).
# From the launcher, one line each on standard input: "show" (open the window, or bring it to the front).
# With the page: the close button sends it "close?", and the window closes when it answers "close". It answers "asking"
# while it asks what closing should do, and "stay" when that was canceled. A page that doesn't answer (still loading)
# lets the window close after CLOSE_WAIT.
# Environment: RT_TITLE, RT_AUMID (app ID for the taskbar), RT_PAGE (the page's address), RT_DATA (data folder), RT_EXE
# (icon), RT_PARENT (tracker process id), RT_GAME (the game's process name), RT_LIB (folder with the WebView2
# libraries), RT_PROFILE (WebView2's data folder), RT_CACHE (the folder to keep the compiled helpers below in) and
# RT_HELPERS (desktop/helpers.ps1, which compiles them), RT_SHOW ("1": open the window right away), RT_CHECK (build
# everything without showing it, for the tests; RT_AREA with it is a screen's working area; RT_THROW errors to throw in
# an event; RT_VERSION a WebView2 version in place of this PC's; RT_SHOT with it is a file to save a picture of the tray
# icon's menu in), RT_FONT (the title
# bar's font file; Segoe UI without it), RT_FONT_TEXT (the tray menu's font file, the page's for text), RT_LOOK (the
# tracker's look, as desktop/look.cjs gives it to a script: the colors by name and the sizes of text in points), RT_TALK
# (the words named above and how long a page is waited for, as desktop/talk.cjs gives them to a script: this file
# writes none of them out). RUMBLE_WINDOW_DEBUG=1 turns the browser's own tools back on (devtools, its menu and keys).
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
# What is written to the launcher is UTF-8, which is how it reads it: a folder's name in a reason can have any letters.
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
# The colors here are the tracker's look (desktop/look.cjs), which the launcher hands over: none is written in this
# file.
if (-not $env:RT_LOOK) { throw 'The look is not given (RT_LOOK).' }
$look = $env:RT_LOOK | ConvertFrom-Json
function Get-Hue($name) { [System.Drawing.ColorTranslator]::FromHtml($look.colors.$name) }
# The words said to the page and to the launcher (desktop/talk.cjs), handed over the same way.
if (-not $env:RT_TALK) { throw 'The words are not given (RT_TALK).' }
$talk = $env:RT_TALK | ConvertFrom-Json
$toPage = $talk.page; $toLauncher = $talk.window
function Say($m) { [Console]::Out.WriteLine($m); [Console]::Out.Flush() }
# An error inside an event (a click, the 100 ms timer) is told to the launcher and the window goes on, in place of
# .NET's own pop-up about it. Each different one is told once, and no more than ten, so a timer can't fill the log.
# (before any control exists, which is when this can still be set)
$script:told = @{}
[System.Windows.Forms.Application]::SetUnhandledExceptionMode('CatchException')
[System.Windows.Forms.Application]::add_ThreadException({
  param($from, $e)
  $why = ($e.Exception.GetBaseException().Message -replace '\s+', ' ').Trim()
  if ($script:told.ContainsKey($why) -or $script:told.Count -ge 10) { return }
  $script:told[$why] = $true
  Say "$($toLauncher.problem) $why"
})

$helpers = @'
using System; using System.Collections.Concurrent; using System.Diagnostics; using System.Runtime.InteropServices;
using System.Threading; using System.Windows.Forms;
// Lines from the launcher, read on their own thread; the window's timer takes them.
public static class RtInput {
  public static readonly ConcurrentQueue<string> Lines = new ConcurrentQueue<string>();
  public static void Start() {
    var t = new Thread(() => { string line; while ((line = Console.In.ReadLine()) != null) Lines.Enqueue(line.Trim()); });
    t.IsBackground = true;
    t.Start();
  }
}
public static class RtWin {
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hwnd, int command);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hwnd);
  [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);
  // DWMWA_USE_IMMERSIVE_DARK_MODE, as the page is dark; older Windows ignores it
  // (the dark title bar is attribute 20 from Windows 10 2004 on and 19 before it, which answers non-zero to 20)
  public static void DarkTitle(IntPtr hwnd) {
    int on = 1;
    if (DwmSetWindowAttribute(hwnd, 20, ref on, 4) != 0) DwmSetWindowAttribute(hwnd, 19, ref on, 4);
  }
  // Started hidden (the launcher starts PowerShell that way), Windows applies that to the first window shown. Showing
  // one hidden once uses that up, so the window itself appears.
  public static void UseUpHiddenStart(IntPtr hwnd) { ShowWindow(hwnd, 0); }
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hwnd);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr hwnd);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, IntPtr process);
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint thread, uint to, bool attach);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  // A minimized window comes back as it was before (SW_RESTORE: maximized stays maximized). Windows lets a program
  // take the foreground only right after the user clicked it: joined for a moment to the input of the window in front,
  // it may. Only when that fails too is the window minimized and restored, which brings it up with a flicker.
  public static void Front(IntPtr hwnd) {
    if (IsIconic(hwnd)) ShowWindow(hwnd, 9); // SW_RESTORE
    if (SetForegroundWindow(hwnd)) return;
    uint mine = GetCurrentThreadId(), front = GetWindowThreadProcessId(GetForegroundWindow(), IntPtr.Zero);
    if (front != 0 && front != mine && AttachThreadInput(mine, front, true)) {
      try {
        BringWindowToTop(hwnd);
        if (SetForegroundWindow(hwnd)) return;
      } finally {
        AttachThreadInput(mine, front, false);
      }
    }
    ShowWindow(hwnd, 6); // SW_MINIMIZE
    ShowWindow(hwnd, 9); // SW_RESTORE
  }
}
// A window without Windows' own title bar and frame: the tracker draws its title bar itself (Add-Caption below). The
// window stays a sizable one to Windows, so resizing by the edges, snapping, maximizing and its shadow work as usual:
// only the frame's room is given to the window's own content, and the pointer is told what is under it.
public class RtFrame : Form {
  [DllImport("user32.dll")] static extern int GetSystemMetrics(int index);
  [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr hwnd);
  [StructLayout(LayoutKind.Sequential)] struct Rect { public int Left, Top, Right, Bottom; }
  public int Grip = 6;          // how far in from an edge the window is resized
  public int CaptionHeight = 36; // the strip on top that drags the window
  protected override void WndProc(ref Message m) {
    if (m.Msg == 0x83 && m.WParam != IntPtr.Zero) { // WM_NCCALCSIZE: no frame around the content
      if (IsZoomed(Handle)) {
        // a maximized window reaches past the screen by its frame's width
        var r = (Rect)Marshal.PtrToStructure(m.LParam, typeof(Rect));
        int f = GetSystemMetrics(32) + GetSystemMetrics(92); // SM_CXSIZEFRAME + SM_CXPADDEDBORDER
        r.Left += f; r.Top += f; r.Right -= f; r.Bottom -= f;
        Marshal.StructureToPtr(r, m.LParam, false);
      }
      m.Result = IntPtr.Zero;
      return;
    }
    if (m.Msg == 0x84) { // WM_NCHITTEST: an edge, a corner, the title bar or the content
      long l = m.LParam.ToInt64();
      var p = PointToClient(new System.Drawing.Point((short)(l & 0xFFFF), (short)((l >> 16) & 0xFFFF)));
      int g = IsZoomed(Handle) ? 0 : Grip, w = ClientSize.Width, h = ClientSize.Height;
      bool left = p.X < g, right = p.X >= w - g, top = p.Y < g, bottom = p.Y >= h - g;
      m.Result = (IntPtr)(top && left ? 13 : top && right ? 14 : bottom && left ? 16 : bottom && right ? 17
        : left ? 10 : right ? 11 : top ? 12 : bottom ? 15 : p.Y < CaptionHeight ? 2 : 1);
      return;
    }
    if (m.Msg == 0x86) m.LParam = (IntPtr)(-1); // WM_NCACTIVATE: Windows draws no frame of its own
    base.WndProc(ref m);
  }
}
// The title bar's strip: the pointer goes through it to the window, which drags by it; its buttons take their clicks.
public class RtCaption : Panel {
  public RtCaption() { DoubleBuffered = true; ResizeRedraw = true; }
  protected override void WndProc(ref Message m) {
    if (m.Msg == 0x84) { m.Result = (IntPtr)(-1); return; } // HTTRANSPARENT
    base.WndProc(ref m);
  }
}
// The window runs in powershell.exe, so the taskbar would show it as PowerShell. Giving it the tracker's app ID groups
// it with the Start menu shortcut, which has the tracker's name and icon; the icon and the command to start it again
// (for pinning) come along for when the shortcut isn't there yet.
public static class RtTaskbar {
  [StructLayout(LayoutKind.Sequential)] struct PropertyKey { public Guid Format; public int Id; }
  [StructLayout(LayoutKind.Sequential)] struct PropVariant { public ushort Type; ushort r1, r2, r3; public IntPtr Value; IntPtr Value2; }
  [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPropertyStore {
    void GetCount(out uint count);
    void GetAt(uint index, out PropertyKey key);
    void GetValue(ref PropertyKey key, out PropVariant value);
    void SetValue(ref PropertyKey key, ref PropVariant value);
    void Commit();
  }
  [DllImport("shell32.dll")] static extern int SHGetPropertyStoreForWindow(IntPtr hwnd, ref Guid iid, out IPropertyStore store);
  [DllImport("ole32.dll")] static extern int PropVariantClear(ref PropVariant value);
  static readonly Guid AppUserModel = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3");
  const int ID = 5, RELAUNCH_COMMAND = 2, RELAUNCH_ICON = 3, RELAUNCH_NAME = 4;

  static void Set(IPropertyStore store, int id, string text) {
    var key = new PropertyKey { Format = AppUserModel, Id = id };
    var value = new PropVariant();
    if (text != null) { value.Type = 31; value.Value = Marshal.StringToCoTaskMemUni(text); } // VT_LPWSTR
    try { store.SetValue(ref key, ref value); } finally { PropVariantClear(ref value); }
  }
  static void SetAll(IntPtr hwnd, string id, string command, string icon, string name) {
    var iid = typeof(IPropertyStore).GUID;
    IPropertyStore store;
    Marshal.ThrowExceptionForHR(SHGetPropertyStoreForWindow(hwnd, ref iid, out store));
    try {
      // the ID last when setting and first when clearing, so it never stands without the others
      if (id == null) Set(store, ID, null);
      Set(store, RELAUNCH_COMMAND, command);
      Set(store, RELAUNCH_ICON, icon);
      Set(store, RELAUNCH_NAME, name);
      if (id != null) Set(store, ID, id);
    } finally { Marshal.ReleaseComObject(store); }
  }
  public static void Identify(IntPtr hwnd, string id, string exe, string name) {
    SetAll(hwnd, id, "\"" + exe + "\"", exe + ",0", name);
  }
  // Windows asks for these to be removed before the window goes
  public static void Forget(IntPtr hwnd) { SetAll(hwnd, null, null, null, null); }
}
// When Windows signs out or shuts down, the tracker is told so it can write its backup and stop, and it gets up to 15
// seconds for that, with a reason Windows shows while it waits. A hidden top-level window receives WM_ENDSESSION.
public class RtEndSession : NativeWindow {
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool ShutdownBlockReasonCreate(IntPtr hwnd, string reason);
  [DllImport("user32.dll")] static extern bool ShutdownBlockReasonDestroy(IntPtr hwnd);
  public const int WaitMs = 15000;
  int parent;
  public static string Word; // what the launcher is told (set once this is loaded)
  public RtEndSession(int parent) { this.parent = parent; CreateHandle(new CreateParams()); }
  protected override void WndProc(ref Message m) {
    if (m.Msg == 0x16 && m.WParam != IntPtr.Zero) {
      Console.Out.WriteLine(Word); Console.Out.Flush();
      try { ShutdownBlockReasonCreate(Handle, "Rumble Collection Tracker is saving your data."); } catch {}
      var sw = Stopwatch.StartNew();
      while (sw.ElapsedMilliseconds < WaitMs) { try { Process.GetProcessById(parent).Dispose(); } catch { break; } Thread.Sleep(100); }
      try { ShutdownBlockReasonDestroy(Handle); } catch {}
    }
    base.WndProc(ref m);
  }
}
// The colors of the tray icon's menu: the page's dark and its lines, in place of Windows' own. They are set from the
// look once this is loaded.
public class RtMenuColors : ProfessionalColorTable {
  public static System.Drawing.Color Dark, Line, Over, Edge;
  public override System.Drawing.Color ToolStripDropDownBackground { get { return Dark; } }
  public override System.Drawing.Color ImageMarginGradientBegin { get { return Dark; } }
  public override System.Drawing.Color ImageMarginGradientMiddle { get { return Dark; } }
  public override System.Drawing.Color ImageMarginGradientEnd { get { return Dark; } }
  public override System.Drawing.Color MenuBorder { get { return Line; } }
  public override System.Drawing.Color MenuItemBorder { get { return Edge; } }
  public override System.Drawing.Color MenuItemSelected { get { return Over; } }
  public override System.Drawing.Color MenuItemSelectedGradientBegin { get { return Over; } }
  public override System.Drawing.Color MenuItemSelectedGradientEnd { get { return Over; } }
  public override System.Drawing.Color SeparatorDark { get { return Line; } }
  public override System.Drawing.Color SeparatorLight { get { return Line; } }
}
// Draws the menu's text itself, with GDI+: a font that comes from a file is not one Windows' own text drawing knows.
public class RtMenuRenderer : ToolStripProfessionalRenderer {
  public RtMenuRenderer() : base(new RtMenuColors()) { RoundedEdges = false; }
  protected override void OnRenderItemText(ToolStripItemTextRenderEventArgs e) {
    e.Graphics.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
    using (var brush = new System.Drawing.SolidBrush(e.Item.ForeColor))
    using (var format = new System.Drawing.StringFormat(System.Drawing.StringFormatFlags.NoWrap)) {
      format.LineAlignment = System.Drawing.StringAlignment.Center;
      var r = e.Item.ContentRectangle;
      e.Graphics.DrawString(e.Text, e.TextFont, brush, new System.Drawing.RectangleF(e.TextRectangle.X, r.Y, r.Width, r.Height), format);
    }
  }
}
'@
# compiled once and kept in the user's temporary folder (desktop/helpers.ps1)
$helpersScript = if ($env:RT_HELPERS) { $env:RT_HELPERS } else { Join-Path (Split-Path -Parent $env:RT_SCRIPT) 'helpers.ps1' }
. ([ScriptBlock]::Create([IO.File]::ReadAllText($helpersScript)))
Use-Helpers 'window' $helpers @('System.Windows.Forms', 'System.Drawing')
[RtMenuColors]::Dark = Get-Hue 'panel-2'; [RtMenuColors]::Line = Get-Hue 'line'
[RtMenuColors]::Over = Get-Hue 'chip'; [RtMenuColors]::Edge = Get-Hue 'chip-edge'
[RtEndSession]::Word = $toLauncher.shutdown

$lib = $env:RT_LIB
$script:webview = $null # why WebView2 can't run, once that's known; $null while it may
$script:webviewLoaded = $false
# WebView2Loader.dll is built for one kind of processor: the x64 one is with the other libraries, the ARM64 one in
# arm64 beside them. Windows' own PowerShell, which runs this, is of the PC's kind, so what it runs as is asked.
$arch = if ($env:RT_ARCH) { $env:RT_ARCH } else { [string][System.Runtime.InteropServices.RuntimeInformation]::ProcessArchitecture }
$loader = if ($arch -eq 'Arm64') { Join-Path $lib 'arm64' } else { $lib }
try {
  # (by -LiteralPath: -Path would take [ and ] in the folder's name for a pattern)
  Add-Type -LiteralPath (Join-Path $lib 'Microsoft.Web.WebView2.Core.dll')
  Add-Type -LiteralPath (Join-Path $lib 'Microsoft.Web.WebView2.WinForms.dll')
  # WebView2Loader.dll is next to them, not next to powershell.exe where Windows would look for it
  [Microsoft.Web.WebView2.Core.CoreWebView2Environment]::SetLoaderDllFolderPath($loader)
  $script:webviewLoaded = $true
} catch {
  $script:webview = $_.Exception.Message
}

# The oldest WebView2 the tracker's page works in (its styles use color-mix, which Chromium 111 brought).
$OLDEST_WEBVIEW2 = 111
# Whether WebView2 is installed, new enough and can run; checked at start and again each time the window is to open.
function Test-WebView {
  if (-not $script:webviewLoaded) { return $false }
  $script:oldVersion = $null
  try {
    # ("111.0.1661.41", with " beta" or the like after it for a preview channel)
    $version = [Microsoft.Web.WebView2.Core.CoreWebView2Environment]::GetAvailableBrowserVersionString()
    if ($env:RT_VERSION) { $version = $env:RT_VERSION }
    if ([int]($version -split '\.')[0] -lt $OLDEST_WEBVIEW2) {
      $script:oldVersion = $version
      $script:webview = "version $version is older than $OLDEST_WEBVIEW2"
      return $false
    }
    $script:webview = $null
    return $true
  } catch {
    $script:webview = $_.Exception.Message
    return $false
  }
}
[System.Windows.Forms.Application]::EnableVisualStyles()

# The exe's icon, or a drawn one when it can't be read (running from source)
try {
  $icon = [System.Drawing.Icon]::ExtractAssociatedIcon($env:RT_EXE)
} catch {
  $bmp = New-Object System.Drawing.Bitmap 32, 32
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'AntiAliasGridFit'
  $g.FillEllipse((New-Object System.Drawing.SolidBrush (Get-Hue 'gold-2')), 1, 1, 30, 30)
  $g.DrawEllipse((New-Object System.Drawing.Pen (Get-Hue 'gold-edge'), 2), 2, 2, 28, 28)
  $font = New-Object System.Drawing.Font('Segoe UI', 17, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
  $sf = New-Object System.Drawing.StringFormat; $sf.Alignment = 'Center'; $sf.LineAlignment = 'Center'
  $ink = New-Object System.Drawing.SolidBrush (Get-Hue 'on-gold')
  $g.DrawString('R', $font, $ink, (New-Object System.Drawing.RectangleF 0, 1, 32, 32), $sf)
  $g.Dispose()
  $icon = [System.Drawing.Icon]::FromHandle($bmp.GetHicon())
}
$background = Get-Hue 'back'

# The window's own title bar, in the page's look: a dark strip with the icon, the title in gold, and buttons to
# minimize, maximize and close. The strip also is the window's edge on the other three sides, where it is resized.
$frameColor = Get-Hue 'panel-2'
$titleColor = Get-Hue 'gold-1'
$titleLine = Get-Hue 'gold-line'
$titleFont = New-Object System.Drawing.Font('Segoe UI Semibold', 10.5)
try {
  if ($env:RT_FONT -and (Test-Path -LiteralPath $env:RT_FONT)) {
    $script:fonts = New-Object System.Drawing.Text.PrivateFontCollection
    $script:fonts.AddFontFile($env:RT_FONT)
    $titleFont = New-Object System.Drawing.Font($script:fonts.Families[0], 11.5)
  }
} catch {
  # Segoe UI
}
$titleIcon = New-Object System.Drawing.Icon($icon, 16, 16)
$titleBrush = New-Object System.Drawing.SolidBrush $titleColor
$titlePen = New-Object System.Drawing.Pen $titleLine
$titleFormat = New-Object System.Drawing.StringFormat
$titleFormat.LineAlignment = 'Center'; $titleFormat.Trimming = 'EllipsisCharacter'; $titleFormat.FormatFlags = 'NoWrap'
$captionFont = New-Object System.Drawing.Font('Segoe MDL2 Assets', 7.5) # (Windows' own signs for the title bar's buttons)
$EDGE = 5 # px of the window's own edge at the sides and the bottom

function New-Frame($title) {
  $f = New-Object RtFrame
  $f.Text = $title
  $f.Icon = $icon
  $f.BackColor = $frameColor
  $f.Padding = New-Object System.Windows.Forms.Padding($EDGE, 0, $EDGE, $EDGE)
  $f
}

# Adds the title bar to a frame that already holds its content (the content stays the first control).
function Add-Caption($f) {
  $bar = New-Object RtCaption
  $bar.Dock = 'Top'
  $bar.Height = $f.CaptionHeight
  $bar.BackColor = $frameColor
  # (the buttons end above the line under the bar, which so runs the bar's whole width)
  $bar.Padding = New-Object System.Windows.Forms.Padding(0, 0, 0, 1)
  # (what it is drawn with is made once, not at every repaint: the tracker may run for weeks)
  $bar.add_Paint({
    param($s, $e)
    $e.Graphics.TextRenderingHint = 'AntiAliasGridFit'
    $e.Graphics.DrawIcon($titleIcon, (New-Object System.Drawing.Rectangle(8, 10, 16, 16)))
    $room = New-Object System.Drawing.RectangleF(32, 0, ($s.Width - 32 - 3 * 46), $s.Height)
    $e.Graphics.DrawString($s.FindForm().Text, $titleFont, $titleBrush, $room, $titleFormat)
    $e.Graphics.DrawLine($titlePen, 0, ($s.Height - 1), $s.Width, ($s.Height - 1))
  })
  $script:captionTips = New-Object System.Windows.Forms.ToolTip
  # (gone with the window: one is made for each window, and the tracker may open many over weeks)
  $f.add_Disposed({ if ($script:captionTips) { $script:captionTips.Dispose(); $script:captionTips = $null } })
  $button = {
    param($sign, $tip, $over)
    $b = New-Object System.Windows.Forms.Button
    $b.Text = [string][char]$sign
    $b.Font = $captionFont
    $b.Dock = 'Right'; $b.Width = 46; $b.FlatStyle = 'Flat'; $b.TabStop = $false
    $b.FlatAppearance.BorderSize = 0
    $b.FlatAppearance.MouseOverBackColor = Get-Hue $over
    $b.FlatAppearance.MouseDownBackColor = Get-Hue $over
    $b.BackColor = $frameColor
    $b.ForeColor = Get-Hue 'ink'
    $b.AccessibleName = $tip
    # (what the button does, shown on hover too)
    $captionTips.SetToolTip($b, $tip)
    $b
  }
  $min = & $button 0xE921 'Minimize' 'chip'
  $max = & $button 0xE922 'Maximize' 'chip'
  $close = & $button 0xE8BB 'Close' 'close-over'
  $min.add_Click({ $this.FindForm().WindowState = 'Minimized' })
  $max.add_Click({ $w = $this.FindForm(); $w.WindowState = if ($w.WindowState -eq 'Maximized') { 'Normal' } else { 'Maximized' } })
  $close.add_Click({ $this.FindForm().Close() })
  # (docked from the right in the order they are last in the strip)
  $bar.Controls.AddRange(@($min, $max, $close))
  $bar.Tag = $max
  $f.Controls.Add($bar)
  $f.add_TextChanged({ param($s) $s.Controls[1].Invalidate() })
  # maximized, the window has no edge of its own, and the middle button puts it back
  $f.add_Resize({
    param($s)
    $full = $s.WindowState -eq 'Maximized'
    $edge = if ($full) { 0 } else { $EDGE }
    if ($s.Padding.Left -ne $edge) { $s.Padding = New-Object System.Windows.Forms.Padding($edge, 0, $edge, $edge) }
    $s.Controls[1].Tag.Text = [string][char]$(if ($full) { 0xE923 } else { 0xE922 })
    # (maximized, the middle button puts the window back: it says so)
    $tip = if ($full) { 'Restore down' } else { 'Maximize' }
    $s.Controls[1].Tag.AccessibleName = $tip
    if ($script:captionTips) { $script:captionTips.SetToolTip($s.Controls[1].Tag, $tip) }
  })
}

# The window
$script:form = $null
$script:firstShow = $true
$script:closeAsked = $null # when the page was asked whether the window may close, while it hasn't answered
$script:closeAgreed = $false # the page agreed (or didn't answer in time), so the next close goes ahead
$script:closeNow = $false # the page answered "close"
$CLOSE_WAIT = [int]$talk.closeWait # ms a page is waited for

function Test-TrackerPage($uri) {
  try { return ([Uri]$uri).GetLeftPart('Authority') -eq ([Uri]$env:RT_PAGE).GetLeftPart('Authority') } catch { return $false }
}

function Open-WebLink($uri) {
  try {
    $u = [Uri]$uri
    if ($u.Scheme -eq 'https' -or $u.Scheme -eq 'http') { Start-Process $u.AbsoluteUri }
  } catch {
    # not a link
  }
}

function Close-TrackerWindow {
  $script:closeAsked = $null
  $script:closeNow = $false
  $script:closeAgreed = $true
  if ($script:form) { $script:form.Close() }
}

# The window's first size and place in `$area`, a screen's working area: 1440 x 900 in its middle where that fits,
# else as large as the area. The smallest size leaves room for the page's minimum width (1280 px, style.css) and its
# scrollbar inside the window's edges, as far as the screen is that wide: where it isn't, the page scrolls sideways.
function Get-FirstBounds($area) {
  $scrollbar = [System.Windows.Forms.SystemInformation]::VerticalScrollBarWidth
  $width = [Math]::Min(1440, $area.Width)
  $height = [Math]::Min(900, $area.Height)
  [pscustomobject]@{
    Bounds = New-Object System.Drawing.Rectangle(($area.X + [int](($area.Width - $width) / 2)),
      ($area.Y + [int](($area.Height - $height) / 2)), $width, $height)
    Minimum = New-Object System.Drawing.Size(([Math]::Min(1280 + $scrollbar + 2 * $EDGE, $area.Width)), ([Math]::Min(600, $area.Height)))
  }
}
function Set-FirstBounds($f, $area) {
  $first = Get-FirstBounds $area
  $f.MinimumSize = $first.Minimum
  $f.StartPosition = 'Manual'
  $f.Bounds = $first.Bounds
}

function New-TrackerWindow {
  $f = New-Frame $env:RT_TITLE
  # (the screen the mouse is on, where the player just clicked)
  Set-FirstBounds $f ([System.Windows.Forms.Screen]::FromPoint([System.Windows.Forms.Cursor]::Position)).WorkingArea
  $view = New-Object Microsoft.Web.WebView2.WinForms.WebView2
  $view.Dock = 'Fill'
  $view.DefaultBackgroundColor = $background
  $view.CreationProperties = New-Object Microsoft.Web.WebView2.WinForms.CoreWebView2CreationProperties
  $view.CreationProperties.UserDataFolder = $env:RT_PROFILE
  $f.Controls.Add($view)
  Add-Caption $f
  $view.add_CoreWebView2InitializationCompleted({
    param($s, $e)
    if (-not $e.IsSuccess) {
      $script:webview = $e.InitializationException.Message
      $script:form.Close()
      Show-WebViewHelp
      return
    }
    $core = $s.CoreWebView2
    $core.Settings.IsStatusBarEnabled = $false
    # Only the tracker's page shows here, so the browser's own tools are off: no devtools, no saved form entries or
    # passwords, and no browser keys (F5 still reloads: the page does that itself, web/scripts/app.js). Its menu shows
    # only in text fields, for copy and paste. RUMBLE_WINDOW_DEBUG=1 turns them back on.
    $debug = $env:RUMBLE_WINDOW_DEBUG -eq '1'
    $core.Settings.AreDevToolsEnabled = $debug
    $core.Settings.IsGeneralAutofillEnabled = $false
    $core.Settings.IsPasswordAutosaveEnabled = $false
    $core.Settings.AreBrowserAcceleratorKeysEnabled = $debug
    if (-not $debug) {
      $core.add_ContextMenuRequested({ param($c, $m) if (-not $m.ContextMenuTarget.IsEditable) { $m.Handled = $true } })
    }
    $core.add_DocumentTitleChanged({ param($c) $script:form.Text = $c.DocumentTitle })
    # The window shows only the tracker's page. Links meant for a new window (window.open, target=_blank) and any other
    # site open in the default browser, and only when they're web links.
    $core.add_NewWindowRequested({ param($c, $r) $r.Handled = $true; Open-WebLink $r.Uri })
    $core.add_NavigationStarting({
      param($c, $n)
      if (-not (Test-TrackerPage $n.Uri)) { $n.Cancel = $true; Open-WebLink $n.Uri }
    })
    # the page closes itself after Quit
    $core.add_WindowCloseRequested({ $script:closeNow = $true })
    $core.add_WebMessageReceived({
      param($c, $m)
      if (-not (Test-TrackerPage $m.Source)) { return }
      $said = $m.TryGetWebMessageAsString()
      # closed by the timer, not inside WebView2's own event
      if ($said -ceq $toPage.close) { $script:closeNow = $true }
      elseif ($said -ceq $toPage.asking -or $said -ceq $toPage.stay) { $script:closeAsked = $null }
    })
  })
  $f.add_Shown({ param($s) $s.Controls[0].Source = [Uri]$env:RT_PAGE })
  # The close button asks the page first, which may ask what closing should do (web/scripts/closing.js)
  $f.add_FormClosing({
    param($s, $e)
    if ($e.CloseReason -ne 'UserClosing' -or $script:closeAgreed) { return }
    $core = $s.Controls[0].CoreWebView2
    if (-not $core) { return }
    $e.Cancel = $true
    if (-not $script:closeAsked) { $script:closeAsked = [DateTime]::UtcNow }
    $core.PostWebMessageAsString($toPage.ask)
  })
  $f.add_FormClosed({
    param($s, $e)
    $script:form = $null
    $script:closeAsked = $null
    $script:closeAgreed = $false
    $s.Dispose()
    # closed by the user (not by Windows or a quit): the tracker decides whether to keep running
    if ($e.CloseReason -eq 'UserClosing' -and -not $script:webview) { Say $toLauncher.closed }
  })
  $f
}

function Show-Form($f) {
  if ($env:RT_AUMID) {
    try {
      [RtTaskbar]::Identify($f.Handle, $env:RT_AUMID, $env:RT_EXE, $env:RT_TITLE)
      $f.add_HandleDestroyed({ param($s) try { [RtTaskbar]::Forget($s.Handle) } catch {} })
    } catch {
      # the window still works, shown as PowerShell's
    }
  }
  if ($script:firstShow) {
    $script:firstShow = $false
    [RtWin]::UseUpHiddenStart($f.Handle)
  }
  $f.Show()
  $f.Activate()
}

# (a window minimized while maximized comes back maximized: RtWin's Front restores it as it was)
function Show-Front($f) {
  [RtWin]::Front($f.Handle)
  $f.Activate()
}

# Without WebView2 there's no window, and the tracker doesn't open the page in a browser or stay in the tray: this
# pop-up says how to install WebView2, and closing it stops the tracker.
$WEBVIEW2_PAGE = 'https://developer.microsoft.com/microsoft-edge/webview2/'
$script:help = $null
function New-WebViewHelp {
  $ink = Get-Hue 'ink'
  $f = New-Object System.Windows.Forms.Form
  $f.Text = $env:RT_TITLE
  $f.Icon = $icon
  $f.FormBorderStyle = 'FixedDialog'
  $f.MaximizeBox = $false
  $f.MinimizeBox = $false
  $f.StartPosition = 'CenterScreen'
  $f.BackColor = $background
  $f.ForeColor = $ink
  $f.Font = New-Object System.Drawing.Font('Segoe UI', 10)
  $f.AutoSize = $true
  $f.AutoSizeMode = 'GrowAndShrink'
  $panel = New-Object System.Windows.Forms.FlowLayoutPanel
  $panel.FlowDirection = 'TopDown'
  $panel.WrapContents = $false
  $panel.AutoSize = $true
  $panel.Padding = New-Object System.Windows.Forms.Padding(20, 16, 20, 16)
  $f.Controls.Add($panel)
  $text = {
    param($t, $color = $ink, $style = 'Regular', $size = 10)
    $l = New-Object System.Windows.Forms.Label
    $l.Text = $t
    $l.AutoSize = $true
    $l.MaximumSize = New-Object System.Drawing.Size(520, 0)
    $l.ForeColor = $color
    $l.Font = New-Object System.Drawing.Font('Segoe UI', $size, [System.Drawing.FontStyle]$style)
    $l.Margin = New-Object System.Windows.Forms.Padding(0, 0, 0, 10)
    $panel.Controls.Add($l)
  }
  if ($script:oldVersion) {
    & $text 'Your Microsoft Edge WebView2 is too old' (Get-Hue 'gold-1') 'Bold' 13
    & $text ("The tracker needs WebView2 $OLDEST_WEBVIEW2 or newer to show its window, and this PC has $script:oldVersion. " +
      'Update WebView2, then start the tracker again.')
  } else {
    & $text 'The window needs Microsoft Edge WebView2' (Get-Hue 'gold-1') 'Bold' 13
    & $text ("The tracker shows its window with Microsoft Edge WebView2, which isn't installed on this PC or isn't " +
      "working, so the tracker can't open. Install WebView2, then start the tracker again.")
  }
  & $text ('WebView2 is the free Microsoft part of Windows that shows a web page inside a program window. ' +
    'Closing this window stops the tracker.')
  & $text '1. Open this address in your browser:'
  $row = New-Object System.Windows.Forms.FlowLayoutPanel
  $row.AutoSize = $true
  $row.WrapContents = $false
  $row.Margin = New-Object System.Windows.Forms.Padding(0, 0, 0, 10)
  $link = New-Object System.Windows.Forms.TextBox
  $link.Text = $WEBVIEW2_PAGE
  $link.ReadOnly = $true
  $link.Width = 400
  # buttons in the page's colors: gold for the main one, dark blue for the other
  $button = {
    param($label, $back, $fore, $border)
    $b = New-Object System.Windows.Forms.Button
    $b.Text = $label
    $b.AutoSize = $true
    $b.FlatStyle = 'Flat'
    $b.BackColor = Get-Hue $back
    $b.ForeColor = Get-Hue $fore
    $b.FlatAppearance.BorderColor = Get-Hue $border
    $b.Font = New-Object System.Drawing.Font('Segoe UI Semibold', 10)
    $b.Padding = New-Object System.Windows.Forms.Padding(10, 2, 10, 2)
    $b.Cursor = 'Hand'
    $b
  }
  $copy = & $button 'Copy' 'chip' 'ink' 'chip-edge'
  $copy.add_Click({ [System.Windows.Forms.Clipboard]::SetText($WEBVIEW2_PAGE); $this.Text = 'Copied' })
  $row.Controls.AddRange(@($link, $copy))
  $panel.Controls.Add($row)
  & $text ('2. Under Evergreen Bootstrapper, click Download, then run the downloaded file. For a PC with no internet, ' +
    'download the Evergreen Standalone Installer (x64, or ARM64 on an ARM PC) on another PC and run it on this one.')
  & $text '3. Start the tracker again.'
  & $text "If Windows does not let you install it, ask the PC's administrator."
  $ok = & $button 'Close the tracker' 'gold-2' 'on-gold' 'gold-3'
  $ok.add_Click({ $this.FindForm().Close() })
  $panel.Controls.Add($ok)
  $f.AcceptButton = $ok
  $f.ActiveControl = $ok
  $f.add_HandleCreated({ param($s) [RtWin]::DarkTitle($s.Handle) })
  $f.add_FormClosed({
    param($s)
    $script:help = $null
    $s.Dispose()
    Say $toLauncher.noWebviewClosed
    [System.Windows.Forms.Application]::Exit()
  })
  $f
}

function Show-WebViewHelp {
  Say "$($toLauncher.noWebview) $script:webview"
  $tray.Visible = $false
  if ($script:help) { Show-Front $script:help; return }
  $script:help = New-WebViewHelp
  Show-Form $script:help
}

function Show-TrackerWindow {
  if ($script:form) { Show-Front $script:form; return }
  if (-not (Test-WebView)) { Show-WebViewHelp; return }
  $script:form = New-TrackerWindow
  Show-Form $script:form
}

# The tray icon
$tray = New-Object System.Windows.Forms.NotifyIcon
$tray.Icon = $icon
$tray.Text = $env:RT_TITLE
# Its menu looks like the page: dark, with the page's text color, and the first entry in gold
$menu = New-Object System.Windows.Forms.ContextMenuStrip
$menu.Renderer = New-Object RtMenuRenderer
$menu.ShowImageMargin = $false
$menu.BackColor = Get-Hue 'panel-2'
$menu.ForeColor = Get-Hue 'ink'
# (the page's text font when its file is given, at the page's size)
$menu.Font = New-Object System.Drawing.Font('Segoe UI Semibold', [single]$look.points.text)
try {
  if ($env:RT_FONT_TEXT -and (Test-Path -LiteralPath $env:RT_FONT_TEXT)) {
    $script:menuFonts = New-Object System.Drawing.Text.PrivateFontCollection
    $script:menuFonts.AddFontFile($env:RT_FONT_TEXT)
    $menu.Font = New-Object System.Drawing.Font($script:menuFonts.Families[0], [single]$look.points.text)
  }
} catch {
  # Segoe UI
}
$open = $menu.Items.Add('Open tracker')
$open.Font = New-Object System.Drawing.Font($menu.Font, [System.Drawing.FontStyle]::Bold)
$folder = $menu.Items.Add("Open the tracker's folder")
[void]$menu.Items.Add('-')
$quit = $menu.Items.Add('Quit the tracker')
foreach ($item in @($open, $folder, $quit)) {
  $item.ForeColor = $menu.ForeColor
  $item.Padding = New-Object System.Windows.Forms.Padding(6, 4, 6, 4)
}
$open.ForeColor = Get-Hue 'gold-1'
$open.add_Click({ Show-TrackerWindow })
# (Explorer by its full path, not the first explorer.exe the search path finds; given a folder that is gone, it would
# open another one in its place, so that is said instead)
$folder.add_Click({
  if (Test-Path -LiteralPath $env:RT_DATA -PathType Container) {
    Start-Process (Join-Path $env:SystemRoot 'explorer.exe') -ArgumentList ('"' + $env:RT_DATA + '"')
  } else {
    $tray.ShowBalloonTip(8000, $env:RT_TITLE, "The tracker's folder is not there any more: $env:RT_DATA", 'Warning')
  }
})
$quit.add_Click({ $tray.Visible = $false; Say $toLauncher.quit; [System.Windows.Forms.Application]::Exit() })
$tray.add_MouseClick({ param($s, $e) if ($e.Button -eq 'Left') { Show-TrackerWindow } })
$tray.ContextMenuStrip = $menu

$parent = [int]$env:RT_PARENT
$endSession = New-Object RtEndSession $parent

if ($env:RT_CHECK) {
  # (with RT_SHOT, a file's path: what the tray icon's menu looks like is saved there, drawn off the screen)
  if ($env:RT_SHOT) {
    $menu.Show(-4000, -4000)
    [System.Windows.Forms.Application]::DoEvents()
    $picture = New-Object System.Drawing.Bitmap($menu.Width, $menu.Height)
    $menu.DrawToBitmap($picture, (New-Object System.Drawing.Rectangle(0, 0, $menu.Width, $menu.Height)))
    $picture.Save($env:RT_SHOT, [System.Drawing.Imaging.ImageFormat]::Png)
    $picture.Dispose()
    $menu.Close()
  }
  if (-not (Test-WebView)) {
    "webview: $script:webview"
    $help = New-WebViewHelp
    # (with RT_VERSION, a WebView2 version in place of this PC's: what the help window says is written out too)
    if ($env:RT_VERSION) { foreach ($c in $help.Controls[0].Controls) { if ($c -is [System.Windows.Forms.Label]) { "help: $($c.Text)" } } }
    $help.Dispose()
    'help built'
  } else { 'built' }
  if ($env:RT_ARCH) { "loader $loader" }
  # (with RT_AREA, "x,y,width,height" of a screen's working area: where the window would open on it)
  if ($env:RT_AREA) {
    $a = [int[]]($env:RT_AREA -split ',')
    $first = Get-FirstBounds (New-Object System.Drawing.Rectangle($a[0], $a[1], $a[2], $a[3]))
    $r = $first.Bounds; $m = $first.Minimum
    "bounds $($r.X) $($r.Y) $($r.Width) $($r.Height) min $($m.Width) $($m.Height)"
  }
  # (with RT_THROW, "|" between them: an event throws each, to try what is told of it)
  if ($env:RT_THROW) {
    $script:toThrow = New-Object System.Collections.Queue
    foreach ($why in $env:RT_THROW.Split('|')) { $script:toThrow.Enqueue($why) }
    $thrower = New-Object System.Windows.Forms.Timer
    $thrower.Interval = 1
    $thrower.add_Tick({
      if ($script:toThrow.Count) { throw $script:toThrow.Dequeue() }
    })
    $thrower.Start()
    $until = [DateTime]::UtcNow.AddSeconds(10)
    while ($script:toThrow.Count -and [DateTime]::UtcNow -lt $until) { [System.Windows.Forms.Application]::DoEvents() }
    $thrower.Dispose()
    'went on'
  }
  $tray.Dispose()
  exit 0
}

# Commands from the launcher and the page's answer, often; and every 2 seconds: exit when the tracker has ended, and
# report a change in whether Warcraft Rumble runs.
[RtInput]::Start()
$script:lastGame = ''
$script:ticks = 0
$mySession = [System.Diagnostics.Process]::GetCurrentProcess().SessionId
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 100
$timer.add_Tick({
  $line = $null
  while ([RtInput]::Lines.TryDequeue([ref]$line)) { if ($line -ceq $toLauncher.show) { Show-TrackerWindow } }
  if ($script:closeNow -or ($script:closeAsked -and ([DateTime]::UtcNow - $script:closeAsked).TotalMilliseconds -gt $CLOSE_WAIT)) {
    Close-TrackerWindow
  }
  if (++$script:ticks % 20) { return }
  # (what is found is let go of at once, not left for .NET to collect)
  try { [System.Diagnostics.Process]::GetProcessById($parent).Dispose() }
  catch { $tray.Visible = $false; [System.Windows.Forms.Application]::Exit(); return }
  # (only the player's own session: another signed-in user's game on a shared PC is not theirs)
  $found = [System.Diagnostics.Process]::GetProcessesByName($env:RT_GAME)
  $mine = @($found | Where-Object { $_.SessionId -eq $mySession })
  $game = if ($mine.Length) { $toLauncher.gameOn } else { $toLauncher.gameOff }
  foreach ($p in $found) { $p.Dispose() }
  if ($game -ne $script:lastGame) { $script:lastGame = $game; Say $game }
})
$timer.Start()
if (Test-WebView) {
  $tray.Visible = $true
  if ($env:RT_SHOW -eq '1') { Show-TrackerWindow }
} else {
  Show-WebViewHelp
}
[System.Windows.Forms.Application]::Run()
$tray.Dispose()
