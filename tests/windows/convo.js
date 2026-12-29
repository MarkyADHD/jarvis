// A real back-and-forth on Windows: the whole app, a pretend microphone playing recorded speech, the real voice detector and
// speech recognition, and a stand-in Claude (this file again) that can be cut off like the real one. node tests/windows/convo.js
// With "local" behind it: the same talk with no Claude at all, against a stand-in local model server.
const { spawn, execFileSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const root = path.join(__dirname, '..', '..'), dir = process.env.JCONVO, wait = ms => new Promise(r => setTimeout(r, ms));
const LONG = 'Birmingham has more canals than Venice, sir, and rather more shopping trolleys in them, which tells you nearly everything about the place.';

const answer = said => /dinner/i.test(said) ? '[quiet]' : /wrong/i.test(said) ? 'Oh, piss off.' : LONG;

if (process.versions.electron) {   // inside the app: only his voice is swapped for a recording, and Claude for the stand-in
  const cp = require('child_process'), real = cp.spawn;   // started directly: through a .cmd, Windows refuses a command line as long as his persona
  cp.spawn = (bin, args, o) => !/no-claude-here/.test(bin) && args?.some(a => /^"?--append-system-prompt/.test(a)) ? real(process.env.JNODE, [__filename, 'stream-json'], { ...o, shell: false }) : real(bin, args, o);
  const { Speech } = require('../../src/main/voice'), clip = fs.readFileSync(path.join(dir, 'long.wav')), brief = fs.readFileSync(path.join(dir, 'brief.wav'));
  Speech.prototype.speak = async function (t) { const gen = this.gen; await wait(150); return gen === this.gen ? { buf: t.length > 80 ? clip : brief, engine: 'piper' } : null; };
  require('../../src/main/main.js');
} else if (process.argv.includes('stream-json')) {   // the stand-in Claude
  const log = o => fs.appendFileSync(path.join(dir, 'claude.log'), JSON.stringify(o) + '\n'), out = o => process.stdout.write(JSON.stringify(o) + '\n'); let going = null;
  const text = t => out({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: t } } });
  require('readline').createInterface({ input: process.stdin }).on('line', l => {
    const m = JSON.parse(l);
    if (m.type === 'control_request') { log({ interrupt: !!going }); if (going) { clearTimeout(going); going = null; out({ type: 'result', subtype: 'error_during_execution', is_error: true }); } return; }
    const c = m.message.content, said = typeof c === 'string' ? c : c.at(-1).text; log({ said, pictures: typeof c === 'string' ? 0 : c.length - 1 });
    const reply = answer(said);
    going = setTimeout(() => { text(reply.slice(0, 4)); text(reply.slice(4) + (reply === LONG ? ' ' + LONG : '')); going = setTimeout(() => { going = null; out({ type: 'result', result: reply }); }, reply === LONG ? 20000 : 100); }, 400);
  });
} else (async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jconvo-')), RATE = 16000;
  const pcmOf = f => { const b = fs.readFileSync(f), at = b.indexOf('data') + 8; return Int16Array.from({ length: (b.length - at) >> 1 }, (_, i) => b.readInt16LE(at + i * 2)); };
  const tts = (text, f) => { const wav = path.join(tmp, f);
    execFileSync('powershell.exe', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Speech; $s = New-Object Speech.Synthesis.SpeechSynthesizer; $s.SetOutputToWaveFile('${wav}', (New-Object Speech.AudioFormat.SpeechAudioFormatInfo ${RATE}, Sixteen, Mono)); $s.Speak('${text}'); $s.Dispose()`]); return wav; };
  const wavFile = (f, pcm) => { const h = Buffer.alloc(44); h.write('RIFF', 0); h.writeUInt32LE(36 + pcm.length * 2, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(RATE, 24); h.writeUInt32LE(RATE * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length * 2, 40); fs.writeFileSync(f, Buffer.concat([h, Buffer.from(pcm.buffer)])); };
  tts(LONG, 'long.wav'); tts('Oh, charming.', 'brief.wav');
  // What the microphone hears, by the second. Bangs like a game's run under the first answer.
  const mic = new Int16Array(RATE * 60), put = (at, pcm) => pcm.forEach((v, i) => { const k = Math.round(at * RATE) + i; if (k < mic.length) mic[k] = Math.max(-32768, Math.min(32767, mic[k] + v)); });
  const bang = Int16Array.from({ length: RATE * 0.4 }, (_, i) => (Math.random() - 0.5) * 30000 * Math.exp(-i / 1500));
  put(4, pcmOf(tts('Tell me about Birmingham.', 'a.wav'))); [8.5, 9.2, 9.9].forEach(t => put(t, bang));
  put(12, pcmOf(tts('No, that is completely wrong.', 'b.wav'))); put(21, pcmOf(tts('Mum, what are we having for dinner?', 'c.wav'))); put(28, pcmOf(tts('Camera on.', 'd.wav')));
  put(33, pcmOf(tts('What is this in my hand?', 'e.wav'))); put(40, pcmOf(tts('No, you are wrong again.', 'f.wav'))); put(47, pcmOf(tts('Alright, that is all.', 'g.wav')));
  wavFile(path.join(tmp, 'mic.wav'), mic);
  const local = process.argv.includes('local'), data = path.join(tmp, 'data', 'data'); fs.mkdirSync(data, { recursive: true });
  if (local) {
    const srv = require('http').createServer((q, r) => { let b = ''; q.on('data', d => b += d); q.on('end', () => {
      if (!/chat/.test(q.url)) return r.end(JSON.stringify({ data: [{ id: 'stand-in' }], modalities: { vision: true } }));
      const c = JSON.parse(b).messages.at(-1).content, said = typeof c === 'string' ? c : c[0].text;
      fs.appendFileSync(path.join(tmp, 'claude.log'), JSON.stringify({ said, pictures: typeof c === 'string' ? 0 : c.length - 1 }) + '\n');
      setTimeout(() => r.end(JSON.stringify({ choices: [{ message: { content: '[Live conversation] ' + answer(said) } }] })), 600);
    }); }).listen(0); await new Promise(r => srv.on('listening', r));
    fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ brain: 'local', localUrl: `http://127.0.0.1:${srv.address().port}/v1`, localModel: 'stand-in' }));
  } else fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ brain: 'claude' }));   // someone new is asked to pick first
  const app = spawn(require('electron'), [__filename, '--no-sandbox', '--remote-debugging-port=9334', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${path.join(tmp, 'mic.wav')}%noloop`],
    { cwd: root, env: { ...process.env, JCONVO: tmp, JNODE: process.execPath, JARVIS_USER_DATA: path.join(tmp, 'data'), JARVIS_NO_ELEVENLABS: '1', JARVIS_CLAUDE_BIN: local ? path.join(tmp, 'no-claude-here') : process.execPath } });
  app.stdout.on('data', d => process.stdout.write(d)); app.stderr.on('data', d => /\[renderer\]|\[jarvis\]|Error/.test(d) && process.stderr.write(d));
  let page; for (let i = 0; i < 60 && !page; i++) { await wait(1000); page = await fetch('http://127.0.0.1:9334/json').then(r => r.json()).then(l => l.find(p => /hud\.html/.test(p.url))).catch(() => null); }
  assert.ok(page, 'the HUD never opened');
  const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, x) => { ws.onopen = r; ws.onerror = x; });
  let n = 0; const wants = new Map(); ws.onmessage = m => { const d = JSON.parse(m.data); wants.get(d.id)?.(d.result); };
  const js = expression => new Promise(r => { wants.set(++n, x => r(x?.result?.value)); ws.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } })); });
  await wait(os.uptime() < 700 ? 50000 : 10000);   // boot, and on a fresh PC the HUD reloads itself at 15 and 45 s
  for (let i = 0; i < 90 && /loading/.test(await js('jarvis.getSettings().then(s => s.sttEngine)')); i++) await wait(2000);
  await js(`q.value = "Let's have a chat"; send()`); const t0 = Date.now(), seen = []; let last = '';
  while (Date.now() - t0 < 53000) {
    const s = await js(`JSON.stringify([S.mode, Voice.busy(), !!S.convo, document.getElementById('cvLbl').textContent])`);
    if (s !== last) { seen.push([(Date.now() - t0) / 1000, ...JSON.parse(s)]); last = s; } await wait(50);
  }
  console.log(seen.map(s => s.join(' ')).join('\n'));
  await js(`q.value = 'What is this here?'; send(); q.value = 'The red one.'; send()`); await wait(4000);   // camera still on: the picture takes a second, the next words must wait for it
  const got = fs.readFileSync(path.join(tmp, 'claude.log'), 'utf8').trim().split('\n').map(l => JSON.parse(l)); console.log(got);
  const chat = JSON.parse(await js(`JSON.stringify([...document.querySelectorAll('#log .m')].map(m => m.className + ': ' + m.lastChild.textContent))`)); console.log(chat.join('\n'));
  let bad = 0; const check = (name, ok) => { if (!ok) bad++; console.log((ok ? 'ok     ' : 'FAILED ') + name); };
  const at = t => seen.filter(s => s[0] <= t).at(-1) || [], said = got.filter(g => g.said).map(g => g.said);
  check('everything heard once, nothing else', said.length === 7 && /Birmingham/i.test(said[0]) && /wrong/i.test(said[1]) && /dinner/i.test(said[2]));
  check('bangs from a game do not stop him', at(11.9)[2] === true && at(11.9)[1] === 'speaking');
  const stopped = seen.find(s => s[0] > 12 && s[2] === false); check(`talking over him stops him (${stopped ? (stopped[0] - 12).toFixed(1) : '?'} s after the first word)`, stopped && stopped[0] < 14.5);
  check('he is told he was cut off, without a restart', /cut you off while you were saying "Birmingham/.test(said[1]) && (local || got.some(g => g.interrupt)));
  check('words meant for someone else get no answer', !chat.some(c => /quiet\]|Live conv/.test(c)) && /Camera on/i.test(chat[chat.findIndex(c => /having for dinner/.test(c)) + 1]));
  check('"that is all" ends it and the microphone goes off', at(53)[3] === false && at(53)[4] === 'Conversation' && await js('jarvis.vad(new Float32Array(512))') === null);
  const talk = got.filter(g => g.said);
  check('"camera on" and "what is this" work mid-conversation, one picture', talk[3]?.pictures === 1 && /in my hand/i.test(talk[3].said) && talk.slice(0, 3).every(t => !t.pictures));
  check('cutting him off keeps the picture he was talking about', talk[4]?.pictures === 0 && /cut you off/.test(talk[4].said) && /wrong/i.test(talk[4].said));
  check('the next words do not overtake a picture', talk[5]?.pictures === 1 && /red one/.test(talk[6]?.said));
  app.kill(); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
