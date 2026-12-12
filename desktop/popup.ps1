# The launcher's own pop-ups (desktop/launcher.cjs), shown before the tracker's page can be: the question of where the
# tracker keeps its files, the wait while they are moved, and messages. They look like the page's pop-ups: a dark box
# without Windows' frame, a gold title, the text in a lighter card, a gold button. The title drags the window.
# Environment: RT_KIND (ask, wait or message), RT_TITLE (the taskbar's name), RT_HEAD (the title), RT_TEXT, RT_LOOK
# (the tracker's look, as desktop/look.cjs gives it to a script: the colors by name and the sizes of text in points),
# RT_FONT and RT_FONT_TEXT (the files of the title's font and the text's; Segoe UI without them), for ask RT_PICKER
# (the folder pickers' rules, as desktop/picker.cjs gives them to a script), RT_FOLDER (the
# folder filled in) and RT_PROBLEM (why the last answer would not do), and for message RT_BUTTONS (the buttons'
# labels with | between them, the main one first; OK without it), and for wait RT_SHOW_AT (when it may show, in ms
# since 1970: a wait that ends sooner closes it unseen). RT_OWNER is the window program's process ID: the pop-up shows
# on the screen of the tracker's window while it is open, else where the mouse is. RT_CHECK builds the pop-up without
# showing it and prints "built" (for the tests); with RT_SHOT, the start of a file's path, it also saves what it
# looks like there as -<kind>.png, and for ask the folder picker's. For ask, RT_CHECK as "note" also prints what is said
# of the open folder, and as "folders" also prints the folders listed, one to a line, and as "make" it makes a folder
# named RT_NEW in the one open and prints what the picker says to that.
# Prints what was pressed: "ok <folder>" for ask, "ok <the button's number, from 0>" for a message with RT_BUTTONS,
# "ok" for a plain message, and "cancel" when it was closed another way. The launcher takes anything else as the
# pop-up not having been shown.
$ProgressPreference = 'SilentlyContinue' # (nothing but the answer is written)
# The answer is written as UTF-8, which is how the launcher reads it: a folder's name can have any letters in it.
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()
Add-Type -Namespace RtPopup -Name Win -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hwnd, int command);
[DllImport("user32.dll")] public static extern bool ReleaseCapture();
[DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr hwnd, int message, IntPtr w, IntPtr l);
[DllImport("user32.dll", CharSet = CharSet.Unicode)]
public static extern IntPtr SendMessage(IntPtr hwnd, int message, IntPtr w, string l);
'@

# The page's colors and sizes, so a pop-up of the launcher's looks like one of the page's: the pop-up and its card,
# the text, the gold of titles and of the main button, the other buttons, and a field. None is written here: they
# are the tracker's look (desktop/look.cjs), which the launcher hands over. Without it nothing is shown, and the
# launcher shows Windows' own pop-up.
if (-not $env:RT_LOOK) { throw 'The look is not given (RT_LOOK).' }
$look = $env:RT_LOOK | ConvertFrom-Json
$color = { param($name) [System.Drawing.ColorTranslator]::FromHtml($look.colors.$name) }
$dark = & $color 'panel-2'; $card = & $color 'panel'; $line = & $color 'line'; $ink = & $color 'ink'
$muted = & $color 'muted'; $warn = & $color 'warn'; $field = & $color 'field'; $fieldLine = & $color 'field-line'
$gold = & $color 'gold-2'; $goldTop = & $color 'gold-1'; $goldLow = & $color 'gold-3'; $goldEdge = & $color 'gold-edge'
$goldLine = & $color 'gold-line'; $onGold = & $color 'on-gold'; $trim = & $color 'trim'
$chipTop = & $color 'chip-top'; $chipLow = & $color 'chip-low'; $chipEdge = & $color 'chip-edge'; $chipOver = & $color 'chip'
$listBack = & $color 'list'
$ptText = [single]$look.points.text; $ptSmall = [single]$look.points.small
$ptTitle = [single]$look.points.title; $ptButton = [single]$look.points.button
# The text is as large as on the page, and semibold as there. The title and the main button are in
# the page's display font and the text in its text font when their files are given (RT_FONT, RT_FONT_TEXT). Only GDI+
# can draw a font from a file: text in one is drawn, or left to a label that draws that way, and what is typed into
# a field stays in Segoe UI.
$text = New-Object System.Drawing.Font('Segoe UI Semibold', $ptText)
$small = New-Object System.Drawing.Font('Segoe UI Semibold', $ptSmall)
$bold = New-Object System.Drawing.Font('Segoe UI', $ptText, [System.Drawing.FontStyle]::Bold)
$title = New-Object System.Drawing.Font('Segoe UI', $ptTitle, [System.Drawing.FontStyle]::Bold)
$typed = $text
$onMain = $bold
$fonts = New-Object System.Drawing.Text.PrivateFontCollection
$fromFile = { param($file)
  if (-not ($file -and (Test-Path -LiteralPath $file))) { return $null }
  $had = @($fonts.Families | ForEach-Object { $_.Name })
  $fonts.AddFontFile($file)
  $fonts.Families | Where-Object { $had -notcontains $_.Name } | Select-Object -First 1
}
try {
  $display = & $fromFile $env:RT_FONT
  if ($display) {
    $title = New-Object System.Drawing.Font($display, $ptTitle)
    $onMain = New-Object System.Drawing.Font($display, $ptButton)
  }
} catch {
  # Segoe UI
}
try {
  $words = & $fromFile $env:RT_FONT_TEXT
  if ($words) {
    $text = New-Object System.Drawing.Font($words, $ptText)
    $small = New-Object System.Drawing.Font($words, $ptSmall)
    $bold = New-Object System.Drawing.Font($words, $ptText, [System.Drawing.FontStyle]::Bold)
  }
} catch {
  # Segoe UI
}
# How much room a text takes, as GDI+ draws it (in `$within` pixels of width, when it may take more than one line)
$measure = [System.Drawing.Graphics]::FromHwnd([IntPtr]::Zero)
function Room($words, $font, $within = 10000) {
  $size = $measure.MeasureString([string]$words, $font, [int]$within)
  New-Object System.Drawing.Size([int][Math]::Ceiling($size.Width), [int][Math]::Ceiling($size.Height))
}
# A label in one of these fonts
function Words($words, $font, $ink) {
  $l = New-Object System.Windows.Forms.Label
  $l.Text = $words; $l.Font = $font; $l.ForeColor = $ink; $l.UseCompatibleTextRendering = $true
  $l
}

# Rounded corners, for the window and what is in it
function Round($control, $radius) {
  $d = $radius * 2; $w = $control.Width; $h = $control.Height
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $p.AddArc(0, 0, $d, $d, 180, 90); $p.AddArc($w - $d, 0, $d, $d, 270, 90)
  $p.AddArc($w - $d, $h - $d, $d, $d, 0, 90); $p.AddArc(0, $h - $d, $d, $d, 90, 90)
  $p.CloseFigure()
  $control.Region = New-Object System.Drawing.Region($p)
}
function RoundPath($r, $radius) {
  $d = [Math]::Min($radius * 2, [Math]::Min($r.Width, $r.Height))
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $p.AddArc($r.X, $r.Y, $d, $d, 180, 90); $p.AddArc($r.Right - $d, $r.Y, $d, $d, 270, 90)
  $p.AddArc($r.Right - $d, $r.Bottom - $d, $d, $d, 0, 90); $p.AddArc($r.X, $r.Bottom - $d, $d, $d, 90, 90)
  $p.CloseFigure()
  $p
}
# The page's two buttons, drawn: the main one gold with the display font (.button), any other a dark pill whose edge
# turns to gold under the mouse (.chip). One that can't be pressed is paler.
$script:mainButtons = New-Object System.Collections.ArrayList
$paintButton = { param($s, $e)
  $g = $e.Graphics
  $g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'AntiAliasGridFit'
  $main = $script:mainButtons.Contains($s)
  $g.Clear($s.Parent.BackColor)
  $r = New-Object System.Drawing.Rectangle(1, 1, ($s.Width - 3), ($s.Height - 3))
  $path = RoundPath $r $(if ($main) { 10 } else { $r.Height / 2 })
  $fill = New-Object System.Drawing.Drawing2D.LinearGradientBrush($s.ClientRectangle, $chipTop, $chipLow, 90.0)
  if ($main) {
    $blend = New-Object System.Drawing.Drawing2D.ColorBlend(3)
    $blend.Colors = @($goldTop, $gold, $goldLow); $blend.Positions = @(0.0, 0.55, 1.0)
    $fill.InterpolationColors = $blend
  }
  $g.FillPath($fill, $path)
  $under = $s.Enabled -and $s.ClientRectangle.Contains($s.PointToClient([System.Windows.Forms.Cursor]::Position))
  $edge = if ($main) { $goldEdge } elseif ($under -or $s.Focused) { $trim } else { $chipEdge }
  $pen = New-Object System.Drawing.Pen($edge, 2)
  $g.DrawPath($pen, $path)
  $words = New-Object System.Drawing.SolidBrush($(if ($main) { $onGold } else { $ink }))
  $middle = New-Object System.Drawing.StringFormat
  $middle.Alignment = 'Center'; $middle.LineAlignment = 'Center'
  $area = New-Object System.Drawing.RectangleF(0, 1, $s.Width, $s.Height)
  $g.DrawString($s.Text, $s.Font, $words, $area, $middle)
  if (-not $s.Enabled) {
    $veil = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(140, $s.Parent.BackColor))
    $g.FillRectangle($veil, $s.ClientRectangle); $veil.Dispose()
  }
  foreach ($used in @($fill, $pen, $words, $middle, $path)) { $used.Dispose() }
}
# A button as wide as its label needs, gold when it is the main one; `$little` for the row of the user's folders
function Button($label, $main, $little) {
  $b = New-Object System.Windows.Forms.Button
  $b.Text = $label; $b.FlatStyle = 'Flat'; $b.FlatAppearance.BorderSize = 0
  $b.Font = if ($main) { $onMain } elseif ($little) { $small } else { $text }
  $wide = (Room $label $b.Font).Width
  $b.Size = if ($little) { New-Object System.Drawing.Size(($wide + 20), 26) }
    else { New-Object System.Drawing.Size([Math]::Max(96, $wide + 36), 34) }
  $b.Cursor = [System.Windows.Forms.Cursors]::Hand
  $b.BackColor = if ($main) { $gold } else { $chipLow }
  if ($main) { [void]$script:mainButtons.Add($b) }
  $b.Add_Paint($paintButton)
  $b.Add_EnabledChanged({ $this.Invalidate() })
  $b
}

$kind = $env:RT_KIND
$width = 540; $pad = 20; $inner = $width - 2 * $pad
$script:pressed = -1 # the number of the button pressed, of a message with RT_BUTTONS
$f = New-Object System.Windows.Forms.Form
$f.Text = $env:RT_TITLE; $f.FormBorderStyle = 'None'; $f.StartPosition = 'CenterScreen'; $f.BackColor = $dark
$f.ForeColor = $ink; $f.Font = $typed; $f.TopMost = $true; $f.KeyPreview = $true
try { $f.Icon = [System.Drawing.Icon]::ExtractAssociatedIcon($env:RT_EXE) } catch {}

$head = New-Object System.Windows.Forms.Label
$head.Text = $env:RT_HEAD; $head.Font = $title; $head.ForeColor = $goldTop; $head.UseCompatibleTextRendering = $true
$head.SetBounds($pad, 12, $inner, 32); $head.TextAlign = 'MiddleLeft'
$under = New-Object System.Windows.Forms.Panel
$under.BackColor = $goldLine; $under.SetBounds(0, 54, $width, 1)
# the title drags the window (WM_NCLBUTTONDOWN on the caption)
$drag = { param($s, $e) if ($e.Button -eq 'Left') { [void][RtPopup.Win]::ReleaseCapture()
  [void][RtPopup.Win]::SendMessage($f.Handle, 0xA1, [IntPtr]2, [IntPtr]::Zero) } }
$head.Add_MouseDown($drag); $f.Add_MouseDown($drag)

# the card with the text, as tall as the text needs; a long text (an error with all its lines) scrolls in it
$LONG = 300
$box = New-Object System.Windows.Forms.Panel
$box.BackColor = $card
$need = Room $env:RT_TEXT $text ($inner - 32)
if ($need.Height -gt $LONG) {
  $body = New-Object System.Windows.Forms.TextBox
  $body.Multiline = $true; $body.ReadOnly = $true; $body.ScrollBars = 'Vertical'; $body.BorderStyle = 'None'
  $body.BackColor = $card; $body.TabStop = $false
  $body.Text = $env:RT_TEXT -replace "(?<!`r)`n", "`r`n"
  $body.SetBounds(16, 14, $inner - 32, $LONG)
} else {
  $body = Words $env:RT_TEXT $text $ink
  $body.SetBounds(16, 14, $inner - 32, $need.Height + 6)
}
$body.ForeColor = $ink
$box.Controls.Add($body)
$y = $body.Bottom + 12

if ($kind -eq 'ask') {
  $t = New-Object System.Windows.Forms.TextBox
  $t.BorderStyle = 'FixedSingle'; $t.BackColor = $field; $t.ForeColor = $ink; $t.Text = $env:RT_FOLDER
  $browse = Button "Browse$([char]0x2026)" $false
  $t.SetBounds(16, $y + 4, $inner - 32 - $browse.Width - 8, 26)
  $browse.Location = New-Object System.Drawing.Point(($inner - 16 - $browse.Width), $y)
  # The tracker's own folder picker, in place of Windows': the folders of this PC as a list, one folder at a time. A
  # click on a folder opens it, Up goes to the one it is in, and above the disks there is nothing. Desktop, Documents,
  # Downloads and the user's other own folders are one click away. (The page has its own: web/scripts/folder-picker.js.)
  # What is listed, what a new folder may be called and the words are the pickers' rules (desktop/picker.cjs), which
  # the launcher hands over, so this picker and the page's keep to the same.
  if (-not $env:RT_PICKER) { throw 'The pickers'' rules are not given (RT_PICKER).' }
  $picker = $env:RT_PICKER | ConvertFrom-Json
  $say = $picker.words
  # One of the words with its {...} filled in
  function Say($words, $values) {
    foreach ($name in $values.Keys) { $words = $words.Replace("{$name}", [string]$values[$name]) }
    $words
  }
  # Why Windows refused something, in a word (as the page says it in a word of its own)
  function Why($problem) { $problem.Exception.GetBaseException().GetType().Name -replace 'Exception$', '' }
  $pw = 500; $pin = $pw - 2 * $pad; $pcard = $pin - 32
  $script:at = '' # the folder that is open ('': the disks)
  $pick = New-Object System.Windows.Forms.Form
  $pick.Text = $env:RT_TITLE; $pick.FormBorderStyle = 'None'; $pick.StartPosition = 'CenterParent'; $pick.BackColor = $dark
  $pick.ForeColor = $ink; $pick.Font = $typed; $pick.TopMost = $true; $pick.ShowInTaskbar = $false
  $pHead = New-Object System.Windows.Forms.Label
  $pHead.Text = $env:RT_HEAD; $pHead.Font = $title; $pHead.ForeColor = $head.ForeColor; $pHead.UseCompatibleTextRendering = $true
  $pHead.SetBounds($pad, 12, $pin, 32); $pHead.TextAlign = 'MiddleLeft'
  $pUnder = New-Object System.Windows.Forms.Panel
  $pUnder.BackColor = $goldLine; $pUnder.SetBounds(0, 54, $pw, 1)
  $pDrag = { param($s, $e) if ($e.Button -eq 'Left') { [void][RtPopup.Win]::ReleaseCapture()
    [void][RtPopup.Win]::SendMessage($pick.Handle, 0xA1, [IntPtr]2, [IntPtr]::Zero) } }
  $pHead.Add_MouseDown($pDrag); $pick.Add_MouseDown($pDrag)
  $pBox = New-Object System.Windows.Forms.Panel
  $pBox.BackColor = $card

  # where it is, with the way up
  $pUp = Button "$([char]0x2191) $($say.up)" $false
  $pUp.Size = New-Object System.Drawing.Size(72, 30)
  $pUp.Location = New-Object System.Drawing.Point(16, 13)
  $pWhere = Words '' $bold $ink
  $pWhere.AutoEllipsis = $true; $pWhere.TextAlign = 'MiddleLeft'
  $pWhere.SetBounds(98, 14, $pcard - 82, 28)
  $pBox.Controls.AddRange(@($pUp, $pWhere))

  # the user's own folders, those that are there: Windows notes where each is (a user can move them), and one it has
  # no note of is where it is at first, in the user's folder
  $noted = $null
  try {
    $noted = Get-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders' -ErrorAction Stop
  } catch {}
  $places = @(foreach ($place in $picker.places) {
    $where = if ($noted) { [Environment]::ExpandEnvironmentVariables([string]$noted.($place.key)) } else { '' }
    if (-not ($where -and [System.IO.Path]::IsPathRooted($where) -and $where -notmatch '%')) {
      $where = Join-Path $env:USERPROFILE $place.usual
    }
    , @($place.name, $where)
  })
  $px = 16; $py = 52
  foreach ($place in $places) {
    if (-not ($place[1] -and (Test-Path -LiteralPath $place[1] -PathType Container))) { continue }
    $c = Button $place[0] $false $true
    $c.Tag = $place[1]
    if ($px + $c.Width -gt 16 + $pcard) { $px = 16; $py += 32 }
    $c.Location = New-Object System.Drawing.Point($px, $py)
    $px += $c.Width + 6
    $c.Add_Click({ [void](OpenFolder $this.Tag) })
    $pBox.Controls.Add($c)
  }
  if ($px -gt 16) { $py += 36 }

  # the folders in it: a dark list in a thin frame, each with a small gold folder before its name
  $pFrame = New-Object System.Windows.Forms.Panel
  $pFrame.BackColor = $line; $pFrame.SetBounds(16, $py, $pcard, 226)
  $pList = New-Object System.Windows.Forms.ListBox
  $pList.BorderStyle = 'None'; $pList.BackColor = $listBack; $pList.ForeColor = $ink; $pList.IntegralHeight = $false
  $pList.DrawMode = 'OwnerDrawFixed'; $pList.ItemHeight = 28; $pList.SetBounds(1, 1, $pcard - 2, 224)
  $over = New-Object System.Drawing.SolidBrush($chipOver); $plain = New-Object System.Drawing.SolidBrush($listBack)
  $goldBrush = New-Object System.Drawing.SolidBrush($gold); $inkBrush = New-Object System.Drawing.SolidBrush($ink)
  $oneLine = New-Object System.Drawing.StringFormat([System.Drawing.StringFormatFlags]::NoWrap)
  $oneLine.LineAlignment = 'Center'; $oneLine.Trimming = 'EllipsisCharacter'
  $pList.Add_DrawItem({ param($s, $e)
    if ($e.Index -lt 0) { return }
    $chosen = ($e.State -band [System.Windows.Forms.DrawItemState]::Selected) -ne 0
    $e.Graphics.FillRectangle($(if ($chosen) { $over } else { $plain }), $e.Bounds)
    $x = $e.Bounds.X + 10; $y = $e.Bounds.Y
    $e.Graphics.FillRectangle($goldBrush, $x, $y + 8, 7, 3)
    $e.Graphics.FillRectangle($goldBrush, $x, $y + 10, 16, 10)
    $area = New-Object System.Drawing.RectangleF(($x + 26), ($y + 1), ($e.Bounds.Width - 40), $e.Bounds.Height)
    $e.Graphics.TextRenderingHint = 'AntiAliasGridFit'
    $e.Graphics.DrawString([string]$pList.Items[$e.Index], $text, $inkBrush, $area, $oneLine)
  })
  $pEmpty = Words $say.empty $text $muted
  $pEmpty.BackColor = $listBack
  $pEmpty.SetBounds(12, 10, $pcard - 30, 22); $pEmpty.Visible = $false
  $pList.Controls.Add($pEmpty)
  $pFrame.Controls.Add($pList)
  $py += 238

  # a new folder in the open one
  $pMake = Button $say.make $false
  $pNew = New-Object System.Windows.Forms.TextBox
  $pNew.BorderStyle = 'FixedSingle'; $pNew.BackColor = $field; $pNew.ForeColor = $ink
  $pNew.SetBounds(16, $py + 4, $pcard - $pMake.Width - 8, 26)
  # (the words the page's field shows while it is empty: EM_SETCUEBANNER)
  $pNew.Add_HandleCreated({ [void][RtPopup.Win]::SendMessage($this.Handle, 0x1501, [IntPtr]1, [string]$say.newName) })
  $pMake.Location = New-Object System.Drawing.Point((16 + $pcard - $pMake.Width), $py)
  $py += 40
  $pNote = Words '' $small $warn
  $pNote.SetBounds(16, $py, $pcard, 36)
  $py += 38
  $pBox.Controls.AddRange(@($pFrame, $pNew, $pMake, $pNote))
  $pBox.SetBounds($pad, 70, $pin, $py)
  Round $pBox 12
  $pLine = Words 'The tracker makes a folder of its own named RumbleTracker in the folder you pick.' $small $muted
  $pLine.SetBounds($pad, $pBox.Bottom + 10, $pin, 34)
  $pBottom = $pLine.Bottom + 12
  $pUse = Button $say.use $true
  $pUse.Location = New-Object System.Drawing.Point(($pw - $pad - $pUse.Width), $pBottom); $pUse.DialogResult = 'OK'
  $pCancel = Button $say.cancel $false
  $pCancel.Location = New-Object System.Drawing.Point(($pUse.Left - 8 - $pCancel.Width), $pBottom); $pCancel.DialogResult = 'Cancel'
  $pick.CancelButton = $pCancel
  $pick.Controls.AddRange(@($pHead, $pUnder, $pBox, $pLine, $pUse, $pCancel))
  $pick.ClientSize = New-Object System.Drawing.Size($pw, ($pBottom + 32 + 18))
  Round $pick 14
  $pick.Add_Paint({ param($s, $e)
    $pen = New-Object System.Drawing.Pen($line, 2)
    $e.Graphics.SmoothingMode = 'AntiAlias'
    $d = 28; $w = $pick.Width - 1; $h = $pick.Height - 1
    $p = New-Object System.Drawing.Drawing2D.GraphicsPath
    $p.AddArc(0, 0, $d, $d, 180, 90); $p.AddArc($w - $d, 0, $d, $d, 270, 90)
    $p.AddArc($w - $d, $h - $d, $d, $d, 0, 90); $p.AddArc(0, $h - $d, $d, $d, 90, 90)
    $p.CloseFigure()
    $e.Graphics.DrawPath($pen, $p)
    $p.Dispose(); $pen.Dispose()
  })

  # Opens a folder ('' for the disks): its folders are listed by name, a number in a name by how much it is (2 before
  # 10). One that can't be listed leaves the open one.
  function OpenFolder($dir) {
    try {
      if ($dir) {
        $full = [System.IO.Path]::GetFullPath($dir)
        $names = @((New-Object System.IO.DirectoryInfo($full)).GetDirectories() | Where-Object {
          $_.Name -notmatch $picker.notShown -and -not ($_.Attributes -band [System.IO.FileAttributes]::ReparsePoint)
        } | Sort-Object { [regex]::Replace($_.Name, '\d+', { param($m) $m.Value.PadLeft(20, '0') }) } |
          ForEach-Object { $_.Name })
      } else {
        $full = ''
        $names = @([System.IO.DriveInfo]::GetDrives() | Where-Object { $_.IsReady } | ForEach-Object { $_.Name })
      }
    } catch {
      $gone = $_.Exception.GetBaseException() -is [System.IO.DirectoryNotFoundException]
      $pNote.Text = if ($gone) { Say $say.noFolder @{ path = $dir } } else { Say $say.cantLook @{ path = $dir; why = (Why $_) } }
      return $false
    }
    $script:at = $full
    $pList.BeginUpdate(); $pList.Items.Clear()
    foreach ($n in $names) { [void]$pList.Items.Add($n) }
    $pList.EndUpdate()
    # (a path too long for its line loses folders from its start, so the open one's name stays in view)
    $shown = if ($full) { $full } else { $say.disks }
    $parts = $shown.Split('\')
    while ($parts.Length -gt 2 -and (Room $shown $bold).Width -gt $pWhere.Width) {
      $parts = @($parts[0]) + @($parts[2..($parts.Length - 1)])
      $shown = $parts[0] + '\...\' + ($parts[1..($parts.Length - 1)] -join '\')
    }
    $pWhere.Text = $shown
    $pEmpty.Visible = ($names.Count -eq 0)
    foreach ($c in @($pUp, $pUse, $pNew, $pMake)) { $c.Enabled = [bool]$full }
    # (what is said of the open folder before it is used: too long for the tracker's files, or in OneDrive. Use refuses
    # a path that is too long all the same, in desktop/launcher/folder.cjs)
    $pNote.Text = ''
    if ($full) {
      $trimmed = $full.TrimEnd('\', '/')
      if ($trimmed.Length -gt $picker.homeMax) {
        $pNote.Text = Say $say.tooLong @{ n = $trimmed.Length; max = $picker.homeMax }
      } elseif (@($picker.cloudRoots | Where-Object {
            $_ -and ($trimmed -eq $_.TrimEnd('\', '/') -or
              $trimmed.StartsWith($_.TrimEnd('\', '/') + '\', [StringComparison]::OrdinalIgnoreCase)) }).Count) {
        $pNote.Text = $say.cloud
      }
    }
    return $true
  }
  # The path of the folder at a place in the list
  function FolderAt($i) {
    if ($script:at) { [System.IO.Path]::Combine($script:at, [string]$pList.Items[$i]) } else { [string]$pList.Items[$i] }
  }
  function MakeFolder {
    $name = $pNew.Text.Trim()
    if (-not $script:at) { $pNote.Text = $say.openFirst; return }
    if (-not $name) { $pNote.Text = $say.noName; return }
    if ($name.Length -gt $picker.nameMax) { $pNote.Text = Say $say.longName @{ max = $picker.nameMax }; return }
    if ($name -match $picker.badName) { $pNote.Text = $say.badName; return }
    $made = [System.IO.Path]::Combine($script:at, $name)
    if (Test-Path -LiteralPath $made) { $pNote.Text = Say $say.exists @{ name = $name }; return }
    try { [void][System.IO.Directory]::CreateDirectory($made) }
    catch { $pNote.Text = Say $say.cantMake @{ why = (Why $_) }; return }
    $pNew.Text = ''
    [void](OpenFolder $made)
  }
  $pUp.Add_Click({ [void](OpenFolder ([System.IO.Path]::GetDirectoryName($script:at))) })
  $pList.Add_MouseClick({ param($s, $e)
    $i = $pList.IndexFromPoint($e.Location)
    if ($i -ge 0) { [void](OpenFolder (FolderAt $i)) }
  })
  # with the keyboard: Enter opens the chosen folder, Backspace goes up; Enter in the name's field makes the folder
  $pList.Add_KeyDown({ param($s, $e)
    if ($e.KeyCode -eq 'Enter' -and $pList.SelectedIndex -ge 0) {
      $e.SuppressKeyPress = $true
      [void](OpenFolder (FolderAt $pList.SelectedIndex))
    }
    elseif ($e.KeyCode -eq 'Back' -and $script:at) { $e.SuppressKeyPress = $true; $pUp.PerformClick() }
  })
  $pMake.Add_Click({ MakeFolder })
  $pNew.Add_KeyDown({ param($s, $e) if ($e.KeyCode -eq 'Enter') { $e.SuppressKeyPress = $true; MakeFolder } })
  $pick.Add_Shown({ $pick.Activate(); $pList.Select() })

  # Opens the picker's list at a folder, at the one it would be in when it is not there yet, or else at the disks
  function OpenAt($from) {
    $opened = $false
    if ($from -and (Test-Path -LiteralPath $from -PathType Container)) { $opened = OpenFolder $from }
    elseif ($from) {
      $above = [System.IO.Path]::GetDirectoryName($from)
      if ($above -and (Test-Path -LiteralPath $above -PathType Container)) { $opened = OpenFolder $above }
    }
    if (-not $opened) { [void](OpenFolder '') }
  }
  # Browse opens it at the folder filled in
  $browse.Add_Click({
    OpenAt $t.Text.Trim()
    if ($pick.ShowDialog($f) -eq 'OK' -and $script:at) { $t.Text = $script:at }
  })
  $box.Controls.AddRange(@($t, $browse))
  $y += 44
  if ($env:RT_PROBLEM) {
    $e = Words $env:RT_PROBLEM $text $warn
    $e.SetBounds(16, $y, $inner - 32, 40)
    $box.Controls.Add($e)
    $y += 42
  }
} elseif ($kind -eq 'wait') {
  # a gold block that runs along a dark track
  $track = New-Object System.Windows.Forms.Panel
  $track.BackColor = $field; $track.SetBounds(16, $y, $inner - 32, 10)
  $run = New-Object System.Windows.Forms.Panel
  $run.BackColor = $gold; $run.SetBounds(0, 0, 110, 10)
  $track.Controls.Add($run)
  $box.Controls.Add($track)
  $timer = New-Object System.Windows.Forms.Timer
  $timer.Interval = 30
  $timer.Add_Tick({ $run.Left = if ($run.Left -gt $track.Width) { -$run.Width } else { $run.Left + 6 } })
  $timer.Start()
  $y += 22
}
$box.SetBounds($pad, 70, $inner, $y + 4)
Round $box 12
$bottom = $box.Bottom + 16
$f.Controls.AddRange(@($head, $under, $box))

if ($kind -ne 'wait') {
  # the buttons from the right, the main one last in the row; Esc is Cancel, or the last button of a message's own
  # (the first question: Cancel quits the tracker, so it says Quit)
  $labels = @(if ($kind -eq 'ask') { 'Use this folder', 'Quit' } elseif ($env:RT_BUTTONS) { $env:RT_BUTTONS.Split('|') } else { 'OK' })
  $x = $width - $pad
  for ($i = 0; $i -lt $labels.Length; $i++) {
    $b = Button $labels[$i] ($i -eq 0)
    $x -= $b.Width
    $b.Location = New-Object System.Drawing.Point($x, $bottom)
    $x -= 8
    $b.Tag = $i
    $b.DialogResult = if ($kind -eq 'ask' -and $i -eq 1) { 'Cancel' } else { 'OK' }
    $b.Add_Click({ $script:pressed = $this.Tag })
    $f.Controls.Add($b)
    if ($i -eq 0) { $f.AcceptButton = $b }
    if ($i -eq $labels.Length - 1) { $f.CancelButton = $b }
  }
  if ($kind -eq 'message') {
    # what the message says can be copied, to look it up or to report it
    $copy = Button 'Copy' $false
    $copy.Location = New-Object System.Drawing.Point($pad, $bottom)
    $copy.Add_Click({ [System.Windows.Forms.Clipboard]::SetText($env:RT_HEAD + "`r`n`r`n" + $env:RT_TEXT); $this.Text = 'Copied' })
    $f.Controls.Add($copy)
  }
  $bottom += 32 + 18
}
$f.ClientSize = New-Object System.Drawing.Size($width, $bottom)
Round $f 14
# the window's own edge
$f.Add_Paint({ param($s, $e)
  $pen = New-Object System.Drawing.Pen($line, 2)
  $e.Graphics.SmoothingMode = 'AntiAlias'
  $d = 28; $w = $f.Width - 1; $h = $f.Height - 1
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $p.AddArc(0, 0, $d, $d, 180, 90); $p.AddArc($w - $d, 0, $d, $d, 270, 90)
  $p.AddArc($w - $d, $h - $d, $d, $d, 0, 90); $p.AddArc(0, $h - $d, $d, $d, 90, 90)
  $p.CloseFigure()
  $e.Graphics.DrawPath($pen, $p)
  $p.Dispose(); $pen.Dispose()
})
$f.Add_Shown({ $f.Activate(); if ($kind -eq 'ask') { $t.Select(); $t.SelectionStart = $t.Text.Length } })
if ($env:RT_CHECK) {
  # drawn without being seen: the window is made off the screen, and its picture taken
  function Shot($form, $name) {
    $form.StartPosition = 'Manual'; $form.Location = New-Object System.Drawing.Point(-4000, -4000); $form.ShowInTaskbar = $false
    $form.Show()
    [System.Windows.Forms.Application]::DoEvents()
    if ($env:RT_SHOT) {
      $picture = New-Object System.Drawing.Bitmap($form.Width, $form.Height)
      $form.DrawToBitmap($picture, (New-Object System.Drawing.Rectangle(0, 0, $form.Width, $form.Height)))
      $picture.Save("$($env:RT_SHOT)-$name.png", [System.Drawing.Imaging.ImageFormat]::Png)
      $picture.Dispose()
    }
    $form.Hide()
  }
  Shot $f $kind
  if ($kind -eq 'ask') {
    OpenAt $env:RT_FOLDER
    Shot $pick 'pick'
    [Console]::Out.Write("built $($pList.Items.Count) folders in $($script:at)")
    if ($env:RT_CHECK -eq 'folders') { foreach ($n in $pList.Items) { [Console]::Out.Write("`n$n") } }
    if ($env:RT_CHECK -eq 'note') { [Console]::Out.Write("`n$($pNote.Text)") }
    if ($env:RT_CHECK -eq 'make') {
      $pNew.Text = $env:RT_NEW
      MakeFolder
      [Console]::Out.Write("`n$($pNote.Text)`n$($script:at)")
    }
  } else { [Console]::Out.Write('built') }
  exit 0
}
# On the screen of the tracker's window while it is open; without it (not open yet, or closed to the tray), on the
# screen the mouse is on, as a new window opens. The picker opens over this pop-up.
$screen = $null
if ($env:RT_OWNER) {
  try {
    $owner = (Get-Process -Id ([int]$env:RT_OWNER) -ErrorAction Stop).MainWindowHandle
    if ($owner -ne [IntPtr]::Zero) { $screen = [System.Windows.Forms.Screen]::FromHandle($owner) }
  } catch {
    # the window program has ended: as without one
  }
}
if (-not $screen) { $screen = [System.Windows.Forms.Screen]::FromPoint([System.Windows.Forms.Cursor]::Position) }
$area = $screen.WorkingArea
$f.StartPosition = 'Manual'
$f.Location = New-Object System.Drawing.Point(($area.X + [Math]::Max(0, ($area.Width - $f.Width) / 2)),
  ($area.Y + [Math]::Max(0, ($area.Height - $f.Height) / 2)))
# A wait shows only once it has gone on a moment: one that ends sooner closes this before it is seen.
if ($kind -eq 'wait' -and $env:RT_SHOW_AT) {
  $left = [long]$env:RT_SHOW_AT - [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
  if ($left -gt 0) { Start-Sleep -Milliseconds ([Math]::Min($left, 10000)) }
}
# PowerShell is started hidden, and Windows applies that to the first window shown. Showing it hidden once uses that
# up, so the window appears (as in desktop/window.ps1).
[void][RtPopup.Win]::ShowWindow($f.Handle, 0)
$said = 'cancel'
if ($f.ShowDialog() -eq 'OK') {
  $said = if ($kind -eq 'ask') { 'ok ' + $t.Text.Trim() } elseif ($env:RT_BUTTONS) { "ok $($script:pressed)" } else { 'ok' }
}
[Console]::Out.Write($said)
