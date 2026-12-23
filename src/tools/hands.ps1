# Jarvis's hands: one PowerShell that stays open, so a key press or click costs milliseconds instead of a new process.
# One JSON request per line on stdin ({id, op, a}), one JSON answer per line on stdout. Driven by src/main/hands.js.
# Buttons and text boxes are found by name through Windows UI Automation (what screen readers use), not by screenshot.
param([int]$JarvisPid = 0)
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
$stdin = New-Object IO.StreamReader ([Console]::OpenStandardInput()), (New-Object Text.UTF8Encoding $false)
Add-Type -ReferencedAssemblies UIAutomationClient, UIAutomationTypes, WindowsBase, System.Core -TypeDefinition @'
using System; using System.Collections.Generic; using System.Diagnostics; using System.Linq; using System.Runtime.InteropServices;
using System.Text; using System.Text.RegularExpressions; using System.Threading; using System.Windows.Automation;
public class Win { public IntPtr H; public int Pid; public string Proc; public string Title; }
public static class Hands {
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern int GetWindowThreadProcessId(IntPtr h, out int pid);
  [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool AttachThreadInput(int a, int b, bool on);
  [DllImport("kernel32.dll")] static extern int GetCurrentThreadId();
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, int m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr c);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern void mouse_event(int f, int x, int y, int d, IntPtr e);
  [DllImport("user32.dll")] static extern void keybd_event(byte v, byte s, int f, IntPtr e);
  [DllImport("user32.dll")] static extern uint SendInput(uint n, INPUT[] i, int size);
  [DllImport("shell32.dll")] static extern int SHQueryUserNotificationState(out int s);
  [StructLayout(LayoutKind.Sequential)] struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] struct MON { public int size; public RECT all; public RECT work; public int flags; }
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, int f);
  [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr m, ref MON i);
  // A full-screen game, film or presentation in front? Windows' own answer first (2, 3, 4), but it can be masked by other
  // states (6, "quiet time", on a new PC), so also: does the front window, one without a title bar, cover its whole screen?
  public static bool Gaming() {
    int s; if (SHQueryUserNotificationState(out s) == 0 && s >= 2 && s <= 4) return true;
    var h = GetForegroundWindow(); int pid; GetWindowThreadProcessId(h, out pid);
    if (h == IntPtr.Zero || pid == me || (GetWindowLong(h, -16) & 0xC00000) == 0xC00000) return false;
    string p = ""; try { p = Process.GetProcessById(pid).ProcessName; } catch { } if (Shell.IsMatch(p)) return false;   // the desktop itself, the lock screen
    RECT r; var m = new MON(); m.size = Marshal.SizeOf(typeof(MON));
    if (!GetWindowRect(h, out r) || !GetMonitorInfo(MonitorFromWindow(h, 2), ref m)) throw new Exception("Windows did not say");
    return r.L <= m.all.L && r.T <= m.all.T && r.R >= m.all.R && r.B >= m.all.B;
  }
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int n);
  // The union is as big as its largest member (MOUSEINPUT), hence the padding.
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public int type; public KEY k; }
  [StructLayout(LayoutKind.Sequential)] struct KEY { public ushort vk; public ushort scan; public int flags; public int time; public IntPtr extra; public int pad1; public int pad2; }
  static int me;
  public static void Init(int jarvis) { me = jarvis; SetProcessDpiAwarenessContext(new IntPtr(-4)); SetThreadDpiAwarenessContext(new IntPtr(-4)); }   // per monitor: his screens are scaled differently (175% and 100%)

  // Real app windows, front to back. Jarvis's own are left out: "click Save" never means the HUD.
  public static List<Win> Windows() {
    var r = new List<Win>();
    EnumWindows(delegate(IntPtr h, IntPtr l) {
      if (!IsWindowVisible(h) || (GetWindowLong(h, -20) & 0x80) != 0) return true;
      int cloaked; if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
      var s = new StringBuilder(512); GetWindowText(h, s, 512); if (s.Length == 0 || s.ToString() == "Program Manager") return true;
      int pid; GetWindowThreadProcessId(h, out pid); if (pid == me) return true;
      string p = ""; try { p = Process.GetProcessById(pid).ProcessName; } catch { }
      r.Add(new Win { H = h, Pid = pid, Proc = p, Title = s.ToString() }); return true;
    }, IntPtr.Zero);
    return r;
  }
  static string Flat(string s) { return Regex.Replace(s.ToLowerInvariant(), "[^a-z0-9]+", " ").Trim(); }
  static bool Word(string hay, string n) { return (" " + Flat(hay) + " ").Contains(" " + n + " "); }
  // appOnly: match the app itself (process, or the last part of "Document - App"), never a page title. Otherwise
  // "close YouTube" would shut the whole browser because one tab happens to be on YouTube.
  static Win Find(string q, bool appOnly) {
    var n = Flat(q); var ws = Windows(); if (n == "") return null;
    Func<Win, string> tail = w => w.Title.Split(new[] { " - ", " | ", " \u2014 ", " \u2013 " }, StringSplitOptions.None).Last();
    return ws.FirstOrDefault(w => Flat(w.Proc) == n || Flat(w.Proc) == n.Replace(" ", "")) ?? ws.FirstOrDefault(w => Flat(tail(w)) == n)
      ?? ws.FirstOrDefault(w => Word(tail(w), n) || Word(w.Proc, n) || (n.Length > 2 && Flat(w.Proc).StartsWith(n.Replace(" ", "")))) ?? (appOnly ? null : ws.FirstOrDefault(w => Word(w.Title, n)));
  }
  static void Front(Win w) {
    if (GetForegroundWindow() == w.H) return;
    if (IsIconic(w.H)) ShowWindow(w.H, 9);
    // Windows can refuse, or another window can pop up over it at that very moment (1 in 20 on the test machine): ask again, up to 5 times.
    for (int go = 0; go < 5; go++) {
      keybd_event(0xE8, 0, 0, IntPtr.Zero); keybd_event(0xE8, 0, 2, IntPtr.Zero);   // an unassigned key: Windows only lets the last program with input change the front window
      int pid, other = go == 0 ? 0 : GetWindowThreadProcessId(GetForegroundWindow(), out pid), mine = GetCurrentThreadId();
      if (other != 0) AttachThreadInput(mine, other, true);   // from the second go: borrow the front window's right to hand over
      try { SetForegroundWindow(w.H); } finally { if (other != 0) AttachThreadInput(mine, other, false); }
      for (int i = 0; i < 20 && GetForegroundWindow() != w.H; i++) Thread.Sleep(10);
      if (GetForegroundWindow() == w.H) return;
    }
    throw new Exception("Windows would not bring " + w.Title + " to the front");
  }
  // The window he means: whatever is in front. If that's Jarvis or a bit of Windows itself (taskbar, Start, a notification), the app behind it.
  static readonly Regex Shell = new Regex("^(explorer|SearchHost|SearchApp|StartMenuExperienceHost|ShellExperienceHost|ShellHost|TextInputHost|LockApp|Idle)$", RegexOptions.IgnoreCase);
  // Just after "focus X" the window meant is X, even if something popped up over it in between.
  static IntPtr aim; static DateTime aimed;
  static Win Target(bool front) {
    Win w = null; string what = "nothing";
    if ((DateTime.UtcNow - aimed).TotalMilliseconds < 500) w = Windows().FirstOrDefault(x => x.H == aim);
    if (front) aimed = DateTime.MinValue;   // once it's been clicked or typed in, what it opens counts
    for (int i = 0; i < 15 && w == null; i++) {   // for a moment while windows swap over, Windows says none is in front
      if (i > 0) Thread.Sleep(50);
      var f = GetForegroundWindow(); var ws = Windows(); w = ws.FirstOrDefault(x => x.H == f);
      if (w != null || f == IntPtr.Zero) continue;
      int pid; GetWindowThreadProcessId(f, out pid); what = "?"; try { what = Process.GetProcessById(pid).ProcessName; } catch { }
      if (pid == me || Shell.IsMatch(what)) w = ws.FirstOrDefault(x => !IsIconic(x.H));
      else if (IsWindowVisible(f)) w = new Win { H = f, Pid = pid, Proc = what, Title = what };   // an app's untitled pop-up is still what he's looking at
    }
    if (w == null) throw new Exception("no app window in front (" + what + " is)");
    // The one hard limit: never touch virus protection.
    if (Regex.IsMatch(w.Title + " " + w.Proc, "Windows Security|SecHealthUI|Defender|antivirus", RegexOptions.IgnoreCase)) throw new Exception("that is the virus protection window, he has to use it himself");
    if (front) Front(w);
    return w;
  }
  public static string List() { return string.Join("\n", Windows().Select(w => w.Proc + ": " + w.Title)); }
  public static string Focus(string q) { var w = Find(q, false); if (w == null) throw new Exception("no window matching \"" + q + "\""); Front(w); aim = w.H; aimed = DateTime.UtcNow; return "focused " + w.Title; }
  public static string Close(string q) {
    var w = q == "" ? Target(false) : Find(q, true); if (w == null) throw new Exception("no app window matching \"" + q + "\"");
    PostMessage(w.H, 0x10, IntPtr.Zero, IntPtr.Zero); return "closed " + w.Title;   // WM_CLOSE = its X button, so it can still ask to save
  }
  // [[vk, times], ...] for media and volume keys: these go to Windows, not to a window.
  public static string Keys(int[] flat) {
    for (int i = 0; i + 1 < flat.Length; i += 2) for (int n = 0; n < flat[i + 1]; n++) { keybd_event((byte)flat[i], 0, 1, IntPtr.Zero); keybd_event((byte)flat[i], 0, 3, IntPtr.Zero); }
    return "ok";
  }
  public static string Combo(int[] vks) {
    if (vks.All(v => v != 0x5B)) Target(true);
    foreach (var v in vks) keybd_event((byte)v, 0, Ext(v), IntPtr.Zero); Thread.Sleep(30);
    foreach (var v in vks.Reverse()) keybd_event((byte)v, 0, Ext(v) | 2, IntPtr.Zero); return "ok";
  }
  static int Ext(int v) { return (v >= 0x21 && v <= 0x28) || v == 0x2D || v == 0x2E || v == 0x5B ? 1 : 0; }   // arrows, Home/End, Win
  public static string TypeText(string s) {
    var w = Target(true); var a = new List<INPUT>();
    foreach (var c in s.Replace("\r", "")) foreach (var up in new[] { 0, 2 })
      a.Add(new INPUT { type = 1, k = c == '\n' ? new KEY { vk = 13, flags = up } : new KEY { scan = c, flags = 4 | up } });
    if (a.Count > 0 && SendInput((uint)a.Count, a.ToArray(), Marshal.SizeOf(typeof(INPUT))) == 0) throw new Exception("Windows blocked typing into " + w.Title + " (is it running as administrator?)");
    return "typed into " + w.Title;
  }
  public static string Scroll(int notches) {
    var w = Target(true); var r = AutomationElement.FromHandle(w.H).Current.BoundingRectangle;
    SetCursorPos((int)(r.X + r.Width / 2), (int)(r.Y + r.Height / 2)); mouse_event(0x800, 0, 0, notches * 120, IntPtr.Zero); return "ok";
  }

  static readonly ControlType[] Kinds = { ControlType.Button, ControlType.SplitButton, ControlType.MenuItem, ControlType.TabItem, ControlType.Hyperlink, ControlType.CheckBox,
    ControlType.RadioButton, ControlType.ListItem, ControlType.TreeItem, ControlType.ComboBox, ControlType.Edit, ControlType.Document, ControlType.DataItem };
  static List<AutomationElement> Controls(Win w) {
    var c = new CacheRequest(); foreach (var p in new[] { AutomationElement.NameProperty, AutomationElement.ControlTypeProperty, AutomationElement.BoundingRectangleProperty, AutomationElement.IsPasswordProperty }) c.Add(p);
    using (c.Activate()) {
      var cond = new AndCondition(new PropertyCondition(AutomationElement.IsOffscreenProperty, false), new PropertyCondition(AutomationElement.IsEnabledProperty, true),
        new OrCondition(Kinds.Select(k => (Condition)new PropertyCondition(AutomationElement.ControlTypeProperty, k)).ToArray()));
      return AutomationElement.FromHandle(w.H).FindAll(TreeScope.Descendants, cond).Cast<AutomationElement>().ToList();
    }
  }
  static string Kind(AutomationElement e) { return e.Cached.ControlType.ProgrammaticName.Replace("ControlType.", ""); }
  // Exact name first, then starts-with, then whole word. Two different names that fit equally well = ask, don't guess.
  static AutomationElement Pick(List<AutomationElement> all, string q) {
    var n = Flat(q); if (n == "") return null;
    foreach (var f in new Func<string, bool>[] { x => x == n, x => x.StartsWith(n + " "), x => (" " + x + " ").Contains(" " + n + " ") }) {
      var hit = all.Where(e => f(Flat(e.Cached.Name))).ToList(); if (hit.Count == 0) continue;
      var names = hit.Select(e => e.Cached.Name).Distinct().ToList();
      if (names.Count > 1) throw new Exception("several things match \"" + q + "\": " + string.Join(" | ", names.Take(8)));
      return hit[0];
    }
    return null;
  }
  static void Mouse(AutomationElement e) {
    var r = e.Cached.BoundingRectangle; if (r.IsEmpty) throw new Exception("it has no place on screen to click");
    SetCursorPos((int)(r.X + r.Width / 2), (int)(r.Y + r.Height / 2)); mouse_event(2, 0, 0, 0, IntPtr.Zero); mouse_event(4, 0, 0, 0, IntPtr.Zero);
  }
  public static string Click(string q) {
    var w = Target(true); var e = Pick(Controls(w), q);
    if (e == null) throw new Exception("nothing called \"" + q + "\" in " + w.Title);
    Exception bad = null; bool used = true; var k = e.Cached.ControlType;
    // On its own thread: a button that opens a dialog doesn't return until the dialog shuts.
    var t = new Thread(delegate() { try {
      object p;
      if (k == ControlType.Edit || k == ControlType.Document) e.SetFocus();
      else if (e.TryGetCurrentPattern(InvokePattern.Pattern, out p)) ((InvokePattern)p).Invoke();
      else if (e.TryGetCurrentPattern(TogglePattern.Pattern, out p)) ((TogglePattern)p).Toggle();
      else if (e.TryGetCurrentPattern(SelectionItemPattern.Pattern, out p)) ((SelectionItemPattern)p).Select();
      else if (e.TryGetCurrentPattern(ExpandCollapsePattern.Pattern, out p)) ((ExpandCollapsePattern)p).Expand();
      else used = false;
    } catch (Exception x) { bad = x; } });
    t.IsBackground = true; t.Start(); t.Join(1000);
    if (bad != null || !used) Mouse(e);
    return "clicked " + e.Cached.Name;
  }
  public static bool Has(string q) {
    if (Find(q, false) != null) return true;
    try { return Pick(Controls(Target(false)), q) != null; } catch (Exception x) { return x.Message.StartsWith("several"); }
  }
  public static string Read(string q) {
    var w = q == "" ? Target(false) : Find(q, false); if (w == null) throw new Exception("no window matching \"" + q + "\"");
    var o = new List<string>(); var seen = new HashSet<string>();
    foreach (var e in Controls(w)) {
      var line = Kind(e) + ": " + e.Cached.Name; object p;
      if (e.Cached.IsPassword) line += " (password box)";
      else if (e.Cached.ControlType == ControlType.Edit) try { if (e.TryGetCurrentPattern(ValuePattern.Pattern, out p)) { var v = ((ValuePattern)p).Current.Value; if (v != "") line += " = " + (v.Length > 120 ? v.Substring(0, 120) + "..." : v); } } catch { }
      if (line.EndsWith(": ") || !seen.Add(line)) continue;
      o.Add(line); if (o.Count == 150) { o.Add("... (more not shown)"); break; }
    }
    return "[" + w.Proc + ": " + w.Title + "]\n" + (o.Count > 0 ? string.Join("\n", o) : "(this app shows no readable buttons: use pc.js screen to look instead)");
  }
}
'@
[Hands]::Init($JarvisPid)
function Reply($o) { [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress -Depth 4)); [Console]::Out.Flush() }
Reply @{ id = 0; r = 'ready' }
while ($null -ne ($line = $stdin.ReadLine())) {
  if (-not $line) { continue }
  $q = $line | ConvertFrom-Json
  try {
    $a = $q.a
    $r = switch ($q.op) {
      'windows' { [Hands]::List() }
      'gaming' { [Hands]::Gaming() }
      'focus' { [Hands]::Focus([string]$a) }
      'close' { [Hands]::Close([string]$a) }
      'keys' { [Hands]::Keys([int[]]$a) }
      'combo' { [Hands]::Combo([int[]]$a) }
      'type' { [Hands]::TypeText([string]$a) }
      'scroll' { [Hands]::Scroll([int]$a) }
      'click' { [Hands]::Click([string]$a) }
      'has' { [Hands]::Has([string]$a) }
      'read' { [Hands]::Read([string]$a) }
      'desktop' { (New-Object -ComObject Shell.Application).MinimizeAll(); 'all windows minimised' }
      'apps' { ,@(Get-StartApps | ForEach-Object { @{ Name = $_.Name; AppID = $_.AppID } }) }
      default { throw "unknown op $($q.op)" }
    }
    Reply @{ id = $q.id; r = $r }
  } catch {
    $e = $_.Exception; while ($e.InnerException) { $e = $e.InnerException }
    Reply @{ id = $q.id; e = $e.Message }
  }
}
