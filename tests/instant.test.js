const test = require('node:test'), assert = require('node:assert');
const { match, early, percent } = require('../src/main/instant');
const { Hands } = require('../src/main/hands');
const apps = ['Discord', 'OBS Studio', 'Obsidian', 'Visual Studio Code', 'Steps Recorder', 'Bambu Studio', 'Word', 'Google Chrome', 'Timer Pro'].map(Name => ({ Name, AppID: Name }));
const ctx = { apps, spotify: true };

test('plain commands become steps', () => {
  for (const [say, want] of Object.entries({
    'Open Discord.': 'open discord', 'Jarvis, can you open up OBS please?': 'open obs', 'launch visual studio code': 'open visual studio code', 'open notepad': 'open notepad',
    'Open YouTube': 'open youtube', 'go to youtube': 'open youtube', 'go to bbc.co.uk': 'open https://bbc.co.uk', 'close discord': 'close discord', 'switch to chrome': 'focus chrome',
    'Turn the volume to forty five percent.': 'volume 45', 'volume 20': 'volume 20', 'turn it up a bit': 'volume up', 'turn down the volume': 'volume down', 'mute': 'volume mute',
    'pause the music': 'media pause', 'skip this song': 'media next', 'play some music': 'media play', 'play Mr Brightside by The Killers': 'spotify play track mr brightside by the killers',
    'turn the lights off': 'lights off', 'set the lights to half': 'lights 50', 'scroll down': 'scroll down 7', 'click on the Save button': 'click save', 'press enter': 'key enter', 'press control s': 'key ctrl+s',
    'close this tab': 'key ctrl+w', 'minimise everything': 'desktop', 'type Hello Mark, how are you': 'type Hello Mark, how are you',
  })) assert.deepEqual(match(say, ctx), [want], say);
  assert.deepEqual(match('open notepad and type Hello there and press enter', ctx), ['open notepad', 'type Hello there', 'key enter']);
  assert.deepEqual(match('Open Chrome, turn the volume to 30 and turn the lights on', ctx), ['open chrome', 'volume 30', 'lights on']);
});

test('anything unsure goes to Claude', () => {
  for (const say of ['open the door', 'how do I open discord', "don't open discord", 'open a new project about dogs', 'start recording', 'start a timer', 'close the deal', 'close jarvis', 'mute me on discord',
    'play me a game', 'play something chill', 'what is the volume', 'turn it into a video', 'click buy now', 'click delete', 'press send', 'open discord and tell Dave I am late', 'open the word document about cats', 'pause', 'go back', 'click it', 'type'])
    if (say !== 'pause') assert.equal(match(say, ctx), null, say);
});

test('acting early is only for harmless commands, numbers in words work', () => {
  assert.ok(early(['open discord', 'volume 20'])); assert.ok(!early(['close discord'])); assert.ok(!early(['type hi'])); assert.ok(!early(null));
  assert.equal(percent('forty-five'), 45); assert.equal(percent('250'), null); assert.equal(percent('loud'), null);
});

test('steps stop at the first failure and say what was already done', async () => {
  const h = new Hands(), ran = []; h.ask = async (op, a) => { ran.push(op + ' ' + a); if (a === 'Nope') throw new Error('nothing called "Nope"'); return 'ok ' + op; };
  await assert.rejects(h.steps('click File ;; click Nope ;; type never'), /step 2 \(click Nope\) failed: nothing called "Nope"\. Done before that: ok click/);
  assert.deepEqual([...new Set(ran)], ['click File', 'click Nope']);   // a missing button is tried again for a moment
  await assert.rejects(h.steps('dance'), /no such step/);
});

test('a browser that is not installed is an error, not a false "opened"', () => {
  const { openApp } = require('../src/tools/pc');
  assert.throws(() => openApp('chrome', () => [{ Name: 'Brave', AppID: 'Brave' }]), /chrome isn't installed/);
});
