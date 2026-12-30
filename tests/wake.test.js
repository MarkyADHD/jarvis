const test = require('node:test'), assert = require('node:assert');
const { forMe, cutOff, stillAbout } = require('../src/renderer/wake.js');

test('talking to him, wherever his name comes', () => {
  for (const [said, rest] of Object.entries({
    'Jarvis, turn it up.': 'turn it up.', 'Hey Jarvis what time is it?': 'what time is it?', 'Jarvis.': '', 'Okay Jarvis.': '', 'Jarvis open OBS': 'open OBS', 'Write Jarvis, start my stream': 'start my stream', 'Jarvis dimmed the lights to 20%': 'dimmed the lights to 20%', 'Jarvis has my order arrived': 'has my order arrived', 'Is there anything on today? Jarvis.': 'Is there anything on today?', 'Jarvis speed it up': 'speed it up', 'Jarvis bedtime.': 'bedtime.',
    'Right, Jarvis, what\'s the weather?': 'what\'s the weather?', 'So Jarvis turn the lights off.': 'turn the lights off.', 'Jarvis can you turn it up': 'can you turn it up', 'Jarvis is it raining?': 'is it raining?',
    'Jarvis is the door locked?': 'is the door locked?', 'Jarvis did you save that': 'did you save that', 'Jarvis, is this any good': 'is this any good', 'Hey Jarvis, my lights are broken.': 'my lights are broken.',
    'Jarvis stop.': 'stop.', 'Jarvis, who\'s the president?': 'who\'s the president?', 'Jarvis, make me an app for my recipes.': 'make me an app for my recipes.', 'Jarvis wake up, daddy\'s home.': 'wake up, daddy\'s home.',
    'Turn it up, Jarvis.': 'Turn it up', 'Turn it up Jarvis': 'Turn it up', 'What time is it, Jarvis?': 'What time is it', 'Can you skip this song Jarvis please?': 'Can you skip this song', 'Stop, Jarvis!': 'Stop',
    'Turn it down, Jarvis, I can\'t hear a thing.': 'Turn it down, I can\'t hear a thing.', 'Can you, Jarvis, turn the lights off?': null, 'Remind me at six to feed the dog, Jarvis.': 'Remind me at six to feed the dog',
    'I was telling Dave about it. Jarvis, turn the music down.': 'turn the music down.', 'Jarvis, open Spotify. Then play something.': 'open Spotify. Then play something.',
    'Turn the light off Jarvis': 'Turn the light off', 'At least I go to work Jarvis': 'At least I go to work', 'At least I go to work, Jarvis.': 'At least I go to work', 'At least I go to work. Jarvis.': 'At least I go to work.',
    'I didn\'t ask you Jarvis': 'I didn\'t ask you', 'That\'s not what I said, Jarvis': 'That\'s not what I said', 'I hate Monday\'s Jarvis': 'I hate Monday\'s', 'I can\'t sleep Jarvis': 'I can\'t sleep', 'I\'m starving Jarvis': 'I\'m starving', 'You\'re useless Jarvis.': 'You\'re useless', 'That was a good one, Jarvis': 'That was a good one', 'I\'m knackered Jarvis mate': 'I\'m knackered', 'Thanks, Jarvis.': 'Thanks', 'Good night, Jarvis.': 'Good night', 'What\'s the score, Jarvis?': 'What\'s the score', 'Jarvis, add milk to my list': 'add milk to my list',
  })) if (rest !== null) assert.deepEqual(forMe(said), { rest }, said);
});

test('talking about him to somebody else', () => {
  for (const said of ['I was telling my mate about Jarvis yesterday.', 'I built this thing called Jarvis.', 'Have you tried Jarvis?', 'What do you think of Jarvis?', 'Ask Jarvis.', 'How good is Jarvis?', 'I love Jarvis.',
    'Jarvis is brilliant.', 'Jarvis is the best thing I have ever made.', 'Jarvis did it for me yesterday.', 'Jarvis can do that for you.', 'Jarvis told me it was going to rain.', 'Jarvis and I are making a cartoon.', 'Jarvis\'s voice is class.',
    'Jarvis, he\'s my AI assistant.', 'Jarvis, my AI, turned the lights off.', 'So Jarvis just crashed on me.', 'Yeah so Jarvis does all of that by himself.', 'You just say Jarvis, turn the lights off, and he does it.',
    'Turn off Jarvis.', 'Open Jarvis.', 'Can you believe that, Jarvis, the AI, did it?', 'Did you see what Jarvis did?', 'Show them Jarvis.', 'We have got Alexa, Siri, Jarvis.', 'It\'s like Iron Man. Jarvis, that\'s his name.',
    'Honestly mate. Jarvis is mental.', 'Turn it up.', 'Can you ask Jarvis to turn it down?', 'Do you want to see Jarvis do something?', 'Look at Jarvis go.', 'Jarvis turned my lights off by himself.', 'What\'s it called? Jarvis.', 'Jarvis, or whatever you call him, runs all day.', 'Jarvis, that\'s what he\'s called.', 'That was Jarvis.', 'I downloaded Jarvis.', 'I\'ve been building Jarvis.', 'This is my new Jarvis.', 'This is my assistant, Jarvis.', 'Nobody beats Jarvis.', 'I made Jarvis.', 'I\'ll show you Jarvis.', 'You should all download Jarvis.', 'We\'ve had Siri, Alexa, and now Jarvis.', 'I switched off Jarvis.', 'Go and get Jarvis.', 'Go to my GitHub and grab Jarvis.', 'I can\'t recommend Jarvis.', 'I\'m trying to explain Jarvis.', 'Every streamer needs Jarvis.', 'And then he said, Jarvis.', 'Nothing works except Jarvis.', 'It\'s called, Jarvis.', 'Yeah. Jarvis.', ''])
    assert.equal(forMe(said), null, said);
});

test('a pause just before his name does not make it a call', () => {
  assert.ok(cutOff('I was telling my mate about.')); assert.ok(!cutOff('That was a good game.')); assert.ok(!cutOff(''));
  assert.equal(forMe('Jarvis yesterday.', 'I was telling my mate about'), null);
  assert.equal(forMe('Jarvis, turn it up.', 'All you do is say'), null);
  assert.deepEqual(forMe('Hey Jarvis, turn it up.', 'I was telling my mate about'), { rest: 'turn it up.' });
  assert.deepEqual(forMe('Jarvis, turn it up.', 'That was a good game.'), { rest: 'turn it up.' });
});

test('after a bare "Jarvis", carrying on about him is not an order', () => {
  for (const t of ['Yeah, I built it myself.', 'He\'s my assistant.', 'It\'s an AI I made.', 'Which is quite cool.']) assert.ok(stillAbout(t), t);
  for (const t of ['Turn it up.', 'What time is it?', 'It\'s too loud.', 'Play some music.']) assert.ok(!stillAbout(t), t);
});

// The HUD's scripts share one page: the same top-level name in two of them stops the second from loading at all.
test('no two scripts on a page use the same name', () => {
  const fs = require('fs'), path = require('path'), dir = path.join(__dirname, '..', 'src', 'renderer');
  for (const page of fs.readdirSync(dir).filter(f => f.endsWith('.html'))) {
    const files = [...fs.readFileSync(path.join(dir, page), 'utf8').matchAll(/<script src="([\w./-]+)"/g)].map(m => path.join(dir, m[1])).filter(f => fs.existsSync(f));
    assert.doesNotThrow(() => new (require('vm').Script)(files.map(f => fs.readFileSync(f, 'utf8')).join('\n;\n')), page);
  }
});

test('games and music go down for a voice, but not all through a chat with somebody else', () => {
  const { Ear } = require('../src/renderer/wake.js'), e = new Ear(), M = 1e6;
  const talk = (now, waiting) => { e.feed(0, now); e.feed(0.9, now, waiting, 0.05); return [0, 300, 600].map(t => e.feed(0.9, now + t, waiting, 0.05)).every(Boolean); };
  assert.ok(!e.feed(0.9, M) && !e.feed(0.1, M) && !e.feed(0.9, M), 'a cough or a key is one piece alone'); e.phrase(false, M);
  assert.ok(talk(M)); e.phrase(false, M);
  assert.ok(talk(M + 3000), 'one miss is not a chat: he may have been misheard'); e.phrase(false, M + 3000);
  assert.ok(!talk(M + 6000), 'two in a row is'); assert.ok(talk(M + 7000, true), '"Jarvis." was just said'); e.phrase(false, M + 50000);
  assert.ok(!talk(M + 100000), 'still chatting'); assert.ok(talk(M + 111000), 'a minute of quiet later'); e.phrase(false, M + 111000); e.phrase(false, M + 112000);
  e.phrase(true, M + 113000); assert.ok(talk(M + 114000), 'spoke to him');
});
test('singing that goes quiet with the music only does it once; a voice over it still counts', () => {
  const { Ear } = require('../src/renderer/wake.js'), e = new Ear(), sing = now => { e.feed(0.9, now, false, 0.03); return e.feed(0.9, now + 85, false, 0.03); };
  assert.ok(sing(1e6)); e.phrase(false, 1e6 + 1000); assert.ok(!sing(1e6 + 5000)); e.feed(0.9, 1e6 + 9000, false, 0.06); assert.ok(e.feed(0.9, 1e6 + 9085, false, 0.06));
});
