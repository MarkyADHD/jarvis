# Priority speaker: turns every other app down while Jarvis talks, and back up after. Kept open by src/main/duck.js.
# One number per line on stdin: 1 = back to normal, 0.6 = everyone else at 60% of where they were. Stdin closing = back to normal.
# These are the sliders in Windows' own volume mixer, on every output (a GoXLR shows up as several).
param([string]$Exe = '', [string]$File = '')
Add-Type -TypeDefinition @'
using System; using System.Collections.Generic; using System.Globalization; using System.IO; using System.Linq; using System.Runtime.InteropServices; using System.Threading;
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class Enumerator { }
[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IMMDeviceEnumerator { void EnumAudioEndpoints(int flow, int state, out IMMDeviceCollection c); }
[ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IMMDeviceCollection { void GetCount(out int n); void Item(int i, out IMMDevice d); }
[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IMMDevice { void Activate(ref Guid iid, int ctx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o); }
[ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IAudioSessionManager2 { void GetAudioSessionControl(IntPtr g, int f, out IntPtr c); void GetSimpleAudioVolume(IntPtr g, int f, out IntPtr v); void GetSessionEnumerator(out IAudioSessionEnumerator e); }
[ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IAudioSessionEnumerator { void GetCount(out int n); void GetSession(int i, [MarshalAs(UnmanagedType.IUnknown)] out object s); }
[ComImport, Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface IAudioSessionControl2 {
  void GetState(out int s); void GetDisplayName(out IntPtr p); void SetDisplayName(IntPtr p, IntPtr c); void GetIconPath(out IntPtr p); void SetIconPath(IntPtr p, IntPtr c);
  void GetGroupingParam(out Guid g); void SetGroupingParam(ref Guid g, IntPtr c); void RegisterAudioSessionNotification(IntPtr n); void UnregisterAudioSessionNotification(IntPtr n);
  void GetSessionIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string s); void GetSessionInstanceIdentifier([MarshalAs(UnmanagedType.LPWStr)] out string s); }
[ComImport, Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)] interface ISimpleAudioVolume { void SetMasterVolume(float v, ref Guid c); void GetMasterVolume(out float v); }

public static class Duck {
  class App { public object S; public string Id; public float Was, Now; public bool Lost; }   // Was = his own setting, Now = what we last set
  class Low { public float Was, Set; }
  static Dictionary<string, App> held = new Dictionary<string, App>();
  // Windows remembers an app's volume. One that closes (or a PC that goes off) while turned down would come back quiet, so what
  // was turned down is kept in a file until it has been put back, and put right the next time that app is seen.
  static Dictionary<string, Low> owed = new Dictionary<string, Low>();
  static string exe = "", file; static volatile float want = 1; static volatile bool quit; static bool changed; static AutoResetEvent woke = new AutoResetEvent(false);
  static Guid none = Guid.Empty;
  static bool Same(float a, float b) { return Math.Abs(a - b) < 0.006f; }
  static float Get(App a) { float v; ((ISimpleAudioVolume)a.S).GetMasterVolume(out v); return v; }
  static void Set(App a, float v) { ((ISimpleAudioVolume)a.S).SetMasterVolume(v, ref none); a.Now = Get(a); }

  static List<App> Apps() {
    var r = new List<App>(); IMMDeviceCollection ds; int n, k; ((IMMDeviceEnumerator)new Enumerator()).EnumAudioEndpoints(0, 1, out ds); ds.GetCount(out n);
    for (int i = 0; i < n; i++) try {
      IMMDevice d; object o; IAudioSessionEnumerator e; var iid = typeof(IAudioSessionManager2).GUID; ds.Item(i, out d); d.Activate(ref iid, 23, IntPtr.Zero, out o);
      ((IAudioSessionManager2)o).GetSessionEnumerator(out e); e.GetCount(out k);
      for (int j = 0; j < k; j++) try {
        object s; string id; e.GetSession(j, out s); ((IAudioSessionControl2)s).GetSessionIdentifier(out id);
        if (exe != "" && id.IndexOf(exe + "%b", StringComparison.OrdinalIgnoreCase) >= 0) continue;   // Jarvis himself
        var a = new App { S = s, Id = id }; a.Was = a.Now = Get(a); r.Add(a);
      } catch { }
    } catch { }   // unplugged this very moment
    return r;
  }
  static void Save() { if (!changed) return; changed = false; try { if (owed.Count == 0) File.Delete(file); else File.WriteAllLines(file, owed.Select(o => F(o.Value.Was) + " " + F(o.Value.Set) + " " + o.Key)); } catch { } }
  static string F(float v) { return v.ToString("R", CultureInfo.InvariantCulture); }
  static void Load() { try { foreach (var l in File.ReadAllLines(file)) { var p = l.Split(new[] { ' ' }, 3); owed[p[2]] = new Low { Was = float.Parse(p[0], CultureInfo.InvariantCulture), Set = float.Parse(p[1], CultureInfo.InvariantCulture) }; } } catch { } }

  static void Collect(float level) {   // level 1 = only put right what is owed
    foreach (var a in Apps()) try {
      string key; ((IAudioSessionControl2)a.S).GetSessionInstanceIdentifier(out key); if (held.ContainsKey(key)) continue;
      Low o; if (owed.TryGetValue(a.Id, out o)) { if (Same(a.Now, o.Set)) { Set(a, o.Was); a.Was = o.Was; } owed.Remove(a.Id); changed = true; }
      if (level < 1) { held[key] = a; owed[a.Id] = new Low { Was = a.Was, Set = a.Was * level }; changed = true; }
    } catch { }
    Save();
  }
  static void Apply(float g) {
    foreach (var a in held.Values) if (!a.Lost) try {
      if (!Same(Get(a), a.Now)) { a.Lost = true; owed.Remove(a.Id); changed = true; continue; }   // he moved the slider himself: his from here on
      Set(a, g == 1 ? a.Was : a.Was * g);
    } catch { a.Lost = true; }
  }
  static void Finish() {
    foreach (var a in held.Values) if (!a.Lost) try { int s; ((IAudioSessionControl2)a.S).GetState(out s); if (s != 2) { owed.Remove(a.Id); changed = true; } } catch { }   // 2 = the app has gone: still owed
    held.Clear(); Save();
  }
  static void Read() {
    var i = new StreamReader(Console.OpenStandardInput()); string l; float v;
    while ((l = i.ReadLine()) != null) if (float.TryParse(l.Trim(), NumberStyles.Float, CultureInfo.InvariantCulture, out v)) { want = Math.Max(0, Math.Min(1, v)); woke.Set(); }
    want = 1; quit = true; woke.Set();
  }
  public static void Run(string e, string f) {
    exe = e.Length > 2 ? e.Substring(2) : ""; file = f; Load(); if (owed.Count > 0) Collect(1);
    var t = new Thread(Read); t.IsBackground = true; t.Start(); Console.WriteLine("ready");
    float g = 1;
    while (true) {
      if (!quit) woke.WaitOne();
      float w = want; if (w < 1) Collect(w);   // sent again every 2 s while he talks: picks up apps that started since
      if (w < 1 && g == w) Apply(g);
      while (g != (w = want)) { float s = w < g ? 0.06f : 0.025f; g = Math.Abs(w - g) <= s ? w : g + Math.Sign(w - g) * s; Apply(g); Thread.Sleep(15); }   // down in about 0.1 s, up in 0.25 s
      if (g == 1 && held.Count > 0) Finish();
      if (quit) return;
    }
  }
}
'@
[Duck]::Run($Exe, $File)
