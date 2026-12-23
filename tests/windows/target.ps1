# A small window for hands.test.js to practise on. Everything done to it is appended to -Log, so the test can check what really happened.
param([string]$Log)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
function Note($s) { [IO.File]::AppendAllText($Log, "$s`n") }
$f = New-Object Windows.Forms.Form -Property @{ Text = 'Practice - JarvisTarget'; Width = 640; Height = 420; StartPosition = 'Manual'; Location = '40,40' }
$m = New-Object Windows.Forms.MenuStrip; $file = $m.Items.Add('File'); $x = $file.DropDownItems.Add('Export'); $x.Add_Click({ Note 'menu Export' }); $f.Controls.Add($m)
$t = New-Object Windows.Forms.TextBox -Property @{ Left = 20; Top = 50; Width = 380; AccessibleName = 'Message' }; $t.Add_TextChanged({ Note "text $($t.Text)" }); $t.Add_KeyDown({ Note "keys $($_.KeyData)" }); $f.Controls.Add($t)
$p = New-Object Windows.Forms.TextBox -Property @{ Left = 20; Top = 80; Width = 380; UseSystemPasswordChar = $true; Text = 'hunter2'; AccessibleName = 'Secret' }; $f.Controls.Add($p)
$b = New-Object Windows.Forms.Button -Property @{ Left = 20; Top = 120; Text = 'Apply' }; $b.Add_Click({ Note 'button Apply' }); $f.Controls.Add($b)
$d = New-Object Windows.Forms.Button -Property @{ Left = 120; Top = 120; Text = 'Ask' }; $d.Add_Click({ Note ('dialog ' + [Windows.Forms.MessageBox]::Show($f, 'Sure?', 'Question', 'YesNo')) }); $f.Controls.Add($d)
$c = New-Object Windows.Forms.CheckBox -Property @{ Left = 20; Top = 160; Text = 'Loud mode' }; $c.Add_CheckedChanged({ Note "check $($c.Checked)" }); $f.Controls.Add($c)
foreach ($n in 'Track one', 'Track two') { $k = New-Object Windows.Forms.Button -Property @{ Left = 220 + 100 * [int]($n -eq 'Track two'); Top = 120; Width = 90; Text = $n }; $k.Add_Click({ Note 'button Track' }); $f.Controls.Add($k) }
$l = New-Object Windows.Forms.ListBox -Property @{ Left = 20; Top = 200; Width = 200; Height = 150 }; 1..60 | % { [void]$l.Items.Add("Row $_") }; $f.Controls.Add($l)
$f.Add_MouseWheel({ Note "wheel $($_.Delta)" }); $f.Add_FormClosed({ Note 'closed' }); $f.Add_Shown({ Note 'shown' })
[Windows.Forms.Application]::Run($f)
