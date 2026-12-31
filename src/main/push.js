// Buzzes his phone, even with the phone page closed: Web Push (RFC 8030, 8291, 8292), free, no account or app.
// The message is encrypted on this PC for that one phone; Apple, Google or Mozilla only carry it.
const crypto = require('crypto');
const b64 = b => Buffer.from(b).toString('base64url'), un = s => Buffer.from(String(s), 'base64url');
// Only the real push services: a subscription is an address this PC will post to.
const HOSTS = /^(fcm\.googleapis\.com|([\w-]+\.)*push\.apple\.com|([\w-]+\.)*push\.services\.mozilla\.com|([\w-]+\.)*notify\.windows\.com)$/;
const valid = s => { try { const u = new URL(s.endpoint); return u.protocol === 'https:' && !u.port && HOSTS.test(u.hostname) && un(s.keys.p256dh).length === 65 && un(s.keys.auth).length === 16; } catch { return false; } };

function encrypt(text, { p256dh, auth }) {
  const me = crypto.createECDH('prime256v1'), pub = me.generateKeys(), theirs = un(p256dh), salt = crypto.randomBytes(16);
  const hkdf = (ikm, slt, info, n) => Buffer.from(crypto.hkdfSync('sha256', ikm, slt, info, n));
  const ikm = hkdf(me.computeSecret(theirs), un(auth), Buffer.concat([Buffer.from('WebPush: info\0'), theirs, pub]), 32);
  const c = crypto.createCipheriv('aes-128-gcm', hkdf(ikm, salt, 'Content-Encoding: aes128gcm\0', 16), hkdf(ikm, salt, 'Content-Encoding: nonce\0', 12));
  const size = Buffer.alloc(4); size.writeUInt32BE(4096);
  return Buffer.concat([salt, size, Buffer.from([65]), pub, c.update(text), c.update(Buffer.from([2])), c.final(), c.getAuthTag()]);
}

class Push {
  // load()/save(obj): where the key pair and the phones are kept (encrypted by main.js).
  constructor(load, save, { fetch: f = fetch, log = () => {} } = {}) { this.save_ = save; this.fetch = f; this.log = log; this.s = load() || { subs: [] }; this.jwts = new Map(); }
  save() { this.save_(this.s); }
  get on() { return this.s.subs.length > 0; }
  key() {
    if (!this.s.jwk) { this.s.jwk = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' }); this.save(); }
    return b64(Buffer.concat([Buffer.from([4]), un(this.s.jwk.x), un(this.s.jwk.y)]));
  }
  async add(sub) {
    if (!valid(sub)) throw new Error('that phone gave an address I don\'t know');
    const s = { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } };
    this.s.subs = [...this.s.subs.filter(x => x.endpoint !== s.endpoint), s].slice(-10); this.save();
    await this._send(s, require('./name').name, 'This phone is hooked up, sir. I\'ll buzz you here.');
  }
  remove(endpoint) { this.s.subs = this.s.subs.filter(x => x.endpoint !== endpoint); this.save(); }
  auth(origin) {
    let j = this.jwts.get(origin);
    if (!j || j.until < Date.now()) {   // kept for hours: Apple refuses a new one more than once an hour
      const head = b64('{"typ":"JWT","alg":"ES256"}') + '.' + b64(JSON.stringify({ aud: origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'https://github.com/MarkyADHD/jarvis' }));
      const sig = crypto.sign('sha256', Buffer.from(head), { key: crypto.createPrivateKey({ key: this.s.jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' });
      this.jwts.set(origin, j = { t: head + '.' + b64(sig), until: Date.now() + 10 * 3600e3 });
    }
    return `vapid t=${j.t}, k=${this.key()}`;
  }
  async _send(s, title, body) {
    const text = JSON.stringify({ title: String(title).slice(0, 100), body: String(body).slice(0, 500) }), authorization = (this.key(), this.auth(new URL(s.endpoint).origin));
    const r = await this.fetch(s.endpoint, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20000), headers: { ttl: '3600', urgency: 'high', 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', authorization }, body: encrypt(text, s.keys) });
    if (r.ok) return;
    if (r.status === 404 || r.status === 410) this.remove(s.endpoint);   // he turned it off on the phone, or the phone is gone
    throw new Error(`the phone's push service said ${r.status} ${(await r.text().catch(() => '')).slice(0, 200)}`);
  }
  // Every phone; one that fails doesn't stop the others. True when at least one took it.
  async send(title, body) {
    const rs = await Promise.allSettled(this.s.subs.map(s => this._send(s, title, body)));
    for (const r of rs) if (r.status === 'rejected') this.log(r.reason.message);
    return rs.some(r => r.status === 'fulfilled');
  }
}
module.exports = { Push, encrypt, valid };
