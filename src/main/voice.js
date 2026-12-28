// Text-to-speech with the existing local Jarvis Piper voice. One warm piper.exe process;
// each stdin line becomes a wav in a temp dir and piper prints its path on stdout.
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');
const feel = require('./feel');

class Voice {
  constructor(root) {
    this.exe = path.join(root, 'piper_runtime', 'piper', 'piper.exe');
    this.model = path.join(root, 'voices', 'jarvis-high.onnx');
    this.dir = path.join(os.tmpdir(), 'jarvis-v3-tts');
    this.proc = null; this.waiting = []; this.gen = 0;
  }
  available() { return fs.existsSync(this.exe) && fs.existsSync(this.model); }
  start() {
    if (this.proc || !this.available()) return;
    fs.mkdirSync(this.dir, { recursive: true });
    this.proc = spawn(this.exe, ['--model', this.model, '--output_dir', this.dir, '--length_scale', '0.97'], { windowsHide: true });
    this.proc.stderr.on('data', () => {});
    readline.createInterface({ input: this.proc.stdout }).on('line', file => {
      const w = this.waiting.shift(); if (!w) return;
      fs.readFile(file.trim(), (err, buf) => { fs.unlink(file.trim(), () => {}); w(err ? null : buf); });
    });
    this.proc.on('exit', () => { this.proc = null; this.waiting.splice(0).forEach(w => w(null)); });
  }
  // Resolves to a wav Buffer, or null if cancelled/failed.
  speak(text) {
    const how = feel.act(text), line = clean(how.text); if (!line) return Promise.resolve(null);
    this.start(); if (!this.proc) return Promise.resolve(null);
    const gen = this.gen;
    return new Promise(res => { this.waiting.push(buf => res(buf && gen === this.gen ? feel.shape(buf, how) : null)); this.proc.stdin.write(line + '\n'); });
  }
  cancel() { this.gen++; }   // in-flight lines still come back but are dropped
  stop() { this.proc?.kill(); }
}

// Speakable text: no code blocks, markdown symbols, or URLs; one line.
function clean(t) {
  return String(t).replace(/```[\s\S]*?```/g, ' ').replace(/`([^`]*)`/g, '$1').replace(/https?:\/\/\S+/g, 'the link')
    .replace(/[*_#>|~]/g, '').replace(/\s+/g, ' ').trim();
}

// Splits streamed text into sentences as they complete. A sentence normally ends where the next one starts; when he goes quiet
// to work ("On it, sir." and then a tool, or minutes of writing a file) nothing follows, so a finished one goes after half a second.
class Sentencer {
  constructor(onSentence) { this.buf = ''; this.on = onSentence; this.code = false; }
  push(t) {
    clearTimeout(this.wait); this.buf += t;
    let m;
    while ((m = this.buf.match(/^([\s\S]*?[.!?])(\s+)|^([\s\S]*?)\n\s*\n/))) {
      const s = m[1] ?? m[3]; this.buf = this.buf.slice(m[0].length);
      if (s.trim()) this.on(s);
    }
    if (/[^\d\s][.!?:…]["')\]*]*\s*$/.test(this.buf)) this.wait = setTimeout(() => this.flush(), 500);   // not after a digit: "3." may become 3.5
  }
  flush() { clearTimeout(this.wait); if (this.buf.trim()) this.on(this.buf); this.buf = ''; }
  reset() { clearTimeout(this.wait); this.buf = ''; }
}

// In conversation mode Claude answers "[quiet]" to words that weren't meant for him. Holds the start of a reply back until
// it is clear whether it is that; end() tells whether it was.
class Quiet {
  constructor(out) { this.out = out; this.held = ''; this.open = false; }
  push(t) {
    if (this.open) return this.out(t);
    this.held += t; const s = this.held.trimStart().toLowerCase();
    if (s.startsWith('[quiet]') || '[quiet]'.startsWith(s)) return;
    this.open = true; this.out(this.held);
  }
  end() {
    const quiet = !this.open && /^\s*\[quiet\]/i.test(this.held);
    if (!this.open && !quiet && this.held.trim()) this.out(this.held);
    this.held = ''; this.open = false; return quiet;
  }
}

// ElevenLabs, configured like old Jarvis/backtalk: voice id from backtalk/backtalk.json, key from
// ELEVENLABS_API_KEY or the Windows Credential Manager entry backtalk's keyring writes ("backtalk-elevenlabs").
// The key is only ever held in memory and sent to api.elevenlabs.io.
class Eleven {
  // Own settings (dataDir/elevenlabs.json: { voice_id }) win over backtalk's; own key lives in Credential Manager "jarvis-v3-elevenlabs".
  constructor(root, dataDir) {
    let cfg = {}, own = {};
    try { cfg = JSON.parse(fs.readFileSync(path.join(root, 'backtalk', 'backtalk.json'), 'utf8')).elevenlabs || {}; } catch {}
    try { own = JSON.parse(fs.readFileSync(path.join(dataDir || '', 'elevenlabs.json'), 'utf8')); } catch {}
    this.voiceId = own.voice_id || cfg.voice_id;
    this.enabled = own.enabled !== false && cfg.enabled !== false && !!this.voiceId && !process.env.JARVIS_NO_ELEVENLABS;
    // v4 Turbo laughs, sighs and whispers, at Flash's price and about its speed (elevenlabs.io/pricing/api, Dec 2026).
    this.model = process.env.JARVIS_ELEVEN_MODEL || own.model || 'eleven_v4_turbo';
    this.expressive = true; this.flatUntil = 0;   // Settings > Voice > Laughs and emotion; and a rest from v4 after it failed
    this.slots = ['jarvis-v3-elevenlabs', cfg.key_slot || 'backtalk-elevenlabs'];
    this._key = undefined; this.failed = false;
  }
  key() {
    if (this._key !== undefined) return this._key;
    this._key = process.env.ELEVENLABS_API_KEY || (this.keyStore && this.keyStore()) || this.slots.map(readWinCred).find(Boolean) || null;
    return this._key;
  }
  ready() { return this.enabled && !this.failed && !!this.key(); }
  acts() { return this.expressive && /^eleven_v[34]/.test(this.model) && Date.now() > this.flatUntil; }
  // v4 Turbo only talks over a socket. One per sentence, since sentences are made side by side; warm() has the first one
  // open before the brain has answered. An idle one costs nothing and ElevenLabs shuts it after 20 seconds.
  open() {
    const url = process.env.JARVIS_ELEVEN_WS || 'wss://api.elevenlabs.io/v1/text-to-dialogue/stream-input';
    const ws = new WebSocket(`${url}?model_id=${this.model}&output_format=mp3_44100_128`), voice = this.voiceId, key = this.key();
    const up = new Promise((ok, fail) => {
      ws.onopen = () => { ws.send(JSON.stringify({ voices: [voice], voice_settings: { stability: 0.5 }, xi_api_key: key })); ok(); };
      ws.onerror = () => fail(new Error('could not connect')); ws.onclose = e => fail(new Error(e.reason || `closed (${e.code})`));
    });
    up.catch(() => {});
    return { ws, up, voice, key, model: this.model };
  }
  warm() { if (this.ready() && this.acts() && !(this.spare?.ws.readyState <= 1)) this.spare = this.open(); }
  async perform(line) {
    let s = this.spare; this.spare = null;
    if (!s || s.ws.readyState > 1 || s.voice !== this.voiceId || s.key !== this.key() || s.model !== this.model) { s?.ws.close(); s = this.open(); }
    const { ws } = s, parts = []; let timer;
    try {
      return await new Promise((ok, fail) => {
        const wait = () => { clearTimeout(timer); timer = setTimeout(() => fail(new Error('no answer')), 6000); };
        wait();
        s.up.then(() => {
          ws.onmessage = e => {
            wait(); const m = JSON.parse(e.data);
            if (m.error) return fail(new Error(String(m.message || m.error)));
            if (m.audio) parts.push(Buffer.from(m.audio, 'base64'));
            if (m.is_final || m.isFinal) parts.length ? ok(Buffer.concat(parts)) : fail(new Error('no sound came back'));
          };
          ws.onclose = e => fail(new Error(e.reason || `closed (${e.code})`));   // half a sentence is no sentence: Flash says it whole
          ws.send(JSON.stringify({ inputs: [{ text: line, voice_id: s.voice }] })); ws.send('{"close_socket":true}');
        }).catch(fail);
      });
    } finally { clearTimeout(timer); ws.close(); }
  }
  async speak(text) {
    const line = clean(feel.plain(feel.tidy(text))); if (!line || !this.ready()) return null;   // a laugh and no words: not worth a request
    if (this.acts()) {
      try { return await this.perform(clean(feel.tidy(text))); }
      catch (e) { if (this.acts()) console.warn('[jarvis] ElevenLabs v4 failed, using Flash for ten minutes:', e.message); this.flatUntil = Date.now() + 600000; }
    }
    const model = /^eleven_v[34]/.test(this.model) ? 'eleven_flash_v2_5' : this.model;
    const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${this.voiceId}/stream?output_format=mp3_44100_128&optimize_streaming_latency=3`, {
      method: 'POST', headers: { 'xi-api-key': this.key(), 'content-type': 'application/json', accept: 'audio/mpeg' },
      body: JSON.stringify({ text: line, model_id: model }), signal: AbortSignal.timeout(15000),   // a hung request would block every later sentence
    });
    if (r.status === 401 || r.status === 402 || r.status === 403) this.failed = true;   // bad key / out of credit: stop trying, use Piper
    if (!r.ok) { const t = await r.text().catch(() => ''); const why = /voice_not_found|not found/i.test(t) ? 'voice ID not found in your account' : r.status === 401 ? 'API key rejected' : /quota|credit/i.test(t) ? 'out of credits' : ''; throw new Error(`ElevenLabs ${r.status}${why ? ': ' + why : ''} ${t.slice(0, 200)}`.trim()); }
    return Buffer.from(await r.arrayBuffer());
  }
}

// Reads a generic credential (keyring's Windows backend) via CredRead. Returns '' if absent.
function readWinCred(target) {
  if (process.platform !== 'win32') return '';
  const ps = `
$sig='[DllImport("advapi32.dll",CharSet=CharSet.Unicode,SetLastError=true)]public static extern bool CredEnumerate(string f,int fl,out int n,out IntPtr p);
[DllImport("advapi32.dll")]public static extern void CredFree(IntPtr p);
[StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)]public struct C{public int Flags;public int Type;public string Target;public string Comment;public long W;public int Size;public IntPtr Blob;public int Persist;public int AC;public IntPtr A;public string Alias;public string User;}';
Add-Type -MemberDefinition $sig -Name K -Namespace W;
$t='${target.replace(/[^\w.-]/g, '')}';$n=0;$p=[IntPtr]::Zero;
# CredEnumerate only allows a trailing '*' in its filter, so list everything (flag 1) and match here.
if([W.K]::CredEnumerate([NullString]::Value,1,[ref]$n,[ref]$p)){   # [NullString]: PowerShell turns $null into '' for string args
 for($i=0;$i -lt $n;$i++){
  $c=[Runtime.InteropServices.Marshal]::PtrToStructure([Runtime.InteropServices.Marshal]::ReadIntPtr($p,$i*[IntPtr]::Size),[type][W.K+C]);
  if($c.Size -gt 0 -and ($c.Target -eq $t -or $c.Target -like "*=$t" -or $c.Target -like "*@$t" -or $c.Target -like "$t@*")){
   $b=New-Object byte[] $c.Size;[Runtime.InteropServices.Marshal]::Copy($c.Blob,$b,0,$c.Size);
   $u=($b.Length -ge 2 -and $b[1] -eq 0);
   [Console]::Out.Write($(if($u){[Text.Encoding]::Unicode.GetString($b)}else{[Text.Encoding]::UTF8.GetString($b)}));break}}
 [W.K]::CredFree($p)}`;
  try {
    return require('child_process').execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 8000 }).toString().trim();
  } catch { return ''; }
}

// Picks ElevenLabs when it works, else local Piper. Each call returns { buf, engine } or null.
class Speech {
  constructor(root, dataDir) { this.eleven = new Eleven(root, dataDir); this.piper = new Voice(root); this.gen = 0; }
  engine() { return this.eleven.ready() ? 'elevenlabs' : this.piper.available() ? 'piper' : 'none'; }
  async speak(text) {
    text = String(text).replace(/\s*[—–]\s*/g, ', ');
    if (!this.eleven.expressive) text = feel.plain(feel.tidy(text));
    if (!feel.plain(feel.tidy(text)).trim()) return null;
    const gen = this.gen;
    let buf = null, engine = 'elevenlabs';
    if (this.eleven.ready()) { try { buf = await this.eleven.speak(text); } catch (e) { buf = null; console.warn('[jarvis] ElevenLabs failed, using local voice:', e.message); this.onError?.(e.message); } }
    if (!buf) { engine = 'piper'; buf = await this.piper.speak(text); }
    return buf && gen === this.gen ? { buf, engine } : null;
  }
  cancel() { this.gen++; this.piper.cancel(); }
  stop() { this.piper.stop(); }
}

module.exports = { Voice, Eleven, Speech, Sentencer, Quiet, clean };
