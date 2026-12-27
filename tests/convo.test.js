const test = require('node:test'), assert = require('node:assert');
const { Turns, isEcho, notHim, pipeDown, patience, END, START, HUSH } = require('../src/renderer/convo.js');
const MS = 40, bit = new Float32Array(MS * 16), tick = () => new Promise(r => setImmediate(r));
// A pretend room: say(ms, words) is someone talking, hush(ms) is no voice (silence, or noise the voice detector ignores).
function room(o = {}) {
  const r = { log: [], heard: '', mode: '', spoken: '', jump: true, ...o };
  const t = r.turns = new Turns({ transcribe: async () => r.heard, busy: () => !!r.mode, spoken: () => r.spoken, jump: () => r.jump, duck: on => r.log.push(on ? 'quieter' : 'normal'),
    cut: () => { r.log.push('cut'); r.mode = r.spoken = ''; }, turn: (x, { butt }) => r.log.push((butt ? 'butt: ' : 'turn: ') + x), nudge: () => r.log.push('nudge'), gone: () => r.log.push('gone') });
  const run = async (ms, p) => { for (let i = 0; i < ms; i += MS) { t.feed(bit, p); await tick(); } };
  r.say = (ms, words) => { r.heard = words; return run(ms, 0.9); }; r.hush = ms => run(ms, 0.02); return r;
}
test('he talks, stops, and it is Jarvis\'s turn; an unfinished sentence gets longer', async () => {
  const r = room(); await r.say(1000, 'How was your day?'); await r.hush(400); assert.deepEqual(r.log, []);
  await r.hush(200); assert.deepEqual(r.log, ['turn: How was your day?']);
  const s = room(); await s.say(1000, 'I went to the shop and'); await s.hush(1000); assert.deepEqual(s.log, []);
  await s.say(600, 'I went to the shop and bought milk.'); await s.hush(800); assert.deepEqual(s.log, ['turn: I went to the shop and bought milk.']);
});
test('talking over Jarvis quietens him at once, stops him on real words, and lands as one turn', async () => {
  const r = room({ mode: 'speaking', spoken: 'The thing about Birmingham is the traffic' });
  await r.say(240, 'No'); assert.deepEqual(r.log, ['quieter']);
  await r.say(400, 'No that is rubbish mate.'); assert.deepEqual(r.log, ['quieter', 'cut']);
  await r.hush(800); assert.deepEqual(r.log, ['quieter', 'cut', 'normal', 'turn: No that is rubbish mate.']);
});
test('a cough, a nod and his own echo do not stop him', async () => {
  for (const heard of ['', 'Yeah.', 'Haha, right.', 'about Birmingham is the traffic', 'the traffic']) {
    const r = room({ mode: 'speaking', spoken: 'The thing about Birmingham is the traffic, sir.' });
    await r.say(800, heard); await r.hush(2000); assert.deepEqual(r.log, ['quieter', 'normal'], heard);
  }
  const g = room({ mode: 'speaking', spoken: 'x' }); await g.hush(5000); assert.deepEqual(g.log, []);
});
test('"yeah" is an answer once Jarvis has finished', async () => {
  const r = room({ mode: 'speaking', spoken: 'Fancy a game?' });
  await r.say(200, 'Yeah.'); r.mode = ''; await r.say(120, 'Yeah.'); r.spoken = ''; await r.hush(900);
  assert.deepEqual(r.log, ['quieter', 'normal', 'turn: Yeah.']);
});
test('carrying on while Jarvis is still thinking takes the question back', async () => {
  const r = room({ mode: 'thinking' }); await r.say(700, 'Actually in Leeds.'); assert.deepEqual(r.log, ['cut']);
  await r.hush(800); assert.deepEqual(r.log, ['cut', 'turn: Actually in Leeds.']);
});
test('Jarvis cuts in on a long ramble, unless told not to', async () => {
  for (const jump of [true, false]) {
    const r = room({ jump }); await r.say(21000, 'And then he said something else.'); await r.hush(400);
    assert.deepEqual(r.log, jump ? ['butt: And then he said something else.'] : []);
  }
});
test('one nudge in a lull, then the microphone goes off', async () => {
  const r = room(); await r.hush(20000); assert.deepEqual(r.log, []);   // never before he has said anything
  await r.say(600, 'Alright?'); await r.hush(89000); assert.deepEqual(r.log, ['turn: Alright?', 'nudge']);
  await r.hush(3000); assert.deepEqual(r.log.at(-1), 'gone');
});
test('starting, ending and hushing phrases', () => {
  for (const t of ['Conversation mode', 'Jarvis, let\'s have a chat.', 'Turn on conversation mode please', 'Can we just talk for a bit?', 'Let\'s talk']) assert.match(t, START);
  for (const t of ['Let\'s talk about cars', 'What is conversation mode?', 'Can we talk to Dave']) assert.doesNotMatch(t, START);
  for (const t of ['That\'s all.', 'Alright, that\'s it for now', 'Okay, bye Jarvis.', 'End conversation', 'Cheers mate, talk later.'.replace(' mate', ''), 'Stop listening']) assert.match(t, END);
  for (const t of ['That\'s all he said to me', 'Say goodbye to my mum', 'I\'m done with work', 'It\'s good']) assert.doesNotMatch(t, END);
  for (const t of ['Stop.', 'Wait', 'Hang on a sec', 'Shut up mate', 'Never mind.']) assert.match(t, HUSH);
  for (const t of ['Stop the music', 'Wait, what did you say?', 'Cancel my reminder']) assert.doesNotMatch(t, HUSH);
  assert.ok(patience('so I was with my') > patience('Right then.')); assert.ok(!isEcho('stop', 'shall I stop')); assert.ok(!isEcho('I think that is wrong though', 'that is the plan'));
});
test('on speakers: his own voice is dropped, whoever calls him by name is not', () => {
  const his = 'Birmingham has more canals than Venice, sir, which tells you nearly everything about the place. You could open Spotify and stop the music.';
  assert.equal(notHim('more canals than Venice sir which tells you', his), '');
  assert.equal(notHim('nearly everything about the place Jarvis stop', his), 'Jarvis stop');
  assert.equal(notHim('Jarvis, open Spotify.', his), 'Jarvis, open Spotify.');   // doing what he just suggested
  assert.equal(notHim('Jarvis, open Spotify.', 'Say "Jarvis, open Spotify" and I will.'), '');
  assert.equal(notHim('the music and you tell more place sir', his), 'the music and you tell more place sir');   // same words, but not what he said
  assert.equal(notHim('What is the time?', ''), 'What is the time?');
  for (const t of ['Jarvis stopped.', 'Corbus, stop talking.', 'Don\'t just stop.', 'Shut up!']) assert.ok(pipeDown(t), t);
  for (const t of ['Stop the music.', 'I told him he really had to stop.', 'It stopped raining']) assert.ok(!pipeDown(t), t);
});
test('an echo running over several of his sentences is still his', async () => {
  const r = room({ mode: 'speaking', spoken: 'Grey with some rain.' });
  await r.say(600, ''); r.spoken = 'Take a coat, sir.'; await r.say(600, ''); r.spoken = 'Mind how you go.';
  await r.say(600, 'grey with some rain take a coat sir mind how you go'); r.mode = r.spoken = ''; await r.hush(2000);
  assert.deepEqual(r.log, ['quieter', 'normal']);
});
