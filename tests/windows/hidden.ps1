# A window that hides its buttons, as Spotify and games do: they are only painted, so Windows can't list them. Clicks are written to -Log.
param([string]$Log)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$f = New-Object Windows.Forms.Form -Property @{ Text = 'HiddenButtons'; Width = 760; Height = 460; StartPosition = 'Manual'; Location = '60,60'; BackColor = '#121212' }
$spots = @(@('Play', 40, 40, 120, 40, '#1db954'), @('Next song', 200, 40, 140, 40, '#333333'), @('Your Library', 380, 40, 160, 40, '#333333'), @('', 600, 40, 40, 40, '#5555ff'))
$f.Add_Paint({ param($s, $e)
  $font = New-Object Drawing.Font 'Segoe UI', 11
  foreach ($b in $spots) { $e.Graphics.FillRectangle((New-Object Drawing.SolidBrush ([Drawing.ColorTranslator]::FromHtml($b[5]))), $b[1], $b[2], $b[3], $b[4]); $e.Graphics.DrawString($b[0], $font, [Drawing.Brushes]::White, $b[1] + 16, $b[2] + 9) }
  $e.Graphics.DrawString('Press Play to start the music, or pick the next song from the list.', $font, [Drawing.Brushes]::LightGray, 40, 140) })
$f.Add_MouseClick({ foreach ($b in $spots) { if ($_.X -ge $b[1] -and $_.X -lt $b[1] + $b[3] -and $_.Y -ge $b[2] -and $_.Y -lt $b[2] + $b[4]) { [IO.File]::AppendAllText($Log, "hit $($b[0])!`n"); return } }; [IO.File]::AppendAllText($Log, "missed $($_.X) $($_.Y)`n") })
$f.Add_Shown({ [IO.File]::AppendAllText($Log, "hidden shown`n") })
[Windows.Forms.Application]::Run($f)
