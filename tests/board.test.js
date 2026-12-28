const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { start } = require('../barehands/server');
const raw = (port, url, headers = {}, method = 'GET') => new Promise(ok => http.request({ port, host: '127.0.0.1', path: url, headers, method }, r => { let b = ''; r.on('data', d => b += d); r.on('end', () => ok([r.statusCode, b])); }).end());

test('the board server hands out notes and props, and nothing else', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'board-')), notes = path.join(dir, 'notes'), media = path.join(dir, 'media');
  for (const d of [path.join(notes, 'Sub'), path.join(notes, 'Empty'), path.join(media, 'fx'), path.join(media, 'holo')]) fs.mkdirSync(d, { recursive: true });
  const put = (f, s) => fs.writeFileSync(path.join(dir, f), s);
  put('secret.md', 'no'); put('notes/One.md', 'first'); put('notes/CLAUDE.md', 'x'); put('notes/Sub/Two.md', 'zwei'); put('media/fx/Fire.png', 'png'); put('media/holo/README.md', 'x');
  const srv = start({ name: 'J', port: 0, orbs: [{ title: 'Mine', path: notes, kind: 'notes' }, { title: 'Props', path: media, kind: 'media' }] }); t.after(() => { srv.close(); srv.closeAllConnections(); });
  await new Promise(r => srv.on('listening', r)); const port = srv.address().port, base = `http://127.0.0.1:${port}`, get = async u => { const r = await fetch(base + u); return r.ok ? r.text() : r.status; }, json = async u => JSON.parse(await get(u));
  const post = (u, b) => fetch(base + u, { method: 'POST', body: JSON.stringify(b) });
  assert.deepEqual((await json('/config')).orbs, [{ title: 'Mine', kind: 'notes' }, { title: 'Props', kind: 'media' }]);
  const tr = await json('/tree?orb=0'); assert.equal(tr.name, 'Mine'); assert.deepEqual(tr.notes, [{ title: 'One', file: '0/One.md' }]); assert.deepEqual(tr.dirs.map(d => d.notes[0].file), ['0/Sub/Two.md']);
  assert.equal(await get('/note?f=' + encodeURIComponent('0/Sub/Two.md')), 'zwei');
  for (const f of ['0/../secret.md', '0/..\\secret.md', '1/One.md', '0/nope.md', path.join(dir, 'secret.md')]) assert.equal(await get('/note?f=' + encodeURIComponent(f)), 404, f);
  const pr = await json('/props'); assert.deepEqual(pr.dirs.map(d => [d.name, d.items]), [['fx', ['fx/Fire.png']], ['holo', []]]);
  assert.equal(await get('/media/fx/Fire.png'), 'png'); assert.match(await get('/stage.html'), /BAREHANDS/);
  for (const u of ['/media/..%2fsecret.md', '/..%2fpackage.json', '/media/', '/']) assert.equal((await raw(port, u))[0], 404, u);
  assert.equal((await post('/cmd', { a: 'format' })).status, 400); assert.equal((await post('/cmd', { a: 'add_img', src: '../secret.md' })).status, 400);
  assert.equal((await post('/cmd', { a: 'add_img', src: 'wrong/fire.png' })).status, 204);
  assert.deepEqual(await (await post('/state', { items: [1] })).json(), [{ a: 'add_img', src: '/media/fx/Fire.png' }]); assert.deepEqual(await json('/state'), { items: [1] });
  assert.equal((await raw(port, '/config', { host: 'evil.example' }))[0], 403); assert.equal((await raw(port, '/cmd', { origin: 'https://evil.example' }, 'POST'))[0], 403);
});
