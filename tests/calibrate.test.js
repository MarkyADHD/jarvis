const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const His = require('../src/main/name'), { Calibration, lines, misheard, named, nearest, distinct, unpack } = require('../src/main/calibrate');
const { cleanTranscript, tune } = require('../src/main/stt');

// A word as a run of directions: 'ab' and 'aabb' are the same word said slower.
const sound = s => [...s].map(c => { const v = new Float32Array(26); v[c.charCodeAt(0) - 97] = 1; return v; });
// Ears that hear whatever the test puts in: the first sample says which answer.
const fake = answers => ({ tuned: null, expects: () => false, tune(t) { this.tuned = t; }, read: async pcm => { const a = answers[Math.round(pcm[0] * 1000)]; return a && { short: false, order: '', raw: a.text, pcm, ...a }; } });
const put = n => Float32Array.of(n / 1000, 0, 0);
const file = t => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cal-')); t.after(() => { His.set(''); fs.rmSync(dir, { recursive: true, force: true }); }); return path.join(dir, 'data', 'voice.json'); };

test('how his name came out is found next to the rest of the line, and only if it is near his name', () => {
  assert.equal(misheard('Jarvis, restart yourself.', 'Job is restart yourself.'), 'job is');
  assert.equal(misheard('Jarvis, turn the lights off.', 'Java turned the lights off.'), 'java');
  assert.equal(misheard("Hey Jarvis, what's the time?", "Hey Jarvie, what's the time?"), 'jarvie');
  assert.equal(misheard('Jarvis, close Chrome.', 'Jarvis glows Chrome.'), '');
  assert.equal(misheard('Jarvis, pause the music.', "Sure, I've exposed the music."), '');
  assert.equal(misheard('Jarvis, stop.', 'So stop.'), ''); assert.equal(misheard('Jarvis, stop.', 'P. Jarvis, stop.'), '');
});

test('a learned spelling is only his name in front of a clear order', () => {
  tune({ hints: [], names: ['java', 'job is'], clips: [] });
  for (const [heard, meant] of [['Java, search for a film.', 'Jarvis, search for a film.'], ['Hey Java, open YouTube.', 'Hey Jarvis, open YouTube.'], ['Job is restart the computer.', 'Jarvis, restart the computer.'],
    ['Java is a programming language.', 'Java is a programming language.'], ['The job is done.', 'The job is done.'], ['I like Java, open source and all.', 'I like Java, open source and all.'], ['Java', 'Java']]) assert.equal(cleanTranscript(heard), meant);
  tune({ hints: [], names: [], clips: [] }); assert.equal(cleanTranscript('Java, search for a film.'), 'Java, search for a film.'); assert.equal(named([])('x'), 'x');
});

test('a lone word is matched by its sound, slower or faster, and not when two of his words sound the same', () => {
  const list = [{ word: 'Pair', sound: sound('abc') }, { word: 'Mute', sound: sound('def') }];
  assert.equal(nearest(sound('aabbbc'), list), 'Pair'); assert.equal(nearest(sound('xyz'), list), ''); assert.equal(nearest(sound('abf'), list), '');
  assert.deepEqual(distinct([...list, { word: 'Play', sound: sound('abbc') }]).map(c => c.word), ['Mute']);
});

test('reading the lines: wrong ones are asked again, what was learned is kept, and a skipped line keeps what it had', async t => {
  const f = file(t), all = lines(), at = w => all.findIndex(l => l.text === w), ears = fake({ 1: { text: 'Huh.', short: true }, 2: { text: 'Java, close Chrome.' }, 3: { text: 'Stop', short: true, order: 'Stop' }, 4: { text: 'pair of shoes' }, 5: { text: 'Mute', short: true, order: 'Mute' } });
  const c = new Calibration(f, ears); assert.deepEqual(c.done(), { error: 'Nothing was read, so nothing changed.' });
  c.start();
  assert.match((await c.say(at('Pair'), put(9))).again, /didn't hear/); assert.match((await c.say(at('Pair'), put(4))).again, /one word/); assert.match((await c.say(at('Pair'), put(3))).again, /sounded like "stop"/);
  assert.deepEqual(await c.say(at('Pair'), put(1)), { heard: 'Huh.', ok: false }); await c.say(at('Jarvis, close Chrome.'), put(2));
  await c.say(at('Mute'), put(3));   // asked again and then skipped: not learned
  assert.deepEqual(c.done(), { right: 0, of: 2, fixed: ['Pair', 'Jarvis, close Chrome.'] });
  assert.deepEqual(ears.tuned.names, ['java']); assert.deepEqual(ears.tuned.clips.map(x => x.word), ['Pair']);
  assert.ok(Math.abs(unpack(JSON.parse(fs.readFileSync(f)).clips[0].pcm)[0] - 0.001) < 1e-3);
  assert.deepEqual(await c.teach('  Bare<hands> ', put(5)), { word: 'Barehands', heard: 'Mute', inside: false, alone: true }); assert.match((await c.teach('!!')).error, /Type/);
  const again = new Calibration(f, ears); again.start(); await again.say(at('Mute'), put(5)); again.done();
  assert.deepEqual(ears.tuned.clips.map(x => x.word).sort(), ['Barehands', 'Mute', 'Pair']); assert.deepEqual(ears.tuned.hints, ['Barehands']);
  His.set('Friday'); again.tune(); assert.deepEqual(ears.tuned.names, []); assert.ok(again.state().renamed); His.set('');   // his old name no longer counts
  assert.match(again.forget('nope').error, /not on the list/); again.forget('barehands'); assert.deepEqual(ears.tuned.clips.map(x => x.word).sort(), ['Mute', 'Pair']);
  again.forget(); assert.ok(!fs.existsSync(f)); assert.deepEqual(ears.tuned, { hints: [], names: [], clips: [] });
});

test('a damaged voice file does not stop him starting', t => {
  const f = file(t), ears = fake({}); fs.mkdirSync(path.dirname(f));
  for (const bad of ['{', 'null', '{"clips":[null,{"word":1}],"names":[null,"  "],"extra":"x"}']) { fs.writeFileSync(f, bad); new Calibration(f, ears); assert.deepEqual(ears.tuned, { hints: [], names: [], clips: [] }); }
});
