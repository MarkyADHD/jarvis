// Personalities: the right words reach both brains, and nobody who picked nothing gets a different Jarvis.
const test = require('node:test'), assert = require('node:assert');
const style = require('../src/main/style'), local = require('../src/main/local'), T = require('../src/main/localtools'), { Claude, PERSONA } = require('../src/main/claude');

test('nothing picked = the instructions exactly as written', () => {
  for (const s of [undefined, {}, { personality: 'classic' }, { personality: 'own', ownStyle: ' ' }, { personality: 'gone' }]) assert.equal(style.dress(PERSONA, s), PERSONA);
});

test('each personality replaces the tone on both brains and keeps every action and the antivirus rule', () => {
  for (const personality of ['unfiltered', 'professional', 'deadpan', 'hype', 'own']) {
    const p = style.dress(PERSONA, { personality, ownStyle: 'a grumpy $& pirate', callMe: 'Skipper' }), l = local.instructions({ persona: p });
    assert.match(p, /Never turn off, pause or add exclusions/);
    for (const s of [p, l]) { assert.doesNotMatch(s, /sailor|his mate as much|also his mate/, personality); assert.match(s, /Call him "Skipper"/); assert.match(s, /^Tone: .*replaces anything else/m); }
    if (personality === 'own') assert.match(l, /^Tone: a grumpy \$& pirate\. /m);
    assert.deepEqual(T.actions(p).short, T.actions(PERSONA).short);
  }
  assert.doesNotMatch(style.dress(PERSONA, { personality: 'professional' }), /down the pub|tease/);
});

test('what he calls you reaches the built-in lines, and leaves other bosses alone', () => {
  style.configure({ callMe: 'Dave' });
  try {
    assert.equal(style.you('Sir, the dentist is at 3.'), 'Dave, the dentist is at 3.'); assert.equal(style.you("Sorry boss, my brain's offline."), "Sorry Dave, my brain's offline.");
    assert.equal(style.you('Done, sir.'), 'Done, Dave.'); assert.equal(style.you('You beat the final boss, and Sir Alex rang.'), 'You beat the final boss, and Sir Alex rang.');
  } finally { style.configure({}); }
  assert.equal(style.you('Done, sir.'), 'Done, sir.');
});

test('by voice: a name, his own words, or what to call him', () => {
  assert.deepEqual(style.parse('Professional'), { personality: 'professional' }); assert.deepEqual(style.parse('own a pirate\nwho sings'), { personality: 'own', ownStyle: 'a pirate who sings' });
  assert.deepEqual(style.parse('call Dave'), { callMe: 'Dave' }); assert.deepEqual(style.parse('call default'), { callMe: '' });
  for (const bad of ['', 'own', 'constructor', 'call']) assert.throws(() => style.parse(bad), /personality classic/);
});

test('picking Your own changes nothing until he is described', () => {
  assert.equal(style.change({ personality: 'own' }), style.change({})); assert.notEqual(style.change({ personality: 'own', ownStyle: 'a pirate' }), style.change({}));
});

test('changing it restarts an idle Claude in the same chat, but never under a running answer', () => {
  const c = new Claude(), proc = () => ({ kill() { killed++; } }); let killed = 0, started = 0;
  if (process.platform === 'win32') return;
  c.start = () => { started++; c.proc = proc(); }; c.restyle(); assert.equal(started, 0);
  c.sessionId = 's'; c.proc = proc(); c.restyle(); assert.deepEqual([killed, started, c.resumed], [1, 1, true]);
  c.busy = true; c.restyle(); assert.equal(started, 1);
  c.handle('{"type":"result","result":"ok","session_id":"s"}'); assert.deepEqual([killed, started, c.stale], [2, 2, false]);
});
