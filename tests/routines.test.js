// Routines on the local brain: teaching, using, changing and forgetting one doesn't depend on how clever the model is.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const R = require('../src/main/routines'), local = require('../src/main/local'), T = require('../src/main/localtools'), { PERSONA } = require('../src/main/claude');
const sys = 'x\n\nWhat you remember about him:\nRoutines he taught you (when he says the words, do every step):\n- When he says bedtime: lights off, then media pause\n- When he says I\'m opening up: open notepad, tell him the weather\n- When he says \'cheer me up\': tell him a joke\n\nHOW TO WORK';

test('he is teaching one', () => {
  const ok = { 'When I say bedtime, turn the lights off and pause the music.': ['bedtime', 'turn the lights off and pause the music'],
    "Jarvis, whenever I say I'm opening up, open Notepad, tell me the weather": ["I'm opening up", 'open Notepad, tell me the weather'],
    'from now on when i say film night dim the lights and open netflix': ['film night', 'dim the lights and open netflix'], 'If I say "time to work" I want you to open Word': ['time to work', 'open Word'],
    "when I say 'gym time' remind me to pack a towel": ['gym time', 'remind me to pack a towel'] };
  for (const [t, [says, steps]] of Object.entries(ok)) assert.deepEqual(R.teach(t), { says, steps }, t);
  for (const t of ['When I say bedtime, what do you do?', 'when I say so', "When I say it's cold, I mean it's bloody freezing", 'Turn the lights off when I leave', 'What happens when I say bedtime, do you turn the lights off?']) assert.equal(R.teach(t), null, t);
});
test('what he means by one he has', () => {
  const is = (t, w, says) => { const h = R.hear(t, sys); assert.equal(h?.do, w, t); if (says) assert.equal(h.says, says, t); };
  for (const t of ['Bedtime', 'Right, bedtime Jarvis.', "It's bedtime!"]) is(t, 'run', 'bedtime');
  is('Right mate, opening up', 'run', "I'm opening up"); is('Cheer me up', 'run', 'cheer me up');
  const now = t => R.hear(t, sys.replace('lights off, then media pause', 'turn the lights off, set the volume to 10 and pause the music'))?.steps;
  assert.equal(now('From now on leave the volume alone at bedtime'), 'turn the lights off and pause the music'); assert.equal(now('Remove the lights from bedtime'), 'set the volume to 10 and pause the music'); assert.equal(now("Don't pause the music at bedtime any more"), 'turn the lights off, set the volume to 10');
  is("Don't put the volume to 10 at bedtime, make it 5", 'change', 'bedtime'); is('Also open Netflix at bedtime', 'change', 'bedtime'); is('Leave the heating alone at bedtime', 'change'); is('Forget the bedtime routine', 'forget', 'bedtime'); for (const t of ['What routines have I taught you?', 'List my routines', 'Which routines do you know?']) is(t, 'list'); is('I need a better morning routine', 'about');
  for (const t of ['What time should a seven year old have their bedtime?', 'Tell me a bedtime story', 'open notepad', 'forget it', 'Did I miss bedtime?']) is(t, undefined);
});
test('a small model that only talks is made to do the steps, and saving needs no model at all', async () => {
  const root = path.join(__dirname, '..'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rt-')), old = process.env.JARVIS_VAULT; process.env.JARVIS_VAULT = dir;
  const asked = [], call = args => ({ tool_calls: [{ function: { name: 'pc', arguments: { args } } }] });
  const answers = [{ content: 'Right then, lights out and sleep tight.' }, call('note list'), { content: "Lights are off. Now I'll pause the music for you." }, call('reminders'), { content: 'All done, sir, sleep well.' }, { content: 'Understood, that stays off from now on.' }, call('remember [routine] When he says bedtime: media pause'), { content: 'Changed, sir.' }];
  const srv = http.createServer((q, s) => { let b = ''; q.on('data', d => b += d); q.on('end', () => { if (q.url === '/api/show') return s.end('{"capabilities":["tools"]}'); asked.push(JSON.parse(b)); s.end(JSON.stringify({ message: answers.shift() }) + '\n'); }); }).listen(0, '127.0.0.1');
  await new Promise(r => srv.on('listening', r)); local.configure({ url: `http://127.0.0.1:${srv.address().port}`, model: 'tiny' });
  const turn = (text, system = sys) => local.turn({ text, system, history: [], ctx: { root, cwd: dir, actions: T.actions(PERSONA) } }), note = () => fs.readFileSync(path.join(dir, 'Routine.md'), 'utf8');
  try {
    assert.match(await turn('When I say bedtime, turn the lights off'), /^Got it, sir/); assert.match(note(), /When he says bedtime: turn the lights off/); assert.equal(asked.length, 0);
    assert.equal(await turn('[Live conversation]\nBedtime'), 'All done, sir, sleep well.'); assert.match(asked[0].messages.at(-1).content, /every step of it now[^)]*lights off, then media pause/);
    assert.match(asked[3].messages.at(-1).content, /Done so far: note list\. The whole routine: lights off, then media pause/);
    assert.equal(await turn('From now on do the lights a bit later at bedtime, not first'), 'Changed, sir.'); assert.doesNotMatch(note(), /lights/);
    assert.match(await turn('What routines have I taught you?'), /^"bedtime": lights off, then media pause\. /);
    assert.match(await turn('Forget the bedtime routine'), /forgotten "bedtime"/); assert.doesNotMatch(note(), /bedtime/);
  } finally { if (old === undefined) delete process.env.JARVIS_VAULT; else process.env.JARVIS_VAULT = old; local.configure({}); srv.closeAllConnections(); srv.close(); }
});
