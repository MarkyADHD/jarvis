const test = require('node:test');
const assert = require('node:assert');
const { Sentencer, clean } = require('../src/main/voice');

test('sentencer emits whole sentences as they stream in', () => {
  const out = [], s = new Sentencer(x => out.push(x.trim()));
  for (const chunk of ['All systems', ' nominal, sir. Reac', 'tor stable! Anything', ' else?', ' Trailing bit']) s.push(chunk);
  assert.deepStrictEqual(out, ['All systems nominal, sir.', 'Reactor stable!', 'Anything else?']);
  s.flush();
  assert.deepStrictEqual(out.at(-1), 'Trailing bit');
});

test('clean strips code, markdown and urls for speech', () => {
  assert.strictEqual(clean('**Done**, see `x.js` at https://a.b/c\n```js\nlet a\n```'), 'Done, see x.js at the link');
});

test('whisper junk on silence is dropped', () => {
  const { cleanTranscript } = require('../src/main/stt');
  assert.strictEqual(cleanTranscript(' [BLANK_AUDIO] '), '');
  assert.strictEqual(cleanTranscript(' Thank you. '), '');
  assert.strictEqual(cleanTranscript('  Play some   music '), 'Play some music');
});

test('pc tool rejects unsafe or unknown input', async () => {
  const { run } = require('../src/tools/pc');
  assert.throws(() => run('open', 'evil | calc; rm'), /nothing called/);   // shell-looking input is never even looked up
  assert.throws(() => run('media', 'mute'), /media:/);
  assert.throws(() => run('rm', '-rf'), /actions:/);
  await assert.rejects(run('light', 'purple'), /light:|no Elgato Key Light/);   // no light configured on this PC
});

test('file bridge round-trips requests and errors to the app', async () => {
  const bridge = require('../src/main/bridge'), os = require('os'), fs = require('fs'), path = require('path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jbridge-'));
  const timer = bridge.serve(dir, { 'echo': x => `got ${x}`, 'boom': () => { throw new Error('nope'); } });
  try {
    assert.strictEqual(await bridge.call(dir, 'echo', ['hi']), 'got hi');
    await assert.rejects(bridge.call(dir, 'boom'), /nope/);
    await assert.rejects(bridge.call(dir, 'missing'), /unknown command/);
  } finally { clearInterval(timer); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('a [quiet] reply is never shown or spoken, anything else is untouched', () => {
  const { Quiet } = require('../src/main/voice');
  const go = parts => { let out = ''; const q = new Quiet(t => out += t); parts.forEach(t => q.push(t)); return [q.end(), out]; };
  assert.deepStrictEqual(go(['[qu', 'iet', ']']), [true, '']); assert.deepStrictEqual(go(['[Quiet].']), [true, '']);
  assert.deepStrictEqual(go(['Even', 'ing, sir.']), [false, 'Evening, sir.']); assert.deepStrictEqual(go(['[q', 'uite] a day']), [false, '[quite] a day']); assert.deepStrictEqual(go(['[']), [false, '[']);
});

test('what he says before he starts working is spoken there and then, once, not when the job ends', async () => {
  const out = [], s = new Sentencer(x => out.push(x.trim())), wait = ms => new Promise(r => setTimeout(r, ms));
  s.push('On it, '); s.push('sir.'); assert.deepStrictEqual(out, [], 'more may still be coming');
  await wait(700); assert.deepStrictEqual(out, ['On it, sir.']);
  s.push('Found it: version 3.'); await wait(700); assert.equal(out.length, 1, 'half a number is not the end of a sentence');
  s.push('5 is out.'); s.flush(); await wait(700);
  assert.deepStrictEqual(out, ['On it, sir.', 'Found it: version 3.5 is out.']);
  s.push('Never mind.'); s.reset(); await wait(700); assert.equal(out.length, 2, 'cut off means cut off');
});
