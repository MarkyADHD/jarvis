// Waking him with two claps and "wake up, daddy's home": what counts, what doesn't, and what he says and plays.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const { Claps, wakeLine, STOP_SONG } = require('../src/renderer/clap.js'), { line, song, SONG } = require('../src/main/wakeup');

// A made-up room: noise bursts that die away like a clap, at these moments (seconds). Real recordings are what clap.js was tuned on.
function pairs(at, { bright = true, long = 0.012, level = 0.6 } = {}) {
  const x = new Float32Array(16000 * 5); let n = 0, seed = 7, low = 0;
  const rnd = () => (seed = seed * 16807 % 2147483647) / 1073741823.5 - 1;
  for (let i = 0; i < x.length; i++) x[i] = rnd() * 0.001;
  for (const t of at) { const s = Math.round(t * 16000); for (let i = 0; i < 16000 * long * 10 && s + i < x.length; i++) { const v = rnd(); low += (v - low) * 0.03; x[s + i] += (bright ? v : low * 6) * level * Math.exp(-i / (16000 * long)); } }
  const c = new Claps(() => n++); for (let i = 0; i < x.length; i += 1365) c.feed(x.subarray(i, i + 1365)); return n;
}
test('two claps count; one, three, a thump or a long noise do not', () => {
  for (const gap of [0.2, 0.4, 0.7]) for (const level of [0.15, 0.6]) assert.equal(pairs([1, 1 + gap], { level }), 1, `${gap} ${level}`);
  for (const at of [[], [1], [1, 1.4, 1.8], [1, 2.5], [1, 1.3, 1.6, 1.9, 2.2]]) assert.equal(pairs(at), 0, String(at));
  assert.equal(pairs([1, 1.4], { bright: false }), 0); assert.equal(pairs([1, 1.5], { long: 0.3 }), 0);
});
test('the line, with claps, with his name, or typed', () => {
  for (const t of ["Wake up, daddy's home.", 'Wake up. Daddy’s home!', 'Wake up', "Daddy's home.", "I'm home", 'Wake up, mum is home', 'Wakey wakey', 'Hey Jarvis, wake up.']) assert.ok(wakeLine(t, { clapped: true }), t);
  for (const t of ['Wake up, Jarvis.', 'Wake up Charvis', 'Jarvis, wake up.', "Jarvis, wake up, daddy's home."]) assert.ok(wakeLine(t), t);
  for (const t of ["Wake up, daddy's home.", 'Wake up', "I'm home", "Jarvis, I'm back"]) assert.ok(!wakeLine(t), t);   // could be anybody, about anything
  for (const t of ['Wake up, daddy\'s home', 'wake up']) assert.ok(wakeLine(t, { direct: true }), t);
  for (const t of ['', 'Jarvis', 'Wake me up at seven', 'Jarvis, wake up the server', 'I had to wake up early', "Daddy's home late tonight"]) assert.ok(!wakeLine(t, { clapped: true, direct: true }), t);
});
test('"stop the music" in his own words', () => {
  for (const t of ['Stop the music.', 'Jarvis, stop.', 'Jarvis, turn the music off please', 'Can you stop the music, Jarvis?'.replace('?', ''), 'Turn off that song', 'Music off']) assert.match(t, STOP_SONG);
  for (const t of ['Stop the stream', 'Stop the music at ten', 'Play the next song', '']) assert.doesNotMatch(t, STOP_SONG);
});
test('his line: right time of day, and today\'s next thing only', () => {
  const now = new Date(2026, 11, 27, 19, 0);
  assert.match(line(now, null, 0), /^Good evening, sir: .+\.$/);
  assert.match(line(now, { at: new Date(2026, 11, 27, 20, 30), text: 'Stream' }, 0.99), /Next up, Stream at .*30/);
  assert.doesNotMatch(line(now, { at: new Date(2026, 11, 28, 20, 30), text: 'Stream' }), /Next up/);
});
test('the song: Spotify by default, a file, or none', () => {
  assert.deepEqual(song(undefined), { spotify: SONG, own: false }); assert.deepEqual(song(''), {}); assert.deepEqual(song('Back in Black'), { spotify: 'Back in Black', own: true });
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jsong-')), 'my #1 song.mp3'); fs.writeFileSync(f, 'x');
  assert.match(song(f).file, /^file:.*my%20%231%20song\.mp3$/); assert.ok(song(f + '.exe').error); assert.ok(song('C:\\gone\\x.mp3').error);
});
