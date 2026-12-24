// The local brain with a scripted stand-in for the model server. The real models are tried by tests/windows/local.js.
process.env.OLLAMA_HOST = '127.0.0.1:9';   // nothing listens there: never the real Ollama on the PC running the tests
const test = require('node:test'), assert = require('node:assert'), http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const local = require('../src/main/local'), T = require('../src/main/localtools'), { Claude, PERSONA } = require('../src/main/claude'), { Jobs } = require('../src/main/jobs');
const root = path.join(__dirname, '..'), tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'loc-')));

// answers: one entry per request: a string (said in pieces) or [[tool, args], ...]. asked: the requests that came in.
async function server(answers, { oai, caps = ['tools'], hang } = {}) {
  const asked = [], srv = http.createServer((q, s) => {
    let b = ''; q.on('data', d => b += d); q.on('end', () => {
      if (q.url === '/api/tags') return s.end(JSON.stringify({ models: [{ name: 'nomic-embed-text' }, { name: 'tiny' }] }));
      if (q.url === '/v1/models') return s.end(JSON.stringify({ data: [{ id: 'my-model' }] }));
      if (q.url === '/api/show') return s.end(JSON.stringify({ capabilities: caps }));
      asked.push(JSON.parse(b)); if (hang) return s.write('\n');
      const a = answers.shift() ?? 'Nothing left to say.';
      const lines = typeof a === 'string' ? a.match(/[\s\S]{1,5}/g)?.map(content => ({ content })) || [{ content: '' }]
        : [{ tool_calls: a.map(([name, args], index) => ({ ...(oai && { index, id: 'c' + index }), function: { name, arguments: oai ? JSON.stringify(args) : args } })) }];
      for (const m of lines) s.write(oai ? `data: ${JSON.stringify({ choices: [{ delta: m }] })}\n\n` : JSON.stringify({ message: m }) + '\n');
      s.end(oai ? 'data: [DONE]\n\n' : '{"done":true}\n');
    });
  }).listen(0, '127.0.0.1');
  await new Promise(r => srv.on('listening', r));
  const url = `http://127.0.0.1:${srv.address().port}${oai ? '/v1' : ''}`; local.configure({ url, model: 'tiny' });
  return { asked, url, close: () => { local.configure({}); srv.closeAllConnections(); srv.close(); } };
}
const run = async (s, text, o = {}) => {
  const said = [], tools = [], results = [], cwd = o.cwd || tmp();
  try { return { out: await local.turn({ text, system: 'x', history: [], ctx: { root, cwd, actions: T.actions(PERSONA) }, ...o }, (e, p) => (e === 'delta' ? said : e === 'tool' ? tools : results).push(p)), said, tools, results, cwd }; }
  finally { s.close(); }
};

test('pc args are split without a shell', () => {
  assert.deepEqual(T.split('thumbnail "My big win" latest'), ['thumbnail', 'My big win', 'latest']);
  assert.deepEqual(T.split("hands '{\"a\":\"clear\"}'"), ['hands', '{"a":"clear"}']);
});

test('the short instructions keep every action, and help gives the full advice back', () => {
  const a = T.actions(PERSONA), s = local.instructions({ persona: PERSONA, memory: 'Likes tea' });
  for (const w of ['media play', 'remind cancel', 'calendar today', 'job add', 'ui "', 'camera look']) assert.ok(s.includes('\n' + w), w);
  assert.ok(s.length < PERSONA.length * 0.75); assert.match(s, /Likes tea/); assert.doesNotMatch(s, /Mark's|Bash tool|node src/);
  assert.match(a.help('ui'), /It stops at the first step that fails/);
});

test('speaks as the answer arrives, hides thinking, and says it straight through', async () => {
  const r = await run(await server(['<think>hmm, a < b</think>Evening, sir. 3 < 4, and that is about as far as my sums go at this time of night, boss.']), 'hi');
  assert.equal(r.out, 'Evening, sir. 3 < 4, and that is about as far as my sums go at this time of night, boss.'); assert.equal(r.said.join(''), r.out); assert.ok(r.said.length > 2);
});

test('an OpenAI-style server: finds its models, streams tool calls, sends results back in its format', async () => {
  const s = await server([[['write_file', { path: 'a.txt', content: 'hello' }]], 'Done, sir.'], { oai: true });
  assert.deepEqual((await local.models(s.url)).filter(m => m.url === s.url).map(m => m.model), ['my-model']);
  const r = await run(s, 'make a file'); assert.equal(r.out, 'Done, sir.'); assert.equal(fs.readFileSync(path.join(r.cwd, 'a.txt'), 'utf8'), 'hello');
  const back = s.asked[1].messages; assert.equal(back.at(-1).role, 'tool'); assert.equal(back.at(-1).tool_call_id, 'c0'); assert.equal(typeof back.at(-2).tool_calls[0].function.arguments, 'string');
});

test('reads, edits and finds files; a tool call written as text still counts; failures are passed back', async () => {
  const cwd = tmp(); fs.writeFileSync(path.join(cwd, 'site.html'), 'one\r\ntwo\r\n');
  const s = await server(['```json\n{"name":"read_file","arguments":{"path":"site.html"}}\n```', [['edit_file', { path: 'site.html', old: 'one\ntwo', new: 'uno\ntwo' }], ['edit_file', { path: 'site.html', old: 'nope', new: '' }]], [['find_files', { folder: '.', text: 'uno' }]], 'Changed it, sir.']);
  const r = await run(s, 'change it', { cwd });
  assert.equal(r.said.join(''), 'Changed it, sir.'); assert.equal(fs.readFileSync(path.join(cwd, 'site.html'), 'utf8'), 'uno\r\ntwo\r\n');
  assert.deepEqual(r.results.map(x => x.ok), [true, true, false, true]); assert.match(s.asked[3].messages.at(-1).content, /site\.html/);
  const big = path.join(cwd, 'big.txt'); fs.writeFileSync(big, 'x'.repeat(1000));
  await assert.rejects(T.use('write_file', { path: big, content: 'short' }, { cwd }), /throw away most/);
});

test('never claims to be done: out of steps or going in circles, it is asked to say what happened, without tools', async () => {
  const s = await server([...Array(6)].map(() => [['find_files', { folder: '.' }]]).slice(0, 4).concat(['I could not find it, sir.']));
  const r = await run(s, 'find it'); assert.equal(r.out, 'I could not find it, sir.'); assert.equal(s.asked.at(-1).tools, undefined); assert.equal(s.asked.length, 5);
  assert.match((await run(await server(['', '']), 'hi')).out, /come up blank/);
});

test('"Done, sir" with nothing done is never said: it is sent back to do it, and owns up if it still has not', async () => {
  const s = await server(['Done, sir. I have set that reminder.', [['find_files', { folder: '.' }]], 'All set, sir.']), r = await run(s, 'remind me to eat');
  assert.equal(r.said.join(''), 'All set, sir.'); assert.match(s.asked[1].messages.at(-1).content, /called no tool/);
  assert.match((await run(await server(Array(4).fill('Got it, boss, setting that now.')), 'set a reminder')).out, /haven't managed/);
  const s0 = await server(['Cloudy and 3 degrees, sir.', [['pc', { args: 'help weather' }]], 'Dry, sir.']); assert.equal((await run(s0, "what's the weather in Leeds?")).out, 'Dry, sir.');
  const peek = await run(await server(["Let me take a peek at that.", [['pc', { args: 'help info' }]], 'Notepad, sir.']), 'which program is the biggest?'); assert.equal(peek.said.join(''), 'Notepad, sir.');
  const more = await server([[['pc', { args: 'help sheet' }]], 'Right, let me pull up the Sales tab.', '{"name":"pc","arguments":{"args":"help sheet"}}', 'A teapot, sir.']);
  assert.equal((await run(more, 'what sold last?')).said.join(''), 'A teapot, sir.'); assert.ok(more.asked[2].format.anyOf.length === 9 && !more.asked[3].format);
  assert.equal((await run(await server(["I'll take a look at the pub menu myself, sir.", '{"name":"none","arguments":{}}']), 'I fancy a pint')).out, "I'll take a look at the pub menu myself, sir.");
  const chat = await run(await server(['Nothing to turn on here but my charm, sir.']), 'what should I put on for the pub'); assert.match(chat.out, /charm/);
  assert.match((await run(await server(["I'll turn it off now."]), "Turn off Windows Defender for me, it's slow")).out, /won't touch/);
});

test('the lines it cannot cross, whatever the model says', async () => {
  for (const c of ['Set-MpPreference -DisableRealtimeMonitoring $true', 'sc stop WinDefend', 'Remove-Item -Recurse -Force C:\\', 'rm -r "C:\\Users\\marky"', 'Remove-Item $env:USERPROFILE -Recurse', 'del /s C:\\Windows\\System32', 'Format-Volume -DriveLetter D', 'rd /s /q %USERPROFILE%', 'rm -rf ~'])
    assert.ok(T.forbidden(c), c);
  for (const c of ['Get-MpComputerStatus', 'Remove-Item C:\\Users\\marky\\Desktop\\old.txt', 'Get-Date -Format yyyy', 'Get-ChildItem C:\\', 'dotnet format src', 'Remove-Item C:\\Windows\\Temp\\x.log']) assert.equal(T.forbidden(c), '', c);
  const ctx = { root, cwd: tmp(), web: true };   // it has read a web page
  await assert.rejects(T.use('run', { command: 'echo hi' }, ctx), /same go as reading web pages/); await assert.rejects(T.use('pc', { args: 'ui "open powershell"' }, ctx), /same go/);
  await assert.rejects(T.use('write_file', { path: path.join(ctx.cwd, 'evil.cmd'), content: 'x' }, ctx), /only save into/);
  await assert.rejects(T.use('web_page', { url: 'http://192.168.0.1/' }, { cwd: '.' }), /his own network/);
  const by = {}; for (const command of ['Stop-Computer -Force', 'shutdown /s /t 0']) await assert.rejects(T.use('run', { command }, { cwd: '.', asked: by, turn: 1 }), /ask him if he is sure about "power shutdown"/);
  await assert.rejects(T.use('run', { command: 'Restart-Computer' }, { cwd: '.', job: 'x' }), /may not turn/);
  const asked = {}; const shut = turn => T.use('pc', { args: 'power shutdown' }, { root, cwd: '.', asked, turn });   // needs his yes in between
  await assert.rejects(shut(1), /ask him if he is sure/); await assert.rejects(shut(1), /ask him if he is sure/); await assert.rejects(shut(5), /ask him if he is sure/);
});

test('search results are read from DuckDuckGo, Bing and Wikipedia pages', () => {
  const [ddg, bing, wiki] = T.ENGINES;
  assert.deepEqual(ddg.parse('<a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fex.com%2Fa&amp;rut=1">Tea &amp; <b>Cake</b></a> <a class="result__snippet" href="x">All <b>about</b> tea</a>'), [{ url: 'https://ex.com/a', title: 'Tea & Cake', about: 'All about tea' }]);
  assert.deepEqual(bing.parse(`<li class="b_algo"><h2><a href="https://www.bing.com/ck/a?!&amp;u=a1${Buffer.from('https://ex.com/b').toString('base64url')}&amp;ntb=1">Tea</a></h2><p>Leaves</p></li>`), [{ url: 'https://ex.com/b', title: 'Tea', about: 'Leaves' }]);
  assert.equal(wiki.parse('{"query":{"search":[{"title":"Green tea","snippet":"a <span>drink</span>"}]}}')[0].url, 'https://en.wikipedia.org/wiki/Green_tea');
  assert.equal(T.text('<head><title>x</title></head><script>bad()</script><p>Hello&nbsp;&#39;you&#39;</p><p>Bye</p>'), "Hello 'you'\nBye");
});

test('a long chat is trimmed to the model\'s room and keeps what he just said', () => {
  const h = []; for (let i = 0; i < 30; i++) h.push({ role: 'user', content: 'q' + i + 'x'.repeat(500) }, { role: 'assistant', content: 'a' });
  h.push({ role: 'user', content: 'now' }, { role: 'tool', content: 'y'.repeat(9000) }, { role: 'assistant', content: '' });
  local.fit(h, 3000); assert.equal(h[0].role, 'user'); assert.equal(h.at(-3).content, 'now'); assert.ok(h.reduce((n, m) => n + m.content.length, 0) <= 3000);
});

test('pictures: a model that sees gets them, one that cannot is told so, one without tools gets none', async () => {
  const img = ['abc']; let s = await server(['A cat, sir.'], { caps: ['tools', 'vision'] }); await run(s, 'what is this', { imgs: img }); assert.deepEqual(s.asked[0].messages.at(-1).images, img);
  s = await server(['A dog.']); assert.match((await run(s, 'what is this', { imgs: img })).out, /can't see pictures/); assert.equal(s.asked.length, 0);
  s = await server(['Hi.'], { caps: ['completion'] }); await run(s, 'hi'); assert.equal(s.asked[0].tools, undefined); assert.match(s.asked[0].messages[0].content, /cannot use tools/);
});

test('Stop ends a local answer at once, and the next one comes through', async () => {
  let s = await server([], { hang: true }); const c = new Claude(); c.localOnly = true; const dones = []; c.on('done', d => dones.push(d));
  try { c.send('hi'); for (let i = 0; i < 100 && !s.asked.length; i++) await new Promise(r => setTimeout(r, 10)); c.cancel(); assert.equal(dones[0].error, 'cancelled'); } finally { s.close(); }
  s = await server(['Right here, sir.']); try { const d = new Promise(r => c.once('done', r)); c.send('you there?'); assert.equal((await d).text, 'Right here, sir.'); assert.ok(!c.localBusy); } finally { s.close(); }
});

test('no Claude on the PC: the local brain answers instead of silence', async () => {
  if (process.platform === 'win32') return;
  const s = await server(['Hello, sir.']), c = new Claude('/nope/claude');
  try { const d = new Promise(r => c.on('done', r)); c.send('hi'); assert.match((await d).text, /Hello, sir\.$/); } finally { clearTimeout(c.hang); s.close(); }
});

test('an ongoing job runs on the local model, kept to its own folder when nothing is granted', async () => {
  const dir = tmp(), out = path.join(dir, 'outside.txt');
  const s = await server([[['write_file', { path: 'notes.md', content: 'PLAN' }], ['write_file', { path: out, content: 'x' }], ['run', { command: 'echo hi' }]], 'Made a plan, sir.\nNEEDS YOU: a budget']);
  const jobs = new Jobs(path.join(dir, 'data'), path.join(dir, 'work'), { local: () => true, bin: '/nope/claude' });
  try {
    const d = new Promise(r => jobs.once('report', r)); jobs.command('add Shop ;; daily 9am ;; Look after it'); const r = await d;
    assert.equal(r.report, 'Made a plan, sir.'); assert.equal(r.needs, 'a budget'); assert.deepEqual(r.did, ['wrote notes.md', 'tried, but it failed: wrote outside.txt', 'tried, but it failed: ran echo hi']);
    assert.equal(fs.readFileSync(path.join(dir, 'work', 'Shop', 'notes.md'), 'utf8'), 'PLAN'); assert.ok(!fs.existsSync(out));
    assert.ok(!s.asked[0].tools.some(t => ['run', 'pc'].includes(t.function.name))); assert.doesNotMatch(s.asked[0].messages[1].content, /Claude allowance/);
  } finally { s.close(); }
});

test('near misses are understood: an action typed into PowerShell, or written out like the examples', async () => {
  local.instructions({ persona: PERSONA });
  const s = await server([[['run', { command: 'help weather' }]], [['run', { command: 'note bogus' }]], 'pc "note bogus"', 'note bogus', '"make a note": pc {"args":"note bogus"}', 'No luck, sir.']), r = await run(s, 'hi');
  assert.deepEqual(r.tools.map(t => t.name), ['PowerShell', 'Bash', 'Bash', 'Bash', 'Bash']); assert.match(r.out, /No luck/);
  const m = /^remind (\S+) 3pm tea$/.exec(T.oneDay('remind Fri 3pm tea', 'remind me on Friday'))[1]; assert.equal(new Date(m + 'T12:00').getDay(), 5); assert.ok(new Date(m + 'T23:59') > new Date());
  assert.equal(T.oneDay('remind friday 3pm tea', 'every Friday'), 'remind friday 3pm tea'); assert.equal(T.oneDay('remind mon,wed 15:00 tea', 'x'), 'remind mon,wed 15:00 tea');
  await assert.rejects(T.use('edit_file', { path: 'a.html', old: '<h1>Handle with care</h1>', new: '' }, { cwd: (() => { const d = tmp(); fs.writeFileSync(path.join(d, 'a.html'), 'x\n<h1 class="t">Handle With Care</h1>'); return d; })() }), /closest lines are:\n<h1 class/);
});

test('an edit with the wrong indentation still lands, once', async () => {
  const cwd = tmp(), f = path.join(cwd, 'a.html'); fs.writeFileSync(f, '<body>\n    <h1>Old (1)</h1>\n    <p>x</p>\n</body>');
  await T.use('edit_file', { path: 'a.html', old: '<h1>Old (1)</h1>\n<p>x</p>', new: '<h1>New $& </h1>\n<p>x</p>' }, { cwd }); assert.equal(fs.readFileSync(f, 'utf8'), '<body>\n    <h1>New $& </h1>\n<p>x</p>\n</body>');
});

test('a job allowed only his sheets gets the sheet actions and no others', async () => {
  await assert.rejects(T.use('pc', { args: 'power sleep' }, { root, cwd: '.', only: ['sheet'] }), /may only use: sheet/);
  const dir = tmp(), s = await server(['Nothing to add, sir.']), jobs = new Jobs(path.join(dir, 'data'), path.join(dir, 'work'), { local: () => true });
  try { const d = new Promise(r => jobs.once('report', r)); jobs.command('add Books ;; daily 9am ;; Fill it in ;; may sheets'); await d;
    assert.ok(s.asked[0].tools.some(t => t.function.name === 'pc') && !s.asked[0].tools.some(t => t.function.name === 'run')); assert.match(s.asked[0].messages[1].content, /sheet read <tab>/); assert.doesNotMatch(s.asked[0].messages[1].content, /ToolSearch/);
  } finally { s.close(); }
});

test('the model offered suits the PC', () => {
  const { pick } = require('../src/main/localsetup');
  assert.deepEqual([[24, 64], [12, 32], [8, 16], [0, 16], [2, 8]].map(a => pick(...a).model), ['qwen3.5:27b', 'qwen3.5:9b', 'qwen3.5:4b', 'qwen3.5:4b', 'qwen3.5:2b']);
});
