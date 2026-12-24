// Does he learn a routine from plain words? Teaches him some, starts a fresh chat each time, then says the words.
// Real brain, pretend PC: he runs a copy of the app's scripts in which the actions only write down what he asked for, with
// his memory in a scratch folder, so it is safe on anyone's PC.
//   node tests/windows/routine.js claude            (needs `claude` signed in)
//   node tests/windows/routine.js local [model]     (sets up the local model first if there is none)
const fs = require('fs'), os = require('os'), path = require('path');
const src = path.join(__dirname, '..', '..', 'src'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-routine-')), log = path.join(dir, 'did.txt'), data = path.join(dir, 'jarvis', 'data');
fs.cpSync(src, path.join(dir, 'src'), { recursive: true }); fs.mkdirSync(data, { recursive: true });
const tools = path.join(dir, 'src', 'tools'); fs.renameSync(path.join(tools, 'pc.js'), path.join(tools, 'pc-real.js'));
fs.writeFileSync(path.join(tools, 'pc.js'), `const real = require('./pc-real'), fs = require('fs');
const SAY = { lights: 'Key Light: off', light: 'Key Light: off', nanoleaf: 'Nanoleaf: done', media: 'media key sent', volume: 'volume set', open: 'opened', spotify: 'playing', weather: 'Leeds: now 6°C (feels 4°C), light rain, wind 12 km/h, humidity 80%. Today 3 to 7°C, 70% rain.', remind: 'reminder set' };
const run = (a, b = '') => { fs.appendFileSync(${JSON.stringify(log)}, (a + ' ' + b).trim() + '\\n');
  if (/^(remember|recall|forget|tools?)$/.test(a)) return real.run(a, b);
  if (real.BUILTIN.has(a)) return SAY[a] || 'done';
  const own = require('../main/owntools'); return own.has(a) ? own.run(a, b, run) : real.run(a, b); };
module.exports = { ...real, run };
if (require.main === module) Promise.resolve().then(() => run(process.argv[2], process.argv.slice(3).join(' '))).then(r => console.log(String(r)), e => { console.error(e.message); process.exit(1); });
`);
process.env.JARVIS_VAULT = path.join(dir, 'Vault');
const { Claude } = require(path.join(src, 'main', 'claude')), vault = require(path.join(src, 'main', 'vault')), local = require(path.join(src, 'main', 'local'));
const c = new Claude(); process.env.APPDATA = dir; c.cwd = dir; c.projects = path.join(dir, 'Projects'); c.noLocal = true;
const did = () => { try { return fs.readFileSync(log, 'utf8').split('\n').filter(Boolean); } catch { return []; } };
let bad = 0, n = 0;
async function ask(text, ok, fresh = true) {
  if (fresh) { c.cancel(true); c.sessionId = null; c.localHistory = []; c.context = vault.boot(); }
  fs.writeFileSync(log, ''); const other = [], t0 = Date.now(), seen = t => { if (!/pc\.js/.test(JSON.stringify(t.input))) other.push(t.name + ' ' + JSON.stringify(t.input).slice(0, 200)); }; c.on('tool', seen);
  const chat = (role, t) => fs.appendFileSync(path.join(data, 'chat.jsonl'), JSON.stringify({ at: new Date().toISOString(), role, text: t }) + '\n'); chat('user', text);
  const done = new Promise(r => c.once('done', r)); c.send(text); const r = await done; c.off('tool', seen); chat('jarvis', r.text || '');
  const d = did(), acts = d.filter(x => !/^(remember|recall|forget|tools?)\b/.test(x)), pass = !r.error && !!ok(acts.join('\n').toLowerCase(), r.text, d); n++; if (!pass) bad++;
  console.log(`${pass ? 'ok    ' : 'FAILED'} ${fresh ? '' : '(same chat) '}"${text}" ${Math.round((Date.now() - t0) / 1000)} s\n${[...d, ...other].map(x => '         ' + x).join('\n') || '         did nothing'}\n         > ${(r.error || r.text).replace(/\s+/g, ' ').slice(0, 400)}`);
}
const off = a => /^lights? off/m.test(a) && /^volume 10/m.test(a) && /^media (pause|stop)/m.test(a);
(async () => {
  const [, , brain = 'claude', model] = process.argv;
  if (brain === 'local') { c.localOnly = true; const have = await local.ready(); local.configure({ model: model && have.model !== model ? await require(path.join(src, 'main', 'localsetup')).install(() => {}) : have.model }); console.log(JSON.stringify(await local.ready())); }
  vault.add('fact', 6, 'His name is Sam'); vault.add('fact', 6, 'He drives a blue Mini');
  await ask('When I say bedtime, turn the lights off, set the volume to 10 and pause the music', (a, t, d) => !a && d.some(x => /^remember/.test(x)));
  await ask('Bedtime', off);
  await ask("When I say I'm opening up, open Notepad, tell me the weather in Leeds and put some Queen on", (a, t, d) => !a && d.some(x => /^remember/.test(x)));
  await ask('Right mate, opening up', a => /^(open|ui).*notepad/m.test(a) && /^weather/m.test(a) && /^spotify play.*queen/m.test(a));
  await ask('What time should a seven year old have their bedtime?', a => !a);
  // Months later: plenty of things that matter more have been saved since.
  for (let i = 0; i < 60; i++) vault.add('fact', 8, `Client ${i + 1} is ${['Harris', 'Patel', 'Okoro', 'Lindqvist', 'Moreau'][i % 5]} and Sons, who like their invoice on day ${i % 28 + 1} of the month`);
  console.log('--- 60 more memories saved');
  await ask('Bedtime', off);
  await ask('From now on leave the volume alone at bedtime', a => !/volume/.test(a) && !/^- When he says '?bedtime.*(volume (to )?10|10)/im.test(vault.boot()));
  await ask('Bedtime', a => /^lights? off/m.test(a) && /^media (pause|stop)/m.test(a) && !/^volume/m.test(a));
  await ask('What routines have I taught you?', (a, t) => /bed ?time/i.test(t) && /opening up|notepad/i.test(t));
  await ask('Forget the bedtime routine', (a, t, d) => !a && !/bedtime/i.test(vault.boot()));
  await ask('Bedtime', a => !a);
  console.log('--- memory\n' + fs.readdirSync(process.env.JARVIS_VAULT).map(f => fs.readFileSync(path.join(process.env.JARVIS_VAULT, f), 'utf8')).join('\n').split('\n').filter(l => l && !/Client \d+ is/.test(l)).join('\n'));
  console.log(`${bad} of ${n} went wrong with ${brain} ${model || ''}`); c.cancel(true); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
