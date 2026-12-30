// HUD voice queue: sentences must play one at a time, in order, even when a later one decodes faster.
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path'), vm = require('vm');

test('HUD playback never overlaps sentences', async () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'hud.js'), 'utf8');
  const start = src.indexOf('const Voice = (() => {'), end = src.indexOf('})();', src.indexOf('return { busy, stop,', start)) + 5;
  let onAudio, active = 0, maxActive = 0; const played = [], told = []; let recording = false;
  class Ctx {
    createAnalyser() { return { connect: n => n, getByteTimeDomainData() {} }; }
    createGain() { return { gain: {}, connect: n => n }; }
    decodeAudioData(b) { return new Promise(r => setTimeout(() => r(b), b.byteLength)); }   // bigger = slower decode
    createBufferSource() { const s = { connect() {}, start() { active++; maxActive = Math.max(maxActive, active); played.push(s.buffer.byteLength); setTimeout(() => { active--; s.onended(); }, 5); }, stop() {} }; return s; }
  }
  const ctx = { AudioContext: Ctx, window: {}, S: {}, faceMode: '', voiceOn: false, setTimeout: (f, ms) => setTimeout(f, ms).unref(), Uint8Array, Math, performance, jarvis: { onAudio: f => (onAudio = f), talking: on => told.push(on) }, setMode() {}, showEngine() {}, live: null, Mic: { active: () => recording } };
  vm.runInNewContext(src.slice(start, end) + '; this.Voice = Voice;', ctx);
  onAudio({ n: 1, buf: new Uint8Array(40) }); onAudio({ n: 3, buf: new Uint8Array(1) });   // 2 failed to be made: he carries on without it
  await new Promise(r => setTimeout(r, 150));   // real timer keeps the test alive
  assert.deepStrictEqual(played, [40, 1]);
  assert.strictEqual(maxActive, 1); assert.deepStrictEqual(told, [true]);   // other apps stay down between his sentences
  recording = true; onAudio({ n: 4, buf: new Uint8Array(2) }); await new Promise(r => setTimeout(r, 30));   // the rest of an old answer must not talk into the microphone
  assert.strictEqual(played.length, 2);
});
