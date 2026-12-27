// Jarvis on speakers, on a real Windows with a pretend sound card whose output is wired straight back into its microphone
// (VB-CABLE, set up by CI): another program plays speech, and the microphone the HUD opens must not hear it.
// node tests/windows/echo.js
const { spawn, execFileSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const root = path.join(__dirname, '..', '..'), wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jecho-')), wav = path.join(tmp, 'talk.wav');
  const ps = c => execFileSync('powershell.exe', ['-NoProfile', '-Command', c]);
  ps(`Add-Type -AssemblyName System.Speech; $s = New-Object Speech.Synthesis.SpeechSynthesizer; $s.SetOutputToWaveFile('${wav}'); $s.Speak('${'Jarvis, turn the lights off. The weather tomorrow is grey with some rain in the afternoon. Jarvis, open Spotify. '.repeat(3)}'); $s.Dispose()`);
  const data = path.join(tmp, 'data', 'data'); fs.mkdirSync(data, { recursive: true }); fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ brain: 'local', localUrl: 'http://127.0.0.1:9/v1', localModel: 'none' }));
  const app = spawn(require('electron'), ['.', '--no-sandbox', '--remote-debugging-port=9336'], { cwd: root, env: { ...process.env, JARVIS_USER_DATA: path.join(tmp, 'data'), JARVIS_NO_ELEVENLABS: '1', JARVIS_CLAUDE_BIN: path.join(tmp, 'no-claude-here') } });
  app.stderr.on('data', d => /\[renderer\]|\[jarvis\]|Error/.test(d) && process.stderr.write(d));
  let page; for (let i = 0; i < 60 && !page; i++) { await wait(1000); page = await fetch('http://127.0.0.1:9336/json').then(r => r.json()).then(l => l.find(p => /hud\.html/.test(p.url))).catch(() => null); }
  assert.ok(page, 'the HUD never opened');
  const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, x) => { ws.onopen = r; ws.onerror = x; });
  let n = 0; const wants = new Map(); ws.onmessage = m => { const d = JSON.parse(m.data); wants.get(d.id)?.(d.result); };
  const js = expression => new Promise(r => { wants.set(++n, x => r(x?.result?.value ?? x?.exceptionDetails?.exception?.description)); ws.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } })); });
  await wait(os.uptime() < 700 ? 50000 : 10000);   // boot, and on a fresh PC the HUD reloads itself at 15 and 45 s
  // How loud the microphone is, second by second, while the other program talks.
  const listen = all => { const p = spawn('powershell.exe', ['-NoProfile', '-Command', `(New-Object Media.SoundPlayer '${wav}').PlaySync()`]);
    return js(`(async () => { micAll = ${all}; micSure = false; const s = await openMic(), t = s.getAudioTracks()[0], c = new AudioContext(), a = c.createAnalyser(), b = new Float32Array(a.fftSize = 2048), out = [];
      c.createMediaStreamSource(s).connect(a);
      for (let i = 0; i < 14; i++) { let e = 0; for (let k = 0; k < 20; k++) { await new Promise(r => setTimeout(r, 50)); a.getFloatTimeDomainData(b); e += b.reduce((x, v) => x + v * v, 0) / b.length; } out.push(+Math.sqrt(e / 20).toFixed(4)); }
      const r = { mode: t.getSettings().echoCancellation, fellBack: ${all} && !micAll, state: t.readyState, label: t.label, out }; t.stop(); c.close(); return JSON.stringify(r); })()`).then(r => { p.kill(); console.log(all ? 'every sound:  ' : 'his own only: ', r); return JSON.parse(r); }); };
  const own = await listen(false); await wait(1500); const all = await listen(true);
  let bad = 0; const check = (name, ok) => { if (!ok) bad++; console.log((ok ? 'ok     ' : 'FAILED ') + name); };
  const loud = r => r.out.slice(6).reduce((a, b) => a + b, 0) / 8;   // once it has had a few seconds to learn the room
  check('the pretend sound card works: the other program is heard when only his own voice is cancelled', loud(own) > 0.02);
  check('the microphone stays open with every sound cancelled', all.state === 'live' && !all.fellBack && all.mode === 'all');
  check(`and the other program is gone from it (${loud(own).toFixed(3)} to ${loud(all).toFixed(4)})`, loud(all) < 0.005);
  app.kill(); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
