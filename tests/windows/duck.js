// Inside Electron: the real app, except his voice is 6 s of a tone (no voice files in the repo).
if (process.versions.electron) {
  const path = require('path'), root = path.join(__dirname, '..', '..'), { Speech } = require(path.join(root, 'src', 'main', 'voice'));
  Speech.prototype.speak = async function () { return { buf: require('fs').readFileSync(process.env.JDUCK), engine: 'piper' }; };
  require(path.join(root, 'src', 'main', 'main.js')); return;
}
// Priority speaker on a real Windows with a sound card (VB-CABLE, set up by CI): other programs play sound, the helper turns them
// down and back up, and the volumes Windows reports must follow. node tests/windows/duck.js
const { spawn, execFileSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const root = path.join(__dirname, '..', '..'), wait = ms => new Promise(r => setTimeout(r, ms));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jduck-')), wav = path.join(tmp, 'tone.wav'), file = path.join(tmp, 'duck.txt');
let bad = 0; const check = (name, ok, more = '') => { if (!ok) bad++; console.log((ok ? 'ok     ' : 'FAILED ') + name + ' ' + more); };
const tone = (to, secs) => { const n = 44100 * secs, b = Buffer.alloc(44 + n * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(44100, 24); b.writeUInt32LE(88200, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40); for (let i = 0; i < n; i++) b.writeInt16LE(Math.sin(i / 16) * 6000, 44 + i * 2); fs.writeFileSync(to, b); };
tone(wav, 240); tone(path.join(tmp, 'voice.wav'), 6);
const PS = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const player = () => spawn(PS, ['-NoProfile', '-Command', `(New-Object Media.SoundPlayer '${wav}').PlaySync()`]);
const src = fs.readFileSync(path.join(root, 'src', 'tools', 'duck.ps1'), 'utf8');
// The same code, only to look or to move a slider: prints "volume|session".
const peek = path.join(tmp, 'peek.ps1'); fs.writeFileSync(peek, src.replace("static List<App> Apps()", "public static string Look() { return string.Join(\"\\n\", Apps().Select(a => F(a.Now) + \"|\" + a.Id)); } public static void Move(string n, float v) { foreach (var a in Apps()) if (a.Id.Contains(n)) Set(a, v); }\n  static List<App> Apps()")
  .replace('[Duck]::Run($Exe, $File)', 'if ($File) { [Duck]::Move($Exe, [float]$File) }; [Duck]::Look()'));
const look = (...a) => execFileSync(PS, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', peek, ...a]).toString().trim().split(/\r?\n/).filter(Boolean).map(l => ({ v: +l.slice(0, l.indexOf('|')), id: l.slice(l.indexOf('|') + 1) }));
const of = (l, n = 'powershell.exe') => l.filter(x => x.id.includes(n)).map(x => +x.v.toFixed(2));
const helper = async (exe = 'C:\\nobody\\here.exe') => { const p = spawn(PS, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(root, 'src', 'tools', 'duck.ps1'), '-Exe', exe, '-File', file]);
  p.stderr.on('data', d => process.stderr.write(d)); await new Promise((r, x) => { p.stdout.once('data', r); p.once('exit', c => x(new Error('helper stopped: ' + c))); }); return p; };
const is = (l, v) => l.length > 0 && l.every(x => Math.abs(x - v) < 0.02);
(async () => {
  let a = player(); await wait(4000);
  let l = look('powershell.exe', '0.5'); check('a program playing sound is seen, at half volume', is(of(l), 0.5), JSON.stringify(l));
  let h = await helper(); h.stdin.write('0.6\n'); await wait(1000); check('down to 60% of where it was', is(of(look()), 0.3), of(look()));
  h.stdin.write('0.6\n'); await wait(500); check('told again: not down twice', is(of(look()), 0.3), of(look()));
  h.stdin.write('1\n'); await wait(1000); check('back where it was', is(of(look()), 0.5), of(look())); check('nothing left owed', !fs.existsSync(file));
  h.stdin.write('0.6\n'); await wait(1000); look('powershell.exe', '0.9'); h.stdin.write('1\n'); await wait(1000); check('a slider he moved himself meanwhile is left alone', is(of(look()), 0.9), of(look()));
  look('powershell.exe', '0.5'); h.stdin.write('0.6\n'); await wait(1000); h.stdin.end(); await wait(1500); check('Jarvis closing mid-sentence puts it back', is(of(look()), 0.5), of(look()));
  h = await helper(); h.stdin.write('0.6\n'); await wait(1000); h.kill(); await wait(500); check('helper killed mid-sentence: still down', is(of(look()), 0.3), of(look()));
  h = await helper(); await wait(500); check('and put right the next time it starts', is(of(look()), 0.5), of(look()));
  h.stdin.write('0.6\n'); await wait(1000); a.kill(); await wait(1000); h.stdin.write('1\n'); await wait(1000); check('a program closed while turned down is still owed', fs.existsSync(file));
  a = player(); await wait(4000); console.log('       it came back at', of(look())); h.stdin.write('0.6\n'); await wait(1000); h.stdin.write('1\n'); await wait(1000); check('and is back where it was after his next sentence', is(of(look()), 0.5), of(look()));
  h.stdin.end(); h = await helper(PS); h.stdin.write('0.6\n'); await wait(1000); check('Jarvis never turns himself down', is(of(look()), 0.5), of(look())); h.stdin.end(); a.kill();

  // The whole app: his local voice talks, the other program goes down and comes back up.
  if (!fs.existsSync(path.join(root, 'node_modules', 'electron'))) { console.log('       no electron here: app part skipped'); process.exit(bad ? 1 : 0); }
  const data = path.join(tmp, 'data', 'data'); fs.mkdirSync(data, { recursive: true }); fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ brain: 'local', localUrl: 'http://127.0.0.1:9/v1', localModel: 'none' }));
  const app = spawn(require('electron'), [__filename, '--no-sandbox', '--remote-debugging-port=9338'], { cwd: root, env: { ...process.env, JDUCK: path.join(tmp, 'voice.wav'), JARVIS_USER_DATA: path.join(tmp, 'data'), JARVIS_NO_ELEVENLABS: '1', JARVIS_CLAUDE_BIN: path.join(tmp, 'no-claude-here') } });
  app.stderr.on('data', d => /\[renderer\]|\[jarvis\]|Error/.test(d) && process.stderr.write(d));
  let page; for (let i = 0; i < 60 && !page; i++) { await wait(1000); page = await fetch('http://127.0.0.1:9338/json').then(r => r.json()).then(x => x.find(p => /hud\.html/.test(p.url))).catch(() => null); }
  if (!page) throw new Error('the HUD never opened');
  const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, x) => { ws.onopen = r; ws.onerror = x; });
  let n = 0; const wants = new Map(); ws.onmessage = m => { const d = JSON.parse(m.data); wants.get(d.id)?.(d.result); };
  const js = expression => new Promise(r => { wants.set(++n, x => r(x?.result?.value ?? x?.exceptionDetails?.exception?.description)); ws.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true, userGesture: true } })); });
  await wait(os.uptime() < 900 ? 55000 : 12000);   // boot, and on a fresh PC the HUD reloads itself at 15 and 45 s
  a.kill(); a = player(); await wait(4000); look('powershell.exe', '0.5');
  console.log('       settings:', await js(`jarvis.getSettings().then(s => { $('sPriority').value = s.priority; return s.priority + ' / ' + $('sPriority').selectedOptions[0].text; })`));
  const speak = async () => { js(`jarvis.say('This is a test sentence.')`); await wait(300); return js('Voice.busy()'); };
  console.log('       talking:', await speak()); await wait(3000); l = look(); check('he talks: the other program is down', is(of(l), 0.13), JSON.stringify(l)); check('and he is not', is(of(l, 'electron.exe'), 1));
  await wait(6000); check('he is done: back up', is(of(look()), 0.5), of(look()));
  js('Mic.start()'); await wait(2500); check('he is being talked to (mic button): down', is(of(look()), 0.13), `${of(look())} ${await js('Mic.active()')}`); await js('Mic.stop()'); await wait(3000); check('and back up after', is(of(look()), 0.5), of(look()));
  await js(`jarvis.setSettings({ priority: 'off' })`); await speak(); await wait(2500); check('switched off: left alone while he talks', is(of(look()), 0.5), of(look()));
  await js(`jarvis.setSettings({ priority: 'lot' })`); await wait(5000); await speak(); await wait(2500); check('a lot: nearly gone', is(of(look()), 0.04), of(look()));
  await js('location.reload()'); await wait(8000); check('the HUD reloading mid-sentence brings it back up', is(of(look()), 0.5), of(look()));
  a.kill(); app.kill(); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
