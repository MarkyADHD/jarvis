// Pictures on a local model: used when it can see, said plainly when it can't, never guessed. Stand-in servers, no real model.
process.env.OLLAMA_HOST = '127.0.0.1:9';   // nothing listens there: never the real Ollama on the PC running the tests
const test = require('node:test'), assert = require('node:assert'), http = require('node:http'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const local = require('../src/main/local'), PIC = '/9j/abc', SYS = 'You are Jarvis.\n\nHOW TO WORK. You can control this Windows PC with x';
async function serve(answer, run) {
  const got = [], srv = http.createServer((q, s) => { let b = ''; q.on('data', d => b += d); q.on('end', () => {
    const body = b ? JSON.parse(b) : null, r = answer(q.url, body); if (/chat/.test(q.url)) got.push(body);
    s.statusCode = r === undefined ? 404 : r.status || 200; s.end(JSON.stringify(r ?? {})); }); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  try { await run(`http://127.0.0.1:${srv.address().port}`, got); } finally { local.configure({}); srv.closeAllConnections(); srv.close(); }
}
const ask = (text, imgs, history = [], cwd = '.') => local.turn({ text, imgs, system: SYS, history, ctx: { root: cwd, cwd } });
const ollama = (can, reply = 'A tin of beans, sir.') => (u, b) => u === '/api/show' ? (can[b.model] ? { capabilities: can[b.model] } : undefined) : { message: typeof reply === 'function' ? reply(b) : { role: 'assistant', content: reply } };

test('Ollama: a model that can see gets the picture, and later turns are not weighed down by it', () =>
  serve(ollama({ 'eye:1': ['completion', 'vision'] }), async (url, got) => {
    local.configure({ url, model: 'eye:1' }); const h = [];
    assert.equal(await ask("what's this?", [PIC], h), 'A tin of beans, sir.');
    assert.deepEqual(got[0].messages.at(-1).images, [PIC]); assert.ok(!got[0].tools && !/control this Windows PC/.test(got[0].messages[0].content));
    await ask('thanks', [], h); assert.ok(!JSON.stringify(got[1]).includes(PIC)); assert.match(JSON.stringify(got[1]), /showed you a picture here/);
  }));
test('Ollama: a text-only model never gets asked about a picture; an installed vision model steps in', async () => {
  await serve(ollama({ 'text:1': ['completion', 'tools'] }), async (url, got) => {
    local.configure({ url, model: 'text:1' });
    assert.match(await ask("what's this?", [PIC]), /can't see pictures.*ollama pull/s); assert.equal(got.length, 0);
  });
  await serve(ollama({ 'text:1': ['completion'], 'qwen2.5vl:7b': ['vision'] }), async (url, got) => {
    local.configure({ url, model: 'text:1' }); await ask("what's this?", [PIC]); assert.equal(got[0].model, 'qwen2.5vl:7b');
  });
});
test('LM Studio and llama.cpp say whether a model can see', async () => {
  const chat = { choices: [{ message: { content: 'Beans.' } }] };
  const lm = type => u => u === '/api/v0/models' ? { data: [{ id: 'm', type }] } : u === '/v1/chat/completions' ? chat : undefined;
  const lcpp = vision => u => u === '/props' ? { modalities: { vision } } : u === '/v1/chat/completions' ? chat : undefined;
  for (const [srv, can] of [[lm('vlm'), 1], [lm('llm'), 0], [lcpp(true), 1], [lcpp(false), 0]]) await serve(srv, async (url, got) => {
    local.configure({ url: url + '/v1', model: 'm' }); const r = await ask("what's this?", [PIC]);
    if (can) { assert.equal(r, 'Beans.'); assert.match(JSON.stringify(got[0]), /data:image\/jpeg/); } else { assert.match(r, /can't see pictures.*Settings/s); assert.equal(got.length, 0); }
  });
});
test('any other server: one test picture tells a model that sees from one that makes things up', async () => {
  for (const [first, can] of [['Yellow, purple.', 1], ['Blue and white.', 0], [null, 0]]) await serve(u => u === '/v1/chat/completions' ? (first === null ? { status: 500 } : { choices: [{ message: { content: first } }] }) : undefined, async (url, got) => {
    local.configure({ url: url + '/v1', model: 'm' });
    const a = await ask("what's this?", [PIC]), b = await ask('and this?', [PIC]);
    if (can) assert.equal(got.length, 3); else { assert.equal(got.length, first ? 1 : 2); assert.match(a, /can't see/); assert.match(b, /can't see/); }
  });
});
test('when the model itself asks to look, the picture is shown to it', async () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'eyes-')); fs.mkdirSync(path.join(cwd, 'src', 'tools'), { recursive: true }); fs.mkdirSync(path.join(cwd, 'temp_screenshots'));
  fs.writeFileSync(path.join(cwd, 'src', 'tools', 'pc.js'), "console.log('camera is on. Picture saved: temp_screenshots/jarvis_camera.jpg (use the Read tool on it to look)')");
  fs.writeFileSync(path.join(cwd, 'temp_screenshots', 'jarvis_camera.jpg'), Buffer.from('ffd8ff', 'hex'));
  const reply = b => !b ? '' : !b.messages.at(-1).images ? { role: 'assistant', content: '', tool_calls: [{ function: { name: 'pc', arguments: { args: 'camera look' } } }] } : { role: 'assistant', content: 'You look tired, sir.' };
  await serve(ollama({ 'eye:1': ['vision', 'tools'] }, reply), async (url, got) => {
    local.configure({ url, model: 'eye:1' }); assert.equal(await ask('how do I seem', [], [], cwd), 'You look tired, sir.'); assert.deepEqual(got[1].messages.at(-1).images, ['/9j/']);
  });
  await serve(ollama({ 'text:1': ['tools'] }, reply), async (url, got) => {
    local.configure({ url, model: 'text:1' }); assert.match(await ask('how do I seem', [], [], cwd), /can't see pictures/); assert.equal(got.length, 1);
  });
});
