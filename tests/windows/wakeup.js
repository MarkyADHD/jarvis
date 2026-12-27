// Woken like in the film, for real: the whole app, minimised, with a pretend microphone (two claps, then "wake up, daddy's
// home"), the real speech recognition, a song file, and no brain at all. node tests/windows/wakeup.js
// JWAKE_CLIPS=<folder of 1.wav to 4.wav, 16 kHz> swaps Windows' voice for ready-made clips (and JWAKE_WORDS=1 the recognition), to run it on Linux.
const { spawn, execFileSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const root = path.join(__dirname, '..', '..'), dir = process.env.JWAKE, wait = ms => new Promise(r => setTimeout(r, ms));
const SAID = ["Wake up, daddy's home.", 'Stop the music.', "Wake up, daddy's home.", 'Wake up, Jarvis.'];

if (process.versions.electron) {   // inside the app: his voice is a short recording, and what the window does is written down
  const { Speech } = require('../../src/main/voice'), clip = fs.readFileSync(path.join(dir, 'brief.wav')), { app, BrowserWindow } = require('electron');
  Speech.prototype.speak = async function () { await wait(300); return { buf: clip, engine: 'piper' }; };
  let began = 0;
  if (process.env.JWAKE_WORDS) require('../../src/main/stt').transcribe = async pcm => { const v = await require('../../src/main/vad').scan(pcm), s = (Date.now() - began) / 1000; return v.filter(p => p > 0.5).length > 4 ? SAID[s < 14 ? 0 : s < 22 ? 1 : s < 30 ? 2 : 3] : ''; };
  app.whenReady().then(() => setInterval(() => { const w = BrowserWindow.getAllWindows().find(w => /hud\.html/.test(w.webContents.getURL())); if (!w) return;
    if (fs.existsSync(path.join(dir, 'minimise'))) { fs.rmSync(path.join(dir, 'minimise')); began = Date.now(); process.platform === 'win32' ? w.minimize() : w.hide(); }
    fs.writeFileSync(path.join(dir, 'window.txt'), `${w.isAlwaysOnTop()} ${w.isMinimized() || !w.isVisible()}`); }, 100));
  require('../../src/main/main.js');
} else (async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jwake-')), RATE = 16000, given = process.env.JWAKE_CLIPS;
  const pcmOf = f => { const b = fs.readFileSync(f), at = b.indexOf('data') + 8; return Int16Array.from({ length: (b.length - at) >> 1 }, (_, i) => b.readInt16LE(at + i * 2)); };
  const tts = (text, f) => { const wav = path.join(tmp, f);
    execFileSync('powershell.exe', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Speech; $s = New-Object Speech.Synthesis.SpeechSynthesizer; $s.SetOutputToWaveFile('${wav}', (New-Object Speech.AudioFormat.SpeechAudioFormatInfo ${RATE}, Sixteen, Mono)); $s.Speak('${text.replace(/'/g, "''")}'); $s.Dispose()`]); return wav; };
  const wavFile = (f, pcm) => { const h = Buffer.alloc(44); h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length * 2, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(RATE, 24); h.writeUInt32LE(RATE * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length * 2, 40); fs.writeFileSync(f, Buffer.concat([h, Buffer.from(pcm.buffer)])); };
  const tone = (s, amp) => Int16Array.from({ length: RATE * s }, (_, i) => Math.sin(i / 9) * amp);
  wavFile(path.join(tmp, 'brief.wav'), tone(1.2, 3000)); const song = path.join(tmp, 'my song.wav'); wavFile(song, tone(60, 600));
  const mic = new Int16Array(RATE * 45), put = (at, pcm) => pcm.forEach((v, i) => { const k = Math.round(at * RATE) + i; if (k < mic.length) mic[k] = Math.max(-32768, Math.min(32767, mic[k] + v)); });
  for (let i = 0; i < mic.length; i++) mic[i] = (Math.random() - 0.5) * 40;
  const clap = Int16Array.from({ length: RATE * 0.12 }, (_, i) => (Math.random() - 0.5) * 36000 * Math.exp(-i / 200));
  const clips = SAID.map((t, i) => pcmOf(given ? path.join(given, `${i + 1}.wav`) : tts(t, `${i}.wav`)));
  put(3, clap); put(3.4, clap); put(4, clips[0]); put(17, clips[1]); put(24, clips[2]); put(32, clips[3]);
  wavFile(path.join(tmp, 'mic.wav'), mic);
  const data = path.join(tmp, 'data', 'data'); fs.mkdirSync(data, { recursive: true }); fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ brain: 'local', localUrl: 'http://127.0.0.1:9/v1', localModel: 'none', wakeSong: song }));
  const app = spawn(require('electron'), [__filename, '--no-sandbox', '--remote-debugging-port=9335', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required', `--use-file-for-fake-audio-capture=${path.join(tmp, 'mic.wav')}%noloop`],
    { cwd: root, env: { ...process.env, JWAKE: tmp, JARVIS_USER_DATA: path.join(tmp, 'data'), JARVIS_NO_ELEVENLABS: '1', JARVIS_CLAUDE_BIN: path.join(tmp, 'no-claude-here') } });
  app.stdout.on('data', d => process.stdout.write(d)); app.stderr.on('data', d => /\[renderer\]|\[jarvis\]|Error/.test(d) && process.stderr.write(d));
  let page; for (let i = 0; i < 60 && !page; i++) { await wait(1000); page = await fetch('http://127.0.0.1:9335/json').then(r => r.json()).then(l => l.find(p => /hud\.html/.test(p.url))).catch(() => null); }
  assert.ok(page, 'the HUD never opened');
  const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, x) => { ws.onopen = r; ws.onerror = x; });
  let n = 0; const wants = new Map(); ws.onmessage = m => { const d = JSON.parse(m.data); wants.get(d.id)?.(d.result); };
  const js = expression => new Promise(r => { wants.set(++n, x => r(x?.result?.value)); ws.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } })); });
  await wait(os.uptime() < 700 ? 50000 : 10000);   // boot, and on a fresh PC the HUD reloads itself at 15 and 45 s
  if (!process.env.JWAKE_WORDS) for (let i = 0; i < 90 && /loading/.test(await js('jarvis.getSettings().then(s => s.sttEngine)')); i++) await wait(2000);
  await js(`document.getElementById('brainModal').hidden = true; HandsFree.set(true)`); fs.writeFileSync(path.join(tmp, 'minimise'), '');
  const t0 = Date.now(), seen = []; let last = '';
  while (Date.now() - t0 < 43000) {
    let win = ''; try { win = fs.readFileSync(path.join(tmp, 'window.txt'), 'utf8'); } catch {}
    const s = JSON.stringify([win, ...JSON.parse(await js(`JSON.stringify([WakeUp.playing(), Voice.busy(), document.body.classList.contains('on')])`))]);
    if (s !== last) { seen.push([(Date.now() - t0) / 1000, ...JSON.parse(s)]); last = s; } await wait(50);
  }
  console.log(seen.map(s => s.join(' ')).join('\n'));
  const chat = JSON.parse(await js(`JSON.stringify([...document.querySelectorAll('#log .m')].map(m => m.className + ': ' + m.lastChild.textContent))`)); console.log(chat.join('\n'));
  let bad = 0; const check = (name, ok) => { if (!ok) bad++; console.log((ok ? 'ok     ' : 'FAILED ') + name); };
  const at = t => seen.filter(s => s[0] <= t).at(-1) || [], some = (a, b, f) => seen.some((s, i) => s[0] < b && (seen[i + 1]?.[0] ?? 99) > a && f(s));
  check('minimised at first', /true$/.test(at(3)[1]));
  const up = seen.find(s => s[0] > 4 && s[1] === 'true false'); check(`two claps and the line bring him in front of everything (${up ? (up[0] - 4).toFixed(1) : '?'} s after the first word)`, up && up[0] < 10);
  check('and he lets go of the front again', at(16)[1] === 'false false');
  check('he says hello, then his song starts', some(5, 14, s => s[3]) && some(8, 17, s => s[2] && !s[3]));
  check('"stop the music" stops it', !at(23)[2]);
  check('the line without claps or his name does nothing', !some(25, 32, s => s[2] || s[3] || /^true/.test(s[1])));
  check('"wake up, Jarvis" works without claps', some(32.5, 41, s => /^true/.test(s[1])));
  check('no brain was asked', chat.filter(c => /user/.test(c)).length === 3 && !chat.some(c => /brain|model/i.test(c)));
  app.kill(); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
