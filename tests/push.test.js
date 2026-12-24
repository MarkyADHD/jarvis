// Phone buzz: what is sent can be read by that phone and nobody else, and only real push services are ever posted to.
const test = require('node:test'), assert = require('node:assert'), crypto = require('crypto');
const { Push, valid } = require('../src/main/push');
const phone = () => { const e = crypto.createECDH('prime256v1'); e.generateKeys(); const auth = crypto.randomBytes(16); return { e, auth, sub: { endpoint: 'https://web.push.apple.com/abc', keys: { p256dh: e.getPublicKey('base64url'), auth: auth.toString('base64url') } } }; };
function open(buf, { e, auth }) {   // what the phone's browser does (RFC 8291)
  const salt = buf.subarray(0, 16), pub = buf.subarray(21, 86), h = (k, s, i, n) => Buffer.from(crypto.hkdfSync('sha256', k, s, i, n));
  const ikm = h(e.computeSecret(pub), auth, Buffer.concat([Buffer.from('WebPush: info\0'), e.getPublicKey(), pub]), 32);
  const d = crypto.createDecipheriv('aes-128-gcm', h(ikm, salt, 'Content-Encoding: aes128gcm\0', 16), h(ikm, salt, 'Content-Encoding: nonce\0', 12)); d.setAuthTag(buf.subarray(-16));
  const t = Buffer.concat([d.update(buf.subarray(86, -16)), d.final()]); assert.equal(t.at(-1), 2); return JSON.parse(t.subarray(0, -1));
}
test('a phone is added, gets a test buzz it can read, and is signed for', async () => {
  let kept, got; const p = phone(), push = new Push(() => kept, s => { kept = JSON.parse(JSON.stringify(s)); }, { fetch: async (url, o) => { got = { url, ...o }; return { ok: true }; } });
  await push.add(p.sub); assert.match(open(got.body, p).body, /hooked up/);
  const [, t, k] = /^vapid t=(.+), k=(.+)$/.exec(got.headers.authorization), [h, c, s] = t.split('.'), raw = Buffer.from(k, 'base64url');
  const pub = crypto.createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') } });
  assert.ok(crypto.verify('sha256', Buffer.from(h + '.' + c), { key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')));
  assert.equal(JSON.parse(Buffer.from(c, 'base64url')).aud, 'https://web.push.apple.com');
  assert.equal(new Push(() => kept, () => {}).key(), k, 'same key after a restart');
});
test('a phone that is gone is forgotten; other faults keep it', async () => {
  let status = 500; const push = new Push(() => null, () => {}, { fetch: async () => ({ ok: status === 201, status, text: async () => '' }) });
  await assert.rejects(push.add(phone().sub)); assert.equal(await push.send('a', 'b'), false); assert.ok(push.on);
  status = 201; assert.equal(await push.send('a', 'b'), true); status = 410; await push.send('a', 'b'); assert.ok(!push.on);
});
test('only real push services', () => {
  const { sub } = phone(), at = endpoint => valid({ ...sub, endpoint });
  for (const u of ['https://fcm.googleapis.com/fcm/send/x', 'https://updates.push.services.mozilla.com/wpush/v2/x']) assert.ok(at(u), u);
  for (const u of ['http://fcm.googleapis.com/x', 'https://127.0.0.1/x', 'https://evilpush.apple.com.example/x', 'https://notpush.apple.com/', 'https://web.push.apple.com:8443/x', '']) assert.ok(!at(u), u);
  assert.ok(!valid({ ...sub, keys: {} }) && !valid(null));
});
