const test = require('node:test');
const assert = require('node:assert');
const { cleanTranscript } = require('../src/main/stt');

test('Parakeet sound-alikes of the wake word become "Jarvis"; ordinary words are left alone', () => {
  assert.strictEqual(cleanTranscript('Charvis, play some music.'), 'Jarvis, play some music.');
  assert.strictEqual(cleanTranscript('Okay Joffice, clip that.'), 'Okay Jarvis, clip that.');
  assert.strictEqual(cleanTranscript('You Jarvis, turn the lights off.'), 'Yo Jarvis, turn the lights off.');
  assert.strictEqual(cleanTranscript('Chavez'), 'Jarvis');
  assert.strictEqual(cleanTranscript('Jorvis stopped the music.'), 'Jarvis stop the music.');
  assert.strictEqual(cleanTranscript('Jarvis stopped the music.'), 'Jarvis stop the music.');
  assert.strictEqual(cleanTranscript('Jarvis stopped the music when I sneezed.'), 'Jarvis stopped the music when I sneezed.');
  assert.strictEqual(cleanTranscript('Hey Jarvis, what time is it?'), 'Hey Jarvis, what time is it?');
  assert.strictEqual(cleanTranscript('Gives me a minute.'), 'Gives me a minute.');
  assert.strictEqual(cleanTranscript('Office, hi.'), 'Office, hi.');
  assert.strictEqual(cleanTranscript('Thanks for watching!'), '');
});

test('Sound-alikes in orders come out as the word he meant, and only in orders', () => {
  for (const [heard, meant] of [['Next song Javis', 'Next song Jarvis'], ['Turn it up, Chavez.', 'Turn it up, Jarvis.'], ['Hugo Chavez was president.', 'Hugo Chavez was president.'], ['Pear.', 'Pair.'], ['Jarvis Pear the Nano Leaf.', 'Jarvis pair the Nanoleaf.'], ["Java's pair", 'Jarvis pair'], ['Javis Open OBS', 'Jarvis Open OBS'],
    ["What's the weather to morrow?", "What's the weather tomorrow?"], ['Pear trees are nice.', 'Pear trees are nice.'], ['I ate a pear.', 'I ate a pear.'], ['Jarring noise.', 'Jarring noise.']])
    assert.strictEqual(cleanTranscript(heard), meant);
});

test('"Jarvis, stop" gets through however his name was misheard, and talk about Java is left alone', () => {
  for (const t of ['Java stop', 'JavaStop.', 'Davis, stop!', 'Darvis, stop.', 'Jave, stop.', 'Jarvis stopped.', 'Hey Jarvis, stop']) assert.strictEqual(cleanTranscript(t), 'Jarvis, stop.');
  for (const t of ['Java stopped working.', 'Davis stopped the car.', 'Stop.']) assert.strictEqual(cleanTranscript(t), t);
});

test('a second model that arrives but is no good is not downloaded again at every start', async t => {
  const fs = require('fs'), os = require('os'), path = require('path'), file = require.resolve('../src/main/stt'), home = process.env.LOCALAPPDATA;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ears-')); fs.mkdirSync(path.join(dir, 'jarvis-v3', 'models'), { recursive: true });
  process.env.LOCALAPPDATA = dir; let asked = 0;
  t.after(() => { if (home === undefined) delete process.env.LOCALAPPDATA; else process.env.LOCALAPPDATA = home; delete require.cache[file]; fs.rmSync(dir, { recursive: true, force: true }); });
  t.mock.method(os, 'totalmem', () => 32e9); t.mock.method(fs, 'statfsSync', () => ({ bavail: 1e9, bsize: 4096 })); t.mock.method(console, 'error', () => {});
  t.mock.method(globalThis, 'fetch', async () => { asked++; return new Response('not the model'); });
  const start = () => { delete require.cache[file]; return require(file).sentences(); };
  assert.strictEqual(await start(), null); assert.strictEqual(await start(), null); assert.strictEqual(asked, 1);
});
