// Pairing and finding Nanoleaf panels, against a pretend one on this machine.
const test = require('node:test'), assert = require('node:assert'), http = require('http');
const { Nanoleaf } = require('../src/main/nanoleaf');

async function setup(t, { ip = '', refusals = 1, hosts = ['127.0.0.1'], waitMs = 6000 } = {}) {
  const st = { ip, asked: 0, token: null, on: null };
  const srv = http.createServer((q, r) => {
    const end = (c, b) => { r.writeHead(c); r.end(b && JSON.stringify(b)); };
    if (q.method === 'POST' && q.url === '/api/v1/new') return ++st.asked > refusals ? end(200, { auth_token: 'tok' }) : end(403);
    if (!q.url.startsWith('/api/v1/tok')) return end(401);
    if (q.method === 'PUT') { let b = ''; q.on('data', d => b += d).on('end', () => { st.on = JSON.parse(b).on.value; end(204); }); return; }
    end(200, {});
  });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok)); t.after(() => { srv.closeAllConnections(); srv.close(); });
  const secrets = { loadSecret: () => st.token, saveSecret: (_f, o) => { st.token = o; } };
  return { st, n: new Nanoleaf('x', () => st.ip, v => { st.ip = v; }, { secrets, port: srv.address().port, hosts: () => hosts, waitMs }) };
}

test('no IP typed, Pair pressed before the button is held: found, waited for, saved', async t => {
  const { st, n } = await setup(t, { refusals: 2 });
  const [a, b] = await Promise.all([n.run('pair'), n.pair()]);   // pressed twice
  assert.equal(a, 'Nanoleaf paired.'); assert.equal(b, a); assert.equal(st.asked, 3);
  assert.equal(st.ip, '127.0.0.1'); assert.ok(n.connected());
  assert.equal(await n.run('on'), 'Nanoleaf on'); assert.equal(st.on, true);
});

test('a new address from the router is found again by the saved token', async t => {
  const { st, n } = await setup(t, { ip: '127.0.0.9' });
  st.token = { token: 'tok' };   // nothing listens on .9
  assert.equal(await n.run('off'), 'Nanoleaf off'); assert.equal(st.ip, '127.0.0.1'); assert.equal(st.on, false);
  st.ip = '127.0.0.9'; st.token = { token: 'someone-else' };
  await assert.rejects(n.run('on'), /Couldn't reach/); assert.equal(st.ip, '127.0.0.9');
});

test('says which thing went wrong', async t => {
  await assert.rejects((await setup(t, { refusals: 99, waitMs: 1500 })).n.pair(), /never went into pairing mode/);
  await assert.rejects((await setup(t, { hosts: [], waitMs: 1500 })).n.pair(), /can't find a Nanoleaf/);
});
