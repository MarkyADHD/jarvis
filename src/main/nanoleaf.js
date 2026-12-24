// Nanoleaf panels over their local HTTP API (port 16021). Pairing: he presses Pair (or says so) and holds the controller's
// power button 5-7s until the LEDs flash, in either order. Jarvis finds the panels himself and keeps asking until they say
// yes; the returned token is stored encrypted (DPAPI). If the router gives them a new address later, he finds them again.
const path = require('path'), os = require('os'), net = require('net');
const PORT = 16021, wait = ms => new Promise(r => setTimeout(r, ms));
const HOLD = 'Hold the power button on your Nanoleaf for five to seven seconds, until the light starts flashing.';

const COLOURS = { red: [0, 100], orange: [30, 100], yellow: [55, 100], green: [120, 100], cyan: [185, 100], blue: [225, 100],
  purple: [275, 100], pink: [320, 80], white: [0, 0], warm: [35, 55] };

// Every address on the PC's own networks. ponytail: the /24 around each adapter only; on a bigger network he types the IP.
function lan() {
  const nets = Object.values(os.networkInterfaces()).flat().filter(n => n.family === 'IPv4' && !n.internal && n.netmask !== '255.255.255.255');   // /32 = VPN, e.g. Tailscale
  return [...new Set(nets.map(n => n.address.replace(/\d+$/, '')))].flatMap(b => Array.from({ length: 254 }, (_, i) => b + (i + 1)));
}
const open = (host, port) => new Promise(ok => {
  const s = net.connect({ host, port }), end = r => { s.destroy(); ok(r); };
  s.setTimeout(1500, () => end(null)); s.on('connect', () => end(host)); s.on('error', () => end(null));
});

class Nanoleaf {
  constructor(dataDir, getIp, setIp, { secrets = require('./oauth'), hosts = lan, port = PORT, waitMs = 55000 } = {}) {   // 55 s: iPhones give up on a request after 60
    this.file = path.join(dataDir, 'nanoleaf.token'); this.ip = getIp; this.setIp = setIp; Object.assign(this, { secrets, hosts, port, waitMs });
  }
  token() { return this.secrets.loadSecret(this.file)?.token; }
  connected() { return !!this.token(); }
  url(ip, p) { return `http://${ip}:${this.port}/api/v1/${p}`; }
  async scan() { return (await Promise.all(this.hosts().map(h => open(h, this.port)))).filter(Boolean); }

  pair() { return this.pairing ||= this._pair().finally(() => { this.pairing = null; }); }   // pressed twice = still one search
  async _pair() {
    const end = Date.now() + this.waitMs, seen = new Set(); let at = [];
    for (let i = 0; Date.now() < end; i++) {
      if (i % 5 === 0) at = [...new Set([this.ip(), ...await this.scan()].filter(Boolean))];
      for (const [ip, r] of await Promise.all(at.map(async ip => [ip, await fetch(this.url(ip, 'new'), { method: 'POST', signal: AbortSignal.timeout(3000) }).catch(() => null)]))) {
        if (!r) continue;
        const token = r.ok && (await r.json().catch(() => null))?.auth_token;
        if (token) { this.secrets.saveSecret(this.file, { token }); this.setIp(ip); return 'Nanoleaf paired.'; }
        if (r.status === 401 || r.status === 403) seen.add(ip);   // it is a Nanoleaf, not in pairing mode yet
      }
      if (i >= 10 && !seen.size) break;
      await wait(1000);
    }
    throw new Error(seen.size ? 'I found your Nanoleaf, but it never went into pairing mode. Hold its power button 5 to 7 seconds until the light flashes, then pair again.'
      : 'I can\'t find a Nanoleaf on your network. Check the panels are on and on the same Wi-Fi or router as this PC, or type their IP in Settings.');
  }
  // The panels moved to a new address: the one that knows our token is ours.
  async refind(t) {
    const hit = (await Promise.all((await this.scan()).map(ip => fetch(this.url(ip, t + '/state'), { signal: AbortSignal.timeout(2000) }).then(r => r.ok && ip, () => null)))).find(Boolean);
    if (hit) this.setIp(hit); return hit;
  }
  async api(method, p = '', body) {
    const t = this.token(); if (!t) throw new Error('Nanoleaf isn\'t paired. Say "pair my Nanoleaf", or press Pair in Settings.');
    const go = ip => fetch(this.url(ip, t + p), { method, signal: AbortSignal.timeout(3000), headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    let ip = this.ip(), r = ip && await go(ip).catch(() => null);
    if (!r && (ip = await this.refind(t))) r = await go(ip).catch(() => null);
    if (!r) throw new Error('Couldn\'t reach the Nanoleaf. Check the panels are on.');
    if (r.status === 401) throw new Error('Nanoleaf rejected the token; pair it again.');
    if (!r.ok && r.status !== 204) throw new Error(`Nanoleaf: ${r.status}`);
    return r.status === 204 ? null : r.json().catch(() => null);
  }
  // arg: pair | on | off | status | <0-100> | <colour> | effect <name> | effects
  async run(arg = 'status') {
    const a = String(arg).trim().toLowerCase();
    if (a === 'pair') return this.pair();
    if (a === 'on' || a === 'off') { await this.api('PUT', '/state', { on: { value: a === 'on' } }); return `Nanoleaf ${a}`; }
    if (/^\d{1,3}%?$/.test(a)) { await this.api('PUT', '/state', { on: { value: true }, brightness: { value: Math.max(1, Math.min(100, parseInt(a))) } }); return `Nanoleaf at ${parseInt(a)}%`; }
    if (COLOURS[a]) { const [h, s] = COLOURS[a]; await this.api('PUT', '/state', { on: { value: true }, hue: { value: h }, sat: { value: s } }); return `Nanoleaf ${a}`; }
    if (a === 'effects') return ((await this.api('GET', '/effects/effectsList')) || []).join(', ') || 'no effects';
    if (a.startsWith('effect ')) {
      const want = a.slice(7).trim(), list = (await this.api('GET', '/effects/effectsList')) || [];
      const hit = list.find(e => e.toLowerCase() === want) || list.find(e => e.toLowerCase().includes(want));
      if (!hit) throw new Error(`No effect like "${want}". Effects: ${list.join(', ')}`);
      await this.api('PUT', '/effects', { select: hit }); return `Nanoleaf effect: ${hit}`;
    }
    if (a === 'status') {
      const i = await this.api('GET', ''), s = i.state;
      return `Nanoleaf ${s.on.value ? 'on' : 'off'}, ${s.brightness.value}%, effect: ${i.effects?.select || 'none'}`;
    }
    throw new Error(`nanoleaf: pair | on | off | status | 0-100 | ${Object.keys(COLOURS).join('/')} | effect <name> | effects`);
  }
}

module.exports = { Nanoleaf, COLOURS, HOLD };
