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
  const hear = async pcm => { const t = Date.now(), text = await stt.transcribe(pcm); console.log(`heard "${text}" in ${Date.now() - t} ms with ${stt.engine()}`); return text; };
  assert.deepEqual(instant.match(await hear(say('Open notepad.'))), ['open notepad']);
  // The second model, downloaded and unpacked the way he does it at home, and he really uses it for sentences.
  assert.ok(await stt.sentences(), 'Nano did not load'); assert.match(stt.engine(), /Nano/);
  assert.match(await hear(say('Turn the music down a bit, I am trying to work out what is wrong with my computer.')), /turn the music down a bit.*what is wrong with my computer/i);
  assert.match(stt.engine(), /Nano/, 'Nano fell over');
  // One word on its own, with the silence a microphone leaves around it: the old model got one in four of these wrong.
  // One may go wrong: "pair" from Windows' robot voice is a close call.
  const words = ['Pair', 'Stop', 'Yes', 'Next', 'Pause', 'Skip', 'Mute', 'Play'], wrong = [];
  for (const w of words) {
    const s = say(w), pcm = new Float32Array(s.length + 28000); pcm.set(s, 8000); if (!new RegExp(`^${w}[.!?]?$`, 'i').test(await hear(pcm))) wrong.push(w);
  }
  assert.ok(wrong.length <= 1, 'heard wrong: ' + wrong);
  // Calibration: he learns a word he would never guess from one recording, and it is written down and read back.
  const { Calibration } = require('../../src/main/calibrate'), file = path.join(os.tmpdir(), 'voice-' + process.pid + '.json'), lone = w => { const s = say(w), pcm = new Float32Array(s.length + 28000); pcm.set(s, 8000); return pcm; };
  await new Calibration(file, stt).teach('Zorblax', lone('Milk')); const again = new Calibration(file, stt);
  assert.equal(await hear(lone('Milk')), 'Zorblax'); assert.match(await hear(lone('Stop')), /^stop[.!]?$/i); again.forget(); assert.ok(!fs.existsSync(file)); assert.doesNotMatch(await hear(lone('Milk')), /zorblax/i);
  assert.equal(await hear(Float32Array.from({ length: 32000 }, () => (Math.random() - 0.5) * 0.02)), '', 'made words up from noise');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
