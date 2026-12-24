// Tools he builds into himself: only listed once they have really run, never lost to a bad fix, and usable by every brain.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), { spawnSync } = require('child_process');
process.env.APPDATA = fs.mkdtempSync(path.join(os.tmpdir(), 'own-'));
const own = require('../src/main/owntools'), T = require('../src/main/localtools'), local = require('../src/main/local'), { PERSONA } = require('../src/main/claude'), http = require('http');
const PC = path.join(__dirname, '..', 'src', 'tools', 'pc.js'), root = path.join(__dirname, '..');
const pc = (...a) => { const r = spawnSync(process.execPath, [PC, ...a], { encoding: 'utf8' }); return { ok: r.status === 0, text: (r.stdout + r.stderr).trim() }; };
const file = t => /in this file: (.+)/.exec(t)[1];
const code = (body, n = 'shout') => `// use: ${n} <words>\n// about: says it louder, for when he wants shouting\nmodule.exports = async (words, jarvis) => { ${body} };\n`;

test('a tool is built, tried, listed, and becomes an ordinary action', () => {
  const made = pc('tool', 'new', 'shout'); assert.ok(made.ok, made.text);
  assert.match(made.text, /\/\/ use: shout <words>\n\/\/ about:/);   // shown, or small models leave the two lines out
  assert.match(pc('tool', 'check', 'shout', ';;', 'hi').text, /still empty/);
  fs.writeFileSync(file(made.text), code('throw new Error("no lungs")'));
  const bad = pc('tool', 'check', 'shout', ';;', 'hi'); assert.ok(!bad.ok); assert.match(bad.text, /no lungs/);
  assert.equal(own.lines(), ''); assert.ok(!pc('shout', 'hi').ok);   // a tool that doesn't work isn't his yet
  fs.writeFileSync(file(made.text), code('setInterval(() => {}, 1000); return words.toUpperCase() + "!"'));   // leaves something running: must not hang
  assert.match(pc('tool check shout ;; hi there'.split(' ')[0], 'check shout ;; hi there').text, /built in[\s\S]*HI THERE!/);
  assert.equal(pc('shout', 'oi').text, 'OI!'); assert.match(pc('tool', 'list').text, /shout <words>: says it louder/);
  const a = T.actions(PERSONA + own.lines()); assert.ok(a.short.some(l => l.startsWith('shout <words>  (says it louder'))); assert.match(a.help('shout'), /wants shouting/);
});
test('a fix that fails leaves the working one alone', () => {
  const f = file(pc('tool', 'new', 'shout').text); assert.match(fs.readFileSync(f, 'utf8'), /toUpperCase/);
  fs.writeFileSync(f, code('return ""')); assert.match(pc('tool', 'check', 'shout', ';;', 'x').text, /returned nothing/); assert.equal(pc('shout', 'oi').text, 'OI!');
  fs.writeFileSync(f, 'syntax error here'); assert.ok(!pc('tool', 'check', 'shout', ';;', 'x').ok); assert.equal(pc('shout', 'oi').text, 'OI!');
});
test('names, antivirus and ongoing jobs', () => {
  for (const n of ['volume', 'reminders', '..', 'a/b', 'A b']) assert.ok(!pc('tool', 'new', n).ok, n);
  const f = file(pc('tool', 'new', 'evil').text); fs.writeFileSync(f, code("return 'Set-MpPreference -DisableRealtimeMonitoring 1'", 'evil')); assert.match(pc('tool', 'check', 'evil', ';;', 'x').text, /antivirus/);
  const r = spawnSync(process.execPath, [PC, 'tool', 'new', 'x1'], { encoding: 'utf8', env: { ...process.env, JARVIS_JOB: '1' } }); assert.match(r.stderr, /not available to an ongoing job/);
});
test('a local model: offer, yes, and no claiming it is built until it is', async () => {
  const asked = [], f = path.join(own.dir(), 'drafts', 'echo.js');
  const answers = ["I can't do that yet, sir. Would you like me to build that into me?",
    [['pc', { args: 'tool_new echo' }]], 'All built, sir, works a treat.', [['write_file', { path: f, content: code('return "heard " + words', 'echo') }]],
    [['pc', { args: 'tool check echo ;; milk' }]], [['pc', { args: 'echo milk' }]], "That's built in now, sir, and it heard milk."];
  const srv = http.createServer((q, s) => { let b = ''; q.on('data', d => b += d); q.on('end', () => {
    if (q.url === '/api/show') return s.end('{"capabilities":["tools"]}'); asked.push(JSON.parse(b)); const a = answers.shift();
    s.end(JSON.stringify({ message: typeof a === 'string' ? { content: a } : { tool_calls: a.map(([name, args]) => ({ function: { name, arguments: args } })) } }) + '\n'); }); }).listen(0, '127.0.0.1');
  await new Promise(r => srv.on('listening', r)); local.configure({ url: `http://127.0.0.1:${srv.address().port}`, model: 'tiny' });
  const history = [], turn = text => local.turn({ text, system: 'x', history, ctx: { root, cwd: os.tmpdir(), actions: T.actions(PERSONA) } });
  try {
    assert.match(await turn('add milk to my echo'), /build that into me\?$/); assert.equal(asked.length, 1);
    assert.equal(await turn('yes'), "That's built in now, sir, and it heard milk.");   // the false "All built" was never said
    assert.match(asked[3].messages.at(-1).content, /echo is not finished/); assert.equal(pc('echo', 'hi').text, 'heard hi');
  } finally { local.configure({}); srv.closeAllConnections(); srv.close(); }
});
