// Called something else: every rule about his name has to follow, on any brain, and nobody who left it alone notices a thing.
const test = require('node:test'), assert = require('node:assert');
const His = require('../src/main/name'), { forMe } = require('../src/renderer/wake'), { isEcho, notHim, START, HUSH } = require('../src/renderer/convo');
const { wakeLine } = require('../src/renderer/clap'), { cleanTranscript: hear } = require('../src/main/stt'), style = require('../src/main/style'), { PERSONA } = require('../src/main/claude');
const local = require('../src/main/local'), routines = require('../src/main/routines'), instant = require('../src/main/instant');
const as = (n, f) => () => { His.set(n); try { return f(); } finally { His.set(''); } };

test('answers to the new name and not to the old one', as('Friday', () => {
  for (const [t, rest] of [['Friday, open Spotify', 'open Spotify'], ['Hey Friday', ''], ['turn it up, friday', 'turn it up'], ['Friday, remind me Friday at 3', 'remind me Friday at 3'], ['Friday open the Jarvis folder', 'open the Jarvis folder']]) assert.deepEqual(forMe(t), { rest }, t);
  for (const t of ['Jarvis, open Spotify', 'Hey Jarvis', 'remind me on Friday', "I'm off on Friday", "it's Friday", 'Friday is the best day']) assert.equal(forMe(t), null, t);
  assert.equal(notHim('about the place Friday stop', 'something about the place'), 'Friday stop'); assert.equal(isEcho('Friday', 'the lights are on'), false);
  assert.ok(START.test(His.swap('Friday, conversation mode')) && HUSH.test(His.swap('Friday shut up')));
  assert.ok(wakeLine("Friday, wake up, daddy's home") && !wakeLine("Jarvis, wake up, daddy's home"));
  assert.deepEqual(instant.match(His.strip('Hey Friday, turn it up')), instant.match('turn it up')); assert.equal(His.strip('remind me Friday'), 'remind me Friday');
  assert.equal(routines.teach(His.strip('Friday, when I say bedtime, turn the lights off')).says, 'bedtime');
}));

test('hearing: his new name spelled wrong is put right, other people are left alone', () => {
  as('Jeeves', () => { assert.equal(hear('Geeves, open Spotify'), 'Jeeves, open Spotify'); assert.equal(hear('Hey jeeves pear the lights'), 'Hey Jeeves pair the lights'); assert.equal(hear('Jeeves stopped.'), 'Jeeves, stop.'); assert.equal(hear('Chavez, hello'), 'Chavez, hello'); })();
  as('Friday', () => { for (const t of ['Fred, pass me that.', 'Freddy, come here.', 'Jarvis is the old name.']) assert.equal(hear(t), t); })();
  as('Tim', () => assert.equal(hear('Tom, come here.'), 'Tom, come here.'))();
  as('F.R.I.D.A.Y.', () => { assert.deepEqual(forMe('Friday, stop'), { rest: 'stop' }); assert.equal(His.mark, 'F.R.I.D.A.Y.'); })();
  as('Zoë', () => assert.deepEqual(forMe('Zoe, open Spotify'), { rest: 'open Spotify' }))();
  as('Mr Smith', () => assert.deepEqual(forMe('Mr. Smith, open Spotify'), { rest: 'open Spotify' }))();
  assert.equal(hear('Charvis, open Spotify'), 'Jarvis, open Spotify');
});

test('both brains are told, and only when he was renamed', () => {
  assert.equal(style.dress(PERSONA, { hisName: '' }), PERSONA);
  for (const p of [style.dress(PERSONA, { hisName: 'Friday' }), local.instructions({ persona: style.dress(PERSONA, { hisName: 'Friday', personality: 'professional' }) })]) { assert.match(p, /^You are Friday, .*(?:only one you go by|Your name is Friday)/m); assert.doesNotMatch(p, /You are Jarvis/); }
  assert.match(style.change({ hisName: 'Friday' }), /Your name is Friday/); assert.notEqual(style.change({}), style.change({ hisName: 'Friday' }));
});

test('without Claude: renaming is done by plain code, and only when that is what was said', () => {
  const a = t => style.asked(t)?.args;
  for (const t of ["I'll call you Friday", "I'm going to call you Friday from now on", 'Your name is Friday now.', 'Jarvis, change your name to Friday', 'From now on, your new name is Friday', 'right, rename yourself to Friday please']) assert.equal(a(t), 'personality name Friday', t);
  assert.equal(a("I'll call you Mr Smith from now on"), 'personality name Mr Smith'); assert.equal(a('Call me Dave'), 'personality call Dave'); assert.equal(a('can you call me the boss man'), undefined);
  for (const t of ["I'll call you back", "I'll call you later", 'your name is stupid', "I'll call you an idiot", 'call me a taxi', 'call me when it is done', "what's your name?", 'call Dave', "I'll call you when I'm home"]) assert.equal(a(t), undefined, t);
});

test('what can be a name', () => {
  assert.deepEqual(style.parse('name Friday'), { hisName: 'Friday' }); for (const back of ['Jarvis', 'default', 'J.A.R.V.I.S.']) assert.deepEqual(style.parse('name ' + back), { hisName: '' });
  for (const bad of ['stop', 'Hey', 'x', '<b>', '42', 'a'.repeat(25)]) assert.throws(() => His.clean(bad), Error, bad);
  His.set('<b>'); assert.equal(His.name, 'Jarvis');   // a broken settings file
});
