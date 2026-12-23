// Downloads the real speech model on a clean Windows machine and checks it understands a spoken command: node tests/windows/hearing.js
const { execFileSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const stt = require('../../src/main/stt'), instant = require('../../src/main/instant');
(async () => {
  const wav = path.join(os.tmpdir(), 'say.wav');
  execFileSync('powershell.exe', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Speech; $s = New-Object Speech.Synthesis.SpeechSynthesizer; $s.SetOutputToWaveFile('${wav}', (New-Object Speech.AudioFormat.SpeechAudioFormatInfo 16000, Sixteen, Mono)); $s.Speak('Open notepad.'); $s.Dispose()`]);
  const b = fs.readFileSync(wav), at = b.indexOf('data') + 8, pcm = Float32Array.from({ length: (b.length - at) >> 1 }, (_, i) => b.readInt16LE(at + i * 2) / 32768);
  const v = await stt.voice(); assert.match(v.name, /Parakeet/, 'fell back to ' + v.name);
  const t = Date.now(), text = await stt.transcribe(pcm); console.log(`heard "${text}" in ${Date.now() - t} ms with ${v.name}`);
  assert.deepEqual(instant.match(text), ['open notepad']); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
