const test = require('node:test'), assert = require('node:assert');
const phone = require('../src/main/phone');

test('only Tailscale (or tailscale serve) gets in', () => {
  for (const ip of ['100.100.1.1', '100.64.0.1', 'fd7a:115c:a1e0::1', '::ffff:100.90.2.2']) assert.ok(phone.allowed(ip), ip);
  assert.ok(phone.allowed('127.0.0.1', { 'tailscale-user-login': 'me' }));
  for (const ip of ['127.0.0.1', '192.168.0.9', '10.0.0.2', '8.8.8.8', '100.63.0.1', '100.128.0.1', '']) assert.ok(!phone.allowed(ip), ip);
});

test('serves the HUD with the shim, proxies calls, streams events', async () => {
  const { srv, broadcast } = phone.start({ port: 0, call: async (ch, args) => ({ ch, args }) });
  await new Promise(r => srv.once('listening', r));
  const base = `http://127.0.0.1:${srv.address().port}`, h = { 'tailscale-user-login': 'me', 'content-type': 'application/json' };
  assert.equal((await fetch(base + '/')).status, 403);   // loopback without the serve header
  assert.match(await (await fetch(base + '/', { headers: h })).text(), /remote\.js.*hud\.js/s);
  assert.equal((await fetch(base + '/..%2Fmain%2Fmain.js', { headers: h })).status, 404);
  const r = await fetch(base + '/api', { method: 'POST', headers: h, body: JSON.stringify({ ch: 'send', args: ['hi'] }) });
  assert.deepEqual(await r.json(), { ch: 'send', args: ['hi'] });
  const s = phone.start({ port: 0, call: async () => 'data:image/png;base64,x' }).srv; await new Promise(r => s.once('listening', r));   // an answer that is only text
  assert.equal(await (await fetch(`http://127.0.0.1:${s.address().port}/api`, { method: 'POST', headers: h, body: '{"ch":"picture"}' })).json(), 'data:image/png;base64,x'); s.closeAllConnections(); s.close();
  const ev = await fetch(base + '/events', { headers: h }), rd = ev.body.getReader();
  await rd.read(); broadcast('delta', 'yo');
  assert.deepEqual(JSON.parse(new TextDecoder().decode((await rd.read()).value)), { ch: 'delta', a: 'yo' });
  await rd.cancel(); srv.closeAllConnections(); srv.close();
});

test('/ask gives a spoken answer, and no website can use it', async () => {
  let buf = Buffer.from('RIFFxxxx'); const { srv } = phone.start({ port: 0, ask: async text => ({ text: 'heard ' + text, buf }) });
  await new Promise(r => srv.once('listening', r));
  const ask = (body, type = 'application/json', who = { 'tailscale-user-login': 'me' }) => fetch(`http://127.0.0.1:${srv.address().port}/ask`, { method: 'POST', headers: { ...who, 'content-type': type }, body });
  let r = await ask('{"text":" hi "}'); assert.equal(r.headers.get('content-type'), 'audio/wav'); assert.equal(await r.text(), 'RIFFxxxx');
  buf = null; r = await ask('{"text":" hi "}'); assert.equal(await r.text(), 'heard hi');   // no voice on this PC
  assert.equal((await ask('{"text":"hi"}', 'text/plain')).status, 415);
  assert.equal((await ask('{"text":" "}')).status, 400);
  assert.equal((await ask('{"text":"hi"}', 'application/json', {})).status, 403);
  srv.closeAllConnections(); srv.close();
});
