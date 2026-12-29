// Mocked: parses a canned stream-json transcript (not a live Claude test).
const test = require('node:test'), assert = require('node:assert');
const { Claude } = require('../src/main/claude');

test('stream-json deltas and result are emitted', () => {
  const c = new Claude(); let text = '', done;
  c.on('delta', t => text += t); c.on('done', r => done = r);
  c.handle('{"type":"system","session_id":"abc"}');
  c.handle('{"type":"stream_event","event":{"delta":{"type":"text_delta","text":"Yes, "}}}');
  c.handle('{"type":"stream_event","event":{"delta":{"type":"text_delta","text":"sir."}}}');
  c.handle('{"type":"result","result":"Yes, sir.","is_error":false}');
  assert.equal(text, 'Yes, sir.'); assert.equal(done.error, null); assert.equal(c.sessionId, 'abc');
});

test('Claude failing before any text hands the turn to the local brain', () => {
  const c = new Claude(); let used, done;
  c.local = t => used = t; c.on('done', r => done = r);
  c.last = { text: 'pause music', imgs: [] };
  c.handle('{"type":"result","result":"Invalid API key","is_error":true}');
  assert.equal(used, 'pause music'); assert.equal(done, undefined); assert.ok(c.localUntil > Date.now());
  const d = new Claude(); d.local = () => assert.fail('no fallback after text'); d.on('done', r => done = r);
  d.last = { text: 'x' }; d.streamed = true;
  d.handle('{"type":"result","result":"boom","is_error":true}');
  assert.equal(done.error, 'boom');
});

test('someone new who has not picked a brain is asked to, and neither brain is used', async () => {
  const c = new Claude('/nope/claude'); c.unpicked = true; c.local = c.start = () => assert.fail('a brain was used');
  const done = new Promise(r => c.on('done', r)); c.send('hi'); assert.match((await done).text, /Pick Claude or the free one/); c.cancel();
});

test('background jobs are reported while running and cleared when done', () => {
  const c = new Claude(), seen = [];
  c.on('tasks', t => seen.push(t));
  c.handle('{"type":"system","subtype":"background_tasks_changed","tasks":[{"task_id":"b1","description":"Exporting the 3D model"}]}');
  c.handle('{"type":"system","subtype":"background_tasks_changed","tasks":[]}');
  assert.deepEqual(seen, [['Exporting the 3D model'], []]);
});

test('Stop with nothing running keeps the warm process; a sign-in failure says so and retries soon', () => {
  const c = new Claude(); let killed = 0;
  c.proc = { pid: 0, get stdin() { killed++; return null; } };   // any touch of the process would show up here
  c.cancel(); assert.ok(c.proc, 'idle process survives Stop/Esc');
  assert.equal(killed, 0);
  const d = new Claude(); let said;
  d.local = (_t, _i, announce) => said = announce; d.last = { text: 'hi', imgs: [] };
  d.handle('{"type":"result","result":"Failed to authenticate: OAuth session expired and could not be refreshed","is_error":true}');
  assert.match(said, /sign-in has expired/); assert.ok(d.localUntil - Date.now() <= 300e3);
});

test('a saved API key never reaches Claude, so his sign-in is always used', async () => {
  const fs = require('fs'), os = require('os'), path = require('path');
  if (process.platform === 'win32') return;   // the stand-in "claude" below is a shell script
  const bin = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jv-')), 'claude');
  fs.writeFileSync(bin, '#!/bin/sh\nread line\necho "{\\"type\\":\\"result\\",\\"result\\":\\"key:$ANTHROPIC_API_KEY\\"}"\n', { mode: 0o755 });
  process.env.ANTHROPIC_API_KEY = 'old';
  try {
    const c = new Claude(bin), done = new Promise(r => c.on('done', r)); c.send('hi');
    assert.equal((await done).text, 'key:'); c.cancel(true);
  } finally { delete process.env.ANTHROPIC_API_KEY; }
});

test('cutting him off drops the rest of that answer, keeps the process, and the next answer comes through', () => {
  const c = new Claude(), wrote = []; let text = '', dones = [];
  c.on('delta', t => text += t); c.on('done', r => dones.push(r));
  c.proc = { pid: 0, stdin: { write: s => wrote.push(JSON.parse(s)) } };
  const says = t => c.handle(JSON.stringify({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: t } } }));
  c.send('tell me a story'); says('Once '); c.interrupt(); assert.equal(dones[0].cut, true);
  c.send('no, a joke'); says('upon a time'); c.handle('{"type":"result","subtype":"error_during_execution","is_error":true}');
  says('Knock knock.'); c.handle('{"type":"result","result":"Knock knock.","is_error":false}');
  assert.equal(text, 'Once Knock knock.'); assert.equal(dones.length, 2); assert.equal(dones[1].error, null);
  assert.deepEqual(wrote.map(w => w.type), ['user', 'control_request', 'user']); assert.ok(c.proc);
  c.interrupt(); assert.equal(wrote.length, 3, 'nothing running, nothing to interrupt'); clearTimeout(c.deaf); clearTimeout(c.hang);
});

test('a local model can be cut off too: the old answer never lands, and the next one hears both messages', async () => {
  const http = require('http'), local = require('../src/main/local'), asked = [], systems = [], open = [];
  const srv = http.createServer((q, s) => { let b = ''; q.on('data', d => b += d); q.on('end', () => { const [sys, ...rest] = JSON.parse(b).messages; systems.push(sys.content.slice(-900)); asked.push(rest); open.push(t => s.end(JSON.stringify({ choices: [{ message: typeof t === 'string' ? { content: t } : t }] }))); }); }).listen(0);
  const c = new Claude(), dones = []; c.localOnly = true; c.cwd = require('os').tmpdir(); c.on('done', r => dones.push(r));
  const until = async f => { for (let i = 0; i < 300 && !f(); i++) await new Promise(r => setTimeout(r, 10)); assert.ok(f()); };
  try {
    local.configure({ url: `http://127.0.0.1:${srv.address().port}/v1`, model: 'm' });
    c.send('what is the weather'); await until(() => open.length === 1);
    c.interrupt(); assert.equal(dones[0].cut, true); assert.equal(c.localBusy, false);
    c.send('in Leeds'); await until(() => open.length === 2); open[0]('Too late.'); open[1]('[Live conversation] Raining, sir.');
    await until(() => dones.length === 2); assert.equal(dones[1].text, 'Raining, sir.');
    assert.equal(asked[1].length, 1); assert.match(asked[1][0].content, /^what is the weather\nin Leeds\n\n\(It is now \w+day/);
    // Talking on while a command runs: it is finished and answered first, then the new words.
    c.send('one'); c.send('two'); await until(() => open.length === 3); open[2]({ content: '', tool_calls: [{ id: 'a', function: { name: 'pc', arguments: '{"args":"nope"}' } }] });
    await until(() => open.length === 4); open[3]('First.'); await until(() => open.length === 5); assert.match(asked[4].at(-1).content, /^two\n/); assert.equal(c.localBusy, true);
    open[4]('quiet'); await until(() => dones.length === 4); assert.deepEqual(dones.slice(2).map(d => d.text), ['First.', '[quiet]']); assert.equal(c.localBusy, false);
    // Stopped with a command half done: nothing half-finished stays in the history.
    c.send('three'); await until(() => open.length === 6); c.cancel(); await new Promise(r => setTimeout(r, 50));
    assert.equal(dones[4].error, 'cancelled'); assert.equal(c.localHistory.at(-1).content, 'three');
    // A command written out as JSON is run, never read out. It also knows the time without asking.
    c.send('[Live conversation]\nfour'); await until(() => open.length === 7); open[6]('{"name": "media", "parameters": {"args": "nope"}}');
    await until(() => open.length === 8); assert.equal(asked[7].at(-2).tool_calls[0].function.arguments, '{"args":"media nope"}');
    open[7]('Done.'); await until(() => dones.length === 6); assert.equal(dones[5].text, 'Done.');
    assert.match(systems[7], /like mates/); assert.doesNotMatch(systems[0], /like mates/);
  } finally { local.configure({}); srv.closeAllConnections(); srv.close(); }
});

test('a Claude that is slow to start is not mistaken for no Claude', { skip: process.platform === 'win32' }, async () => {
  const fs = require('fs'), f = require('path').join(fs.mkdtempSync(require('path').join(require('os').tmpdir(), 'slow-')), 'claude');
  fs.writeFileSync(f, '#!/bin/sh\nexec sleep 5\n', { mode: 0o755 });
  assert.equal((await new Claude(f).statusAsync(200)).missing, false);
  assert.equal((await new Claude(f + '-none').statusAsync(200)).missing, true);
});

test('Claude Code installed with winget is found, and the native one wins over it', () => {
  const fs = require('fs'), path = require('path'), { resolveBin } = require('../src/main/claude');
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'winget-')), keep = { p: Object.getOwnPropertyDescriptor(process, 'platform'), l: process.env.LOCALAPPDATA, u: process.env.USERPROFILE, a: process.env.APPDATA };
  const put = (...p) => { const f = path.join(dir, ...p); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, ''); return f; };
  try {
    Object.defineProperty(process, 'platform', { value: 'win32' }); process.env.LOCALAPPDATA = process.env.USERPROFILE = process.env.APPDATA = dir;
    assert.deepEqual(resolveBin('claude'), { bin: 'claude', shell: true });
    const w = put('Microsoft', 'WinGet', 'Packages', 'Anthropic.ClaudeCode_Microsoft.Winget.Source_8wekyb3d8bbwe', 'claude.exe');
    assert.deepEqual(resolveBin('claude'), { bin: w, shell: false });
    const n = put('.local', 'bin', 'claude.exe'); assert.equal(resolveBin('claude').bin, n);
  } finally {
    Object.defineProperty(process, 'platform', keep.p);
    for (const [k, v] of [['LOCALAPPDATA', keep.l], ['USERPROFILE', keep.u], ['APPDATA', keep.a]]) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
});
