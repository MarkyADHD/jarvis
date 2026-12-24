# Jarvis's hands: one PowerShell that stays open, so a key press or click costs milliseconds instead of a new process.
# One JSON request per line on stdin ({id, op, a}), one JSON answer per line on stdout. Driven by src/main/hands.js.
# Buttons and text boxes are found by name through Windows UI Automation (what screen readers use), not by screenshot.
param([int]$JarvisPid = 0)
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
$stdin = New-Object IO.StreamReader ([Console]::OpenStandardInput()), (New-Object Text.UTF8Encoding $false)
Add-Type -ReferencedAssemblies UIAutomationClient, UIAutomationTypes, WindowsBase, System.Core -TypeDefinition @'
using System; using System.Collections.Generic; using System.Diagnostics; using System.Linq; using System.Runtime.InteropServices;
using System.Text; using System.Text.RegularExpressions; using System.Threading; using System.Windows.Automation;
public class Win { public IntPtr H; public int Pid; public string Proc; public string Title; public bool Popup; }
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
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT v, int n);
  [DllImport("user32.dll")] static extern uint MapVirtualKey(uint v, uint kind);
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
    // An open Start menu or search box holds the front and won't hand it over: shut it with Esc first.
    if (Regex.IsMatch(InFront(), "^(StartMenuExperienceHost|SearchHost|SearchApp)$", RegexOptions.IgnoreCase)) {
      keybd_event(0x1B, 0, 0, IntPtr.Zero); keybd_event(0x1B, 0, 2, IntPtr.Zero);
      for (int i = 0; i < 30 && Regex.IsMatch(InFront(), "^(StartMenuExperienceHost|SearchHost|SearchApp)$", RegexOptions.IgnoreCase); i++) Thread.Sleep(10);
      if (GetForegroundWindow() == w.H) return;
    }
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
  static bool Real(IntPtr h) {
    int cloaked; RECT r; if (!IsWindowVisible(h) || (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0)) return false;
    return GetWindowRect(h, out r) && r.R - r.L >= 20 && r.B - r.T >= 20;
  }
  static Win Titled(List<Win> ws, int pid) { return ws.FirstOrDefault(x => x.Pid == pid && !IsIconic(x.H)); }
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
      else if (Real(f)) w = new Win { H = f, Pid = pid, Proc = what, Title = what, Popup = true };   // an app's untitled pop-up is still what he's looking at
      else w = Titled(ws, pid) ?? ws.FirstOrDefault(x => !IsIconic(x.H));   // an invisible helper window took the front (a console app has one): he means the app itself
    }
    if (w == null) throw new Exception("no app window in front (" + what + " is)");
    // The one hard limit: never touch virus protection.
    if (Regex.IsMatch(w.Title + " " + w.Proc, "Windows Security|SecHealthUI|Defender|antivirus", RegexOptions.IgnoreCase)) throw new Exception("that is the virus protection window, he has to use it himself");
    if (front) Front(w);
    return w;
  }
  public static string InFront() { int pid; GetWindowThreadProcessId(GetForegroundWindow(), out pid); try { return Process.GetProcessById(pid).ProcessName; } catch { return "?"; } }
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
    foreach (var v in vks) keybd_event((byte)v, Scan(v), Ext(v), IntPtr.Zero); Thread.Sleep(30);
    foreach (var v in vks.Reverse()) keybd_event((byte)v, Scan(v), Ext(v) | 2, IntPtr.Zero); return "ok";
  }
  static byte Scan(int v) { return (byte)MapVirtualKey((uint)v, 0); }   // games and web apps tell keys apart by this (idea: Opensky)
  static int Ext(int v) { return (v >= 0x21 && v <= 0x28) || v == 0x2D || v == 0x2E || v == 0x5B ? 1 : 0; }   // arrows, Home/End, Win
  // One character at a time: sent as one big burst, Windows 11 Notepad garbled them ("3.4.0" came out "444.0" on his PC).
  // hands.js sends long text in pieces; "more" = carry on in the same window. If he moves to another app meanwhile, stop: the rest isn't for that one.
  static Win typing;
  public static string TypeText(string s, bool more) {
    var w = more ? typing : Target(true); if (w == null) throw new Exception("nothing to carry on typing in"); typing = w;
    foreach (var c in s.Replace("\r", "")) {
      int pid; GetWindowThreadProcessId(GetForegroundWindow(), out pid); if (pid != w.Pid) throw new Exception("another window came to the front while typing into " + w.Title + ", so only part of the text is there");
      var a = new[] { 0, 2 }.Select(up => new INPUT { type = 1, k = c == '\n' ? new KEY { vk = 13, flags = up } : new KEY { scan = c, flags = 4 | up } }).ToArray();
      if (SendInput(2, a, Marshal.SizeOf(typeof(INPUT))) == 0) throw new Exception("Windows blocked typing into " + w.Title + " (is it running as administrator?)");
      Thread.Sleep(5);
    }
    return "typed into " + w.Title;
  }
  public static string Scroll(int notches) {
    var w = Target(true); var r = AutomationElement.FromHandle(w.H).Current.BoundingRectangle;
    SetCursorPos((int)(r.X + r.Width / 2), (int)(r.Y + r.Height / 2)); mouse_event(0x800, 0, 0, notches * 120, IntPtr.Zero); return "ok";
  }

  static readonly ControlType[] Kinds = { ControlType.Button, ControlType.SplitButton, ControlType.MenuItem, ControlType.TabItem, ControlType.Hyperlink, ControlType.CheckBox,
    ControlType.RadioButton, ControlType.ListItem, ControlType.TreeItem, ControlType.ComboBox, ControlType.Edit, ControlType.Document, ControlType.DataItem };
  // An app busy drawing itself can answer with a passing error ("Unrecognized error", 1 in 135 folder windows): only looking, so ask again.
  static List<AutomationElement> Controls(Win w) {
    for (int go = 0; ; go++) try { return Look(w); } catch (Exception x) { if (go == 3 || !(x is COMException || x is ElementNotAvailableException)) throw; Thread.Sleep(100); }
  }
  static List<AutomationElement> Look(Win w) {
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
  // For apps that hide their buttons: where the window in front is, so it can be read or looked at as a picture.
  static IntPtr looked; static int[] box;
  public static int[] Box() {
    var w = Target(true); RECT r; if (DwmGetWindowAttribute(w.H, 9, out r, 16) != 0 || r.R - r.L < 20 || r.B - r.T < 20) throw new Exception("can't see " + w.Title);   // 9 = what's drawn, without the invisible border
    looked = w.H; return box = new[] { r.L, r.T, r.R - r.L, r.B - r.T };
  }
  public static void ClickXY(int x, int y) { SetCursorPos(x, y); Thread.Sleep(15); mouse_event(2, 0, 0, 0, IntPtr.Zero); mouse_event(4, 0, 0, 0, IntPtr.Zero); }
  // x and y are thousandths across and down the picture "look" took. Another or a moved window = look again, never click blind.
  public static string ClickAt(int x, int y) {
    var h = looked; var b = box; if (b == null) throw new Exception("run look first");
    if (x < 0 || y < 0 || x > 1000 || y > 1000) throw new Exception("x and y go from 0 to 1000");
    if (!Box().SequenceEqual(b) || looked != h) { box = null; throw new Exception("a different window is in front, or it moved: look again"); }
    ClickXY(b[0] + Math.Min(b[2] - 1, b[2] * x / 1000), b[1] + Math.Min(b[3] - 1, b[3] * y / 1000)); return "clicked at " + x + " " + y;
  }
  // A label read off the picture: the whole label or nothing, and only if it's there once (idea: Opensky's matchLabel).
  public static int Label(string q, string[] labels) {
    var n = Flat(q); if (n.Length < 2) return -1;
    var hit = Enumerable.Range(0, labels.Length).Where(i => Flat(labels[i]) == n).ToList();
    if (hit.Count > 1) throw new Exception("several things say \"" + q + "\" on screen");
    return hit.Count == 1 ? hit[0] : -1;
  }
  public static string Click(string q) {
    var w = Target(true); var all = Controls(w); var e = Pick(all, q);
    if (e == null && w.Popup) { var m = Titled(Windows(), w.Pid); if (m != null) { var mine = Controls(m); var x = Pick(mine, q); if (x != null) { Front(m); w = m; all = mine; e = x; } } }   // not on the pop-up: on the app's own window?
    if (e == null) throw new Exception("nothing called \"" + q + "\" in " + w.Title + (all.Count < 6 ? " (it hides its buttons)" : ""));   // only minimise, maximise and close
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
    if (w.Popup && Controls(w).Count == 0) w = Titled(Windows(), w.Pid) ?? w;
    var o = new List<string>(); var seen = new HashSet<string>();
    foreach (var e in Controls(w)) {
      var line = Kind(e) + ": " + e.Cached.Name; object p;
      if (e.Cached.IsPassword) line += " (password box)";
      else if (e.Cached.ControlType == ControlType.Edit) try { if (e.TryGetCurrentPattern(ValuePattern.Pattern, out p)) { var v = ((ValuePattern)p).Current.Value; if (v != "") line += " = " + (v.Length > 120 ? v.Substring(0, 120) + "..." : v); } } catch { }
      if (line.EndsWith(": ") || !seen.Add(line)) continue;
      o.Add(line); if (o.Count == 150) { o.Add("... (more not shown)"); break; }
    }
    return "[" + w.Proc + ": " + w.Title + "]\n" + (o.Count > 0 ? string.Join("\n", o) : "(this app shows no readable buttons)");
  }
}
'@
[Hands]::Init($JarvisPid)
# Reads the text on the window in front with Windows' own text recognition. Nothing leaves the PC.
function Wait-Op($op, $type) { $t = $script:asTask.MakeGenericMethod($type).Invoke($null, @($op)); [void]$t.Wait(6000); $t.Result }
function Photo($b) {
  $p = New-Object Drawing.Bitmap $b[2], $b[3]; $g = [Drawing.Graphics]::FromImage($p)
  try { $g.CopyFromScreen($b[0], $b[1], 0, 0, $p.Size) } finally { $g.Dispose() }; $p
}
function Resize($p, $k) { $n = New-Object Drawing.Bitmap $p, ([int]($p.Width * $k)), ([int]($p.Height * $k)); $p.Dispose(); $n }
function Labels {
  if (-not $script:ocr) {
    Add-Type -AssemblyName System.Drawing, System.Runtime.WindowsRuntime
    [void][Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
    [void][Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType = WindowsRuntime]
    $script:asTask = [WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.IsGenericMethod -and $_.GetGenericArguments().Count -eq 1 -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' } | Select-Object -First 1
    $script:ocr = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
    if (-not $script:ocr) { throw 'Windows has no text recognition for his language' }
  }
  $b = [Hands]::Box(); $p = Photo $b
  # Small text is read better at double size; there's also a largest size it takes.
  $k = [Math]::Min($(if ($b[2] -lt 2000) { 2 } else { 1 }), [Windows.Media.Ocr.OcrEngine]::MaxImageDimension / [Math]::Max($b[2], $b[3])); if ($k -ne 1) { $p = Resize $p $k }
  $m = New-Object IO.MemoryStream; $p.Save($m, [Drawing.Imaging.ImageFormat]::Bmp); $p.Dispose(); $m.Position = 0
  $dec = Wait-Op ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync([IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($m))) ([Windows.Graphics.Imaging.BitmapDecoder])
  $bmp = Wait-Op ($dec.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  $read = Wait-Op ($script:ocr.RecognizeAsync($bmp)) ([Windows.Media.Ocr.OcrResult]); $m.Dispose()
  foreach ($line in $read.Lines) {
    $t = ''; $l = 0; $top = 0; $e = 0; $bot = 0
    # One line can hold several labels (a menu bar): a gap wider than the letters are tall starts a new one.
    foreach ($w in $line.Words) {
      $q = $w.BoundingRect
      if ($t -and $q.X - $e -gt 1.1 * $q.Height) { @{ t = $t; x = [int]($b[0] + ($l + $e) / 2 / $k); y = [int]($b[1] + ($top + $bot) / 2 / $k) }; $t = '' }
      if ($t) { $t += ' ' + $w.Text; $top = [Math]::Min($top, $q.Y); $bot = [Math]::Max($bot, $q.Y + $q.Height) } else { $t = $w.Text; $l = $q.X; $top = $q.Y; $bot = $q.Y + $q.Height }
      $e = $q.X + $q.Width
    }
    if ($t) { @{ t = $t; x = [int]($b[0] + ($l + $e) / 2 / $k); y = [int]($b[1] + ($top + $bot) / 2 / $k) } }
  }
}
function Find-Label($name) { $all = @(Labels); $i = [Hands]::Label($name, [string[]]@($all | ForEach-Object { $_.t })); if ($i -ge 0) { $all[$i] } }
function Reply($o) { [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress -Depth 4)); [Console]::Out.Flush() }
Reply @{ id = 0; r = 'ready' }
while ($null -ne ($line = $stdin.ReadLine())) {
  if (-not $line) { continue }
  $q = $line | ConvertFrom-Json
  try {
    $a = $q.a
    $r = switch ($q.op) {
      'windows' { [Hands]::List() }
      'infront' { [Hands]::InFront() }
      'gaming' { [Hands]::Gaming() }
      'focus' { [Hands]::Focus([string]$a) }
      'close' { [Hands]::Close([string]$a) }
      'keys' { [Hands]::Keys([int[]]$a) }
      'combo' { [Hands]::Combo([int[]]$a) }
      'type' { [Hands]::TypeText([string]$a, $false) }
      'typemore' { [Hands]::TypeText([string]$a, $true) }
      'scroll' { [Hands]::Scroll([int]$a) }
      'click' { [Hands]::Click([string]$a) }
      'box' { ,[Hands]::Box() }
      'clicktext' { $x = Find-Label ([string]$a); if (-not $x) { throw "nothing called `"$a`" on screen" }; [Hands]::ClickXY($x.x, $x.y); "clicked the word $($x.t)" }
      'hastext' { [bool](Find-Label ([string]$a)) }
      'text' { (@(Labels) | ForEach-Object { $_.t }) -join "`n" }
      'clickat' { [Hands]::ClickAt([int]$a[0], [int]$a[1]) }
      'look' {
        Add-Type -AssemblyName System.Drawing; [void](New-Item -ItemType Directory -Force (Split-Path $a)); $b = [Hands]::Box(); $p = Photo $b
        $k = [Math]::Min(1, 1400 / [Math]::Max($b[2], $b[3])); if ($k -lt 1) { $p = Resize $p $k }
        $p.Save([string]$a, [Drawing.Imaging.ImageFormat]::Png); $p.Dispose(); "picture of the window saved"
      }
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
