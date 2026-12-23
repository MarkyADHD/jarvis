param([string]$Name)
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type -Name F -Namespace W -MemberDefinition '[DllImport("user32.dll")]public static extern IntPtr GetForegroundWindow();'
$w = [Windows.Automation.AutomationElement]::FromHandle([W.F]::GetForegroundWindow())
$c = New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::NameProperty), $Name
# The window in front, then the app's other windows (an open menu is one).
$own = New-Object Windows.Automation.PropertyCondition ([Windows.Automation.AutomationElement]::ProcessIdProperty), $w.Current.ProcessId
$all = @($w) + @([Windows.Automation.AutomationElement]::RootElement.FindAll('Children', $own))
foreach ($e in $all | ForEach-Object { $_.FindAll('Descendants', $c) }) { $r = $e.Current.BoundingRectangle; if (-not $r.IsEmpty -and $e.Current.ControlType.ProgrammaticName -ne 'ControlType.Text') { "$([int]($r.X + $r.Width/2)),$([int]($r.Y + $r.Height/2))"; break } }
