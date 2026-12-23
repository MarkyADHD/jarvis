const test = require('node:test'), assert = require('node:assert');
const { lipSync, setFace } = require('../src/renderer/face.js');
const wave = amp => Uint8Array.from({ length: 1024 }, (_, i) => 128 + Math.round(amp * Math.sin(i / 20)));
const freq = (lo, hi) => Uint8Array.from({ length: 512 }, (_, i) => i * 47 < 1500 ? lo : hi);
test('his mouth follows the sound: shut in silence, open on speech, whatever the volume', () => {
  assert.equal(lipSync(wave(0), freq(0, 0), 47, {}).open, 0);
  for (const amp of [12, 90]) {
    const mem = {}, loud = lipSync(wave(amp), freq(200, 60), 47, mem).open;
    assert.ok(loud > 0.9, `amp ${amp}: ${loud}`);
    assert.ok(lipSync(wave(amp / 3), freq(200, 60), 47, mem).open < loud / 1.8);
  }
});
test('round and wide sounds make different mouth shapes', () => {
  assert.ok(lipSync(wave(50), freq(220, 60), 47, {}).wide < -0.5);
  assert.ok(lipSync(wave(50), freq(120, 180), 47, {}).wide > 0.5);
});
test('the face is off unless picked', () => {
  assert.equal(setFace(null), ''); assert.equal(setFace('junk'), ''); assert.equal(setFace('shades'), 'shades');
});
