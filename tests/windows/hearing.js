// Downloads the real speech model on a clean Windows machine and checks it understands a spoken command: node tests/windows/hearing.js
const { execFileSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const stt = require('../../src/main/stt'), instant = require('../../src/main/instant');
(async () => {
  const wav = path.join(os.tmpdir(), 'say.wav');
  const say = words => {
    execFileSync('powershell.exe', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Speech; $s = New-Object Speech.Synthesis.SpeechSynthesizer; $s.SetOutputToWaveFile('${wav}', (New-Object Speech.AudioFormat.SpeechAudioFormatInfo 16000, Sixteen, Mono)); $s.Speak('${words}'); $s.Dispose()`]);
    const b = fs.readFileSync(wav), at = b.indexOf('data') + 8; return Float32Array.from({ length: (b.length - at) >> 1 }, (_, i) => b.readInt16LE(at + i * 2) / 32768);
  };
  const v = await stt.voice(); assert.match(v.name, /Parakeet/, 'fell back to ' + v.name);
  const hear = async pcm => { const t = Date.now(), text = await stt.transcribe(pcm); console.log(`heard "${text}" in ${Date.now() - t} ms with ${v.name}`); return text; };
  assert.deepEqual(instant.match(await hear(say('Open notepad.'))), ['open notepad']);
  // One word on its own, with the silence a microphone leaves around it: the old model got one in four of these wrong.
  // Two may go wrong: Windows' robot voice swallows its first sounds, and "pair" is the hardest of the lot.
  const words = ['Pair', 'Stop', 'Yes', 'Next', 'Pause', 'Skip', 'Mute', 'Play'], wrong = [];
  for (const w of words) {
    const s = say(w), pcm = new Float32Array(s.length + 28000); pcm.set(s, 8000); if (!new RegExp(`^${w}[.!?]?$`, 'i').test(await hear(pcm))) { wrong.push(w); console.log('CLIP', w, require('zlib').gzipSync(Buffer.from(Int16Array.from(s, v => v * 32767).buffer)).toString('base64')); }
  }
  assert.ok(wrong.length <= 2, 'heard wrong: ' + wrong);
  assert.equal(await hear(Float32Array.from({ length: 32000 }, () => (Math.random() - 0.5) * 0.02)), '', 'made words up from noise');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
