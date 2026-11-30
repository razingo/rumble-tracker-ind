# The launcher's own pop-ups (desktop/launcher.cjs), shown before the tracker's page can be: the question of where the
# tracker keeps its files, the wait while they are moved, and messages. They look like the page's pop-ups: a dark box
# without Windows' frame, a gold title, the text in a lighter card, a gold button. The title drags the window.
# Environment: RT_KIND (ask, wait or message), RT_TITLE (the taskbar's name), RT_HEAD (the title), RT_TEXT, RT_FONT
# (the title's font file; Segoe UI without it), for ask RT_FOLDER (the folder filled in) and RT_PROBLEM (why the last
# answer would not do), and for message RT_BUTTONS (the buttons' labels with | between them, the main one first; OK
# without it). RT_CHECK builds the pop-up without showing it and prints "built" (for the tests); with RT_SHOT, the
# start of a file's path, it also saves what it looks like there as -<kind>.png, and for ask the folder picker's.
# Prints what was pressed: "ok <folder>" for ask, "ok <the button's number, from 0>" for a message with RT_BUTTONS,
# "ok" for a plain message, and "cancel" when it was closed another way. The launcher takes anything else as the
# pop-up not having been shown.
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()
Add-Type -Namespace RtPopup -Name Win -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hwnd, int command);
[DllImport("user32.dll")] public static extern bool ReleaseCapture();
[DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr hwnd, int message, IntPtr w, IntPtr l);
'@

$color = { param($hex) [System.Drawing.ColorTranslator]::FromHtml($hex) }
$dark = & $color '#1b2036'; $card = & $color '#232842'; $line = & $color '#3d4363'; $ink = & $color '#f3efe6'
$gold = & $color '#f2b33d'; $goldLine = & $color '#6b5632'; $warn = & $color '#ff9a62'; $field = & $color '#14182b'
$text = New-Object System.Drawing.Font('Segoe UI', 9.75)
$bold = New-Object System.Drawing.Font('Segoe UI', 9.75, [System.Drawing.FontStyle]::Bold)
$title = New-Object System.Drawing.Font('Segoe UI', 13, [System.Drawing.FontStyle]::Bold)
try {
  if ($env:RT_FONT -and (Test-Path -LiteralPath $env:RT_FONT)) {
    $fonts = New-Object System.Drawing.Text.PrivateFontCollection
    $fonts.AddFontFile($env:RT_FONT)
    $title = New-Object System.Drawing.Font($fonts.Families[0], 14)
  }
} catch {
  # Segoe UI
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
# A button as wide as its label needs, gold when it is the main one
function Button($label, $main) {
  $b = New-Object System.Windows.Forms.Button
  $b.Text = $label; $b.FlatStyle = 'Flat'; $b.Font = $bold
  $wide = [System.Windows.Forms.TextRenderer]::MeasureText($label, $bold).Width + 30
  $b.Size = New-Object System.Drawing.Size([Math]::Max(96, $wide), 32)
  $b.Cursor = [System.Windows.Forms.Cursors]::Hand
  if ($main) { $b.BackColor = $gold; $b.ForeColor = & $color '#3a2408'; $b.FlatAppearance.BorderSize = 0 }
  else { $b.BackColor = & $color '#2c3256'; $b.ForeColor = $ink; $b.FlatAppearance.BorderColor = & $color '#5a6190' }
  Round $b 10
  $b
}

$kind = $env:RT_KIND
$width = 540; $pad = 20; $inner = $width - 2 * $pad
$script:pressed = -1 # the number of the button pressed, of a message with RT_BUTTONS
$f = New-Object System.Windows.Forms.Form
$f.Text = $env:RT_TITLE; $f.FormBorderStyle = 'None'; $f.StartPosition = 'CenterScreen'; $f.BackColor = $dark
$f.ForeColor = $ink; $f.Font = $text; $f.TopMost = $true; $f.KeyPreview = $true
try { $f.Icon = [System.Drawing.Icon]::ExtractAssociatedIcon($env:RT_EXE) } catch {}

$head = New-Object System.Windows.Forms.Label
$head.Text = $env:RT_HEAD; $head.Font = $title; $head.ForeColor = & $color '#ffd76a'; $head.UseCompatibleTextRendering = $true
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
$flags = [System.Windows.Forms.TextFormatFlags]::WordBreak
$need = [System.Windows.Forms.TextRenderer]::MeasureText($env:RT_TEXT, $text, (New-Object System.Drawing.Size(($inner - 32), 0)), $flags)
if ($need.Height -gt $LONG) {
  $body = New-Object System.Windows.Forms.TextBox
  $body.Multiline = $true; $body.ReadOnly = $true; $body.ScrollBars = 'Vertical'; $body.BorderStyle = 'None'
  $body.BackColor = $card; $body.TabStop = $false
  $body.Text = $env:RT_TEXT -replace "(?<!`r)`n", "`r`n"
  $body.SetBounds(16, 14, $inner - 32, $LONG)
} else {
  $body = New-Object System.Windows.Forms.Label
  $body.Text = $env:RT_TEXT
  $body.SetBounds(16, 14, $inner - 32, $need.Height + 4)
}
$body.ForeColor = $ink
$box.Controls.Add($body)
$y = $body.Bottom + 12

if ($kind -eq 'ask') {
  $t = New-Object System.Windows.Forms.TextBox
  $t.BorderStyle = 'FixedSingle'; $t.BackColor = $field; $t.ForeColor = $ink; $t.Text = $env:RT_FOLDER
  $browse = Button 'Browse...' $false
  $t.SetBounds(16, $y + 3, $inner - 32 - $browse.Width - 8, 26)
  $browse.Location = New-Object System.Drawing.Point(($inner - 16 - $browse.Width), $y)
  # The tracker's own folder picker, in place of Windows': the folders of this PC as a list, one folder at a time. A
  # click on a folder opens it, Up goes to the one it is in, and above the disks there is nothing. Desktop, Documents,
  # Downloads and the user's other own folders are one click away. (The page has its own: web/scripts/folder-picker.js.)
  $NOT_SHOWN = '^(\$.*|System Volume Information|Recovery|Config\.Msi)$' # Windows' own, at the top of a disk
  $pw = 500; $pin = $pw - 2 * $pad; $pcard = $pin - 32
  $script:at = '' # the folder that is open ('': the disks)
  $pick = New-Object System.Windows.Forms.Form
  $pick.Text = $env:RT_TITLE; $pick.FormBorderStyle = 'None'; $pick.StartPosition = 'CenterParent'; $pick.BackColor = $dark
  $pick.ForeColor = $ink; $pick.Font = $text; $pick.TopMost = $true; $pick.ShowInTaskbar = $false
  $pHead = New-Object System.Windows.Forms.Label
  $pHead.Text = 'Pick a folder'; $pHead.Font = $title; $pHead.ForeColor = $head.ForeColor; $pHead.UseCompatibleTextRendering = $true
  $pHead.SetBounds($pad, 12, $pin, 32); $pHead.TextAlign = 'MiddleLeft'
  $pUnder = New-Object System.Windows.Forms.Panel
  $pUnder.BackColor = $goldLine; $pUnder.SetBounds(0, 54, $pw, 1)
  $pDrag = { param($s, $e) if ($e.Button -eq 'Left') { [void][RtPopup.Win]::ReleaseCapture()
    [void][RtPopup.Win]::SendMessage($pick.Handle, 0xA1, [IntPtr]2, [IntPtr]::Zero) } }
  $pHead.Add_MouseDown($pDrag); $pick.Add_MouseDown($pDrag)
  $pBox = New-Object System.Windows.Forms.Panel
  $pBox.BackColor = $card

  # where it is, with the way up
  $pUp = Button 'Up' $false
  $pUp.Size = New-Object System.Drawing.Size(56, 28); Round $pUp 10
  $pUp.Location = New-Object System.Drawing.Point(16, 14)
  $pWhere = New-Object System.Windows.Forms.Label
  $pWhere.Font = $bold; $pWhere.ForeColor = $ink; $pWhere.AutoEllipsis = $true; $pWhere.TextAlign = 'MiddleLeft'
  $pWhere.SetBounds(82, 14, $pcard - 66, 28)
  $pBox.Controls.AddRange(@($pUp, $pWhere))

  # the user's own folders, those that are there (Windows notes where Downloads is; the others it tells by name)
  $downloads = $null
  try {
    $noted = Get-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders' -ErrorAction Stop
    $downloads = [Environment]::ExpandEnvironmentVariables($noted.'{374DE290-123F-4565-9164-39C4925E467B}')
  } catch {}
  if (-not $downloads) { $downloads = Join-Path $env:USERPROFILE 'Downloads' }
  $places = @(@('Desktop', [Environment]::GetFolderPath('Desktop')), @('Documents', [Environment]::GetFolderPath('MyDocuments')),
    @('Downloads', $downloads), @('Pictures', [Environment]::GetFolderPath('MyPictures')),
    @('Music', [Environment]::GetFolderPath('MyMusic')), @('Videos', [Environment]::GetFolderPath('MyVideos')))
  $px = 16; $py = 52
  foreach ($place in $places) {
    if (-not ($place[1] -and (Test-Path -LiteralPath $place[1] -PathType Container))) { continue }
    $c = New-Object System.Windows.Forms.Button
    $c.Text = $place[0]; $c.Tag = $place[1]; $c.FlatStyle = 'Flat'; $c.Font = $text; $c.Cursor = [System.Windows.Forms.Cursors]::Hand
    $c.BackColor = & $color '#2c3256'; $c.ForeColor = $ink; $c.FlatAppearance.BorderColor = & $color '#5a6190'
    $c.Size = New-Object System.Drawing.Size(([System.Windows.Forms.TextRenderer]::MeasureText($place[0], $text).Width + 18), 26)
    if ($px + $c.Width -gt 16 + $pcard) { $px = 16; $py += 32 }
    $c.Location = New-Object System.Drawing.Point($px, $py)
    $px += $c.Width + 6
    Round $c 10
    $c.Add_Click({ [void](OpenFolder $this.Tag) })
    $pBox.Controls.Add($c)
  }
  if ($px -gt 16) { $py += 36 }

  # the folders in it: a dark list in a thin frame, each with a small gold folder before its name
  $pFrame = New-Object System.Windows.Forms.Panel
  $pFrame.BackColor = $line; $pFrame.SetBounds(16, $py, $pcard, 226)
  $pList = New-Object System.Windows.Forms.ListBox
  $pList.BorderStyle = 'None'; $pList.BackColor = $field; $pList.ForeColor = $ink; $pList.IntegralHeight = $false
  $pList.DrawMode = 'OwnerDrawFixed'; $pList.ItemHeight = 28; $pList.SetBounds(1, 1, $pcard - 2, 224)
  $over = New-Object System.Drawing.SolidBrush((& $color '#2c3256')); $plain = New-Object System.Drawing.SolidBrush($field)
  $goldBrush = New-Object System.Drawing.SolidBrush($gold)
  $pList.Add_DrawItem({ param($s, $e)
    if ($e.Index -lt 0) { return }
    $chosen = ($e.State -band [System.Windows.Forms.DrawItemState]::Selected) -ne 0
    $e.Graphics.FillRectangle($(if ($chosen) { $over } else { $plain }), $e.Bounds)
    $x = $e.Bounds.X + 10; $y = $e.Bounds.Y
    $e.Graphics.FillRectangle($goldBrush, $x, $y + 8, 7, 3)
    $e.Graphics.FillRectangle($goldBrush, $x, $y + 10, 16, 10)
    $area = New-Object System.Drawing.Rectangle(($x + 26), $y, ($e.Bounds.Width - 40), $e.Bounds.Height)
    $how = [System.Windows.Forms.TextFormatFlags]'VerticalCenter, EndEllipsis, NoPrefix'
    [System.Windows.Forms.TextRenderer]::DrawText($e.Graphics, [string]$pList.Items[$e.Index], $text, $area, $ink, $how)
  })
  $pEmpty = New-Object System.Windows.Forms.Label
  $pEmpty.Text = 'There are no folders in this one.'; $pEmpty.ForeColor = & $color '#a9a6b8'; $pEmpty.BackColor = $field
  $pEmpty.SetBounds(12, 10, $pcard - 30, 22); $pEmpty.Visible = $false
  $pList.Controls.Add($pEmpty)
  $pFrame.Controls.Add($pList)
  $py += 238

  # a new folder in the open one
  $pMake = Button 'New folder' $false
  $pNew = New-Object System.Windows.Forms.TextBox
  $pNew.BorderStyle = 'FixedSingle'; $pNew.BackColor = $field; $pNew.ForeColor = $ink; $pNew.MaxLength = 100
  $pNew.SetBounds(16, $py + 3, $pcard - $pMake.Width - 8, 26)
  $pMake.Location = New-Object System.Drawing.Point((16 + $pcard - $pMake.Width), $py)
  $py += 40
  $pNote = New-Object System.Windows.Forms.Label
  $pNote.ForeColor = $warn; $pNote.SetBounds(16, $py, $pcard, 36)
  $py += 38
  $pBox.Controls.AddRange(@($pFrame, $pNew, $pMake, $pNote))
  $pBox.SetBounds($pad, 70, $pin, $py)
  Round $pBox 12
  $pLine = New-Object System.Windows.Forms.Label
  $pLine.Text = 'The tracker makes a folder named RumbleTracker in the folder you pick.'; $pLine.ForeColor = & $color '#a9a6b8'
  $pLine.SetBounds($pad, $pBox.Bottom + 10, $pin, 20)
  $pBottom = $pLine.Bottom + 12
  $pUse = Button 'Use this folder' $true
  $pUse.Location = New-Object System.Drawing.Point(($pw - $pad - $pUse.Width), $pBottom); $pUse.DialogResult = 'OK'
  $pCancel = Button 'Cancel' $false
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

  # Opens a folder ('' for the disks): its folders are listed by name. One that can't be listed leaves the open one.
  function OpenFolder($dir) {
    try {
      if ($dir) {
        $full = [System.IO.Path]::GetFullPath($dir)
        $names = @((New-Object System.IO.DirectoryInfo($full)).GetDirectories() | Where-Object {
          $_.Name -notmatch $NOT_SHOWN -and -not ($_.Attributes -band [System.IO.FileAttributes]::ReparsePoint)
        } | Sort-Object Name | ForEach-Object { $_.Name })
      } else {
        $full = ''
        $names = @([System.IO.DriveInfo]::GetDrives() | Where-Object { $_.IsReady } | ForEach-Object { $_.Name })
      }
    } catch {
      $pNote.Text = "Windows does not let the tracker look into $dir."
      return $false
    }
    $script:at = $full
    $pList.BeginUpdate(); $pList.Items.Clear()
    foreach ($n in $names) { [void]$pList.Items.Add($n) }
    $pList.EndUpdate()
    # (a path too long for its line loses folders from its start, so the open one's name stays in view)
    $shown = if ($full) { $full } else { 'This PC' }
    $parts = $shown.Split('\')
    while ($parts.Length -gt 2 -and [System.Windows.Forms.TextRenderer]::MeasureText($shown, $bold).Width -gt $pWhere.Width) {
      $parts = @($parts[0]) + @($parts[2..($parts.Length - 1)])
      $shown = $parts[0] + '\...\' + ($parts[1..($parts.Length - 1)] -join '\')
    }
    $pWhere.Text = $shown
    $pEmpty.Visible = ($names.Count -eq 0)
    foreach ($c in @($pUp, $pUse, $pNew, $pMake)) { $c.Enabled = [bool]$full }
    $pNote.Text = ''
    return $true
  }
  # The path of the folder at a place in the list
  function FolderAt($i) {
    if ($script:at) { [System.IO.Path]::Combine($script:at, [string]$pList.Items[$i]) } else { [string]$pList.Items[$i] }
  }
  function MakeFolder {
    $name = $pNew.Text.Trim()
    if (-not $name) { $pNote.Text = 'Give the new folder a name.'; return }
    if ($name -match '[\\/:*?"<>|]' -or $name -match '^\.{1,2}$' -or $name -match '[. ]$') {
      $pNote.Text = 'A folder''s name can''t have \ / : * ? " < > | in it, or end with a dot.'; return
    }
    $made = [System.IO.Path]::Combine($script:at, $name)
    if (Test-Path -LiteralPath $made) { $pNote.Text = "There is a $name in that folder already."; return }
    try { [void][System.IO.Directory]::CreateDirectory($made) }
    catch { $pNote.Text = 'The folder could not be made there.'; return }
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
    $e = New-Object System.Windows.Forms.Label
    $e.Text = $env:RT_PROBLEM; $e.ForeColor = $warn
    $e.SetBounds(16, $y, $inner - 32, 38)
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
  $labels = @(if ($kind -eq 'ask') { 'OK', 'Cancel' } elseif ($env:RT_BUTTONS) { $env:RT_BUTTONS.Split('|') } else { 'OK' })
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
  } else { [Console]::Out.Write('built') }
  exit 0
}
# PowerShell is started hidden, and Windows applies that to the first window shown. Showing it hidden once uses that
# up, so the window appears (as in desktop/window.ps1).
[void][RtPopup.Win]::ShowWindow($f.Handle, 0)
$said = 'cancel'
if ($f.ShowDialog() -eq 'OK') {
  $said = if ($kind -eq 'ask') { 'ok ' + $t.Text.Trim() } elseif ($env:RT_BUTTONS) { "ok $($script:pressed)" } else { 'ok' }
}
[Console]::Out.Write($said)
