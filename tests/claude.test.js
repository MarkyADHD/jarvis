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
