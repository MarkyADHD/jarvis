// Laughs and tone: performed by the voices that can, acted out by the local one, never read aloud and never shown.
const test = require('node:test'), assert = require('node:assert'), http = require('http'), crypto = require('crypto');
const feel = require('../src/main/feel'), { Eleven, Speech } = require('../src/main/voice'), style = require('../src/main/style'), local = require('../src/main/local'), { PERSONA } = require('../src/main/claude');

const wav = (...samples) => {
  const b = Buffer.alloc(44 + samples.length * 2); b.write('RIFF'); b.write('WAVE', 8); b.writeUInt16LE(1, 22); b.writeUInt32LE(22050, 24); b.writeUInt32LE(44100, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  samples.forEach((s, i) => b.writeInt16LE(s, 44 + i * 2)); return b;
};

test('the chat shows the words only, however the reply is chopped up', () => {
  const say = '[laughs] That\'s awful, sir. [sighs] Right [whispers softly], see arr[index] and [1].\n[mischievously] Go on [then', want = 'That\'s awful, sir. Right, see arr[index] and [1].\n Go on [then';
  for (let n = 1; n < 30; n++) { let out = ''; const p = new feel.Plain(t => out += t); for (let i = 0; i < say.length; i += n) p.push(say.slice(i, i + n)); p.end(); assert.strictEqual(out, want, `in bits of ${n}`); }
});

test('the local voice laughs in words, sighs slower and whispers quieter', () => {
  assert.deepStrictEqual(feel.act('[laughs] Good one.'), { text: 'Ha ha ha! Good one.', rate: 1, gain: 1 });
  assert.deepStrictEqual(feel.act('*chuckles* [laughs] Good one.'), { text: 'Heh heh. Good one.', rate: 1, gain: 1 });
  assert.deepStrictEqual(feel.act('Done, sir.'), { text: 'Done, sir.', rate: 1, gain: 1 });
  const q = feel.shape(wav(1000, -30000), feel.act('[whispers] Psst.')); assert.deepStrictEqual([q.readInt16LE(44), q.readInt16LE(46)], [400, -12000]);
  const fast = feel.shape(wav(30000), feel.act('[excited] Yes!')); assert.strictEqual(fast.readUInt32LE(24), 23594); assert.strictEqual(fast.readUInt32LE(28), 47188); assert.strictEqual(fast.readInt16LE(44), 32767);
});

test('every brain is told how, except the professional one', () => {
  assert.match(local.instructions({ persona: PERSONA }), /\nYour voice can act\. .*\[laughs\]/);
  const pro = style.dress(PERSONA, { personality: 'professional' }); assert.doesNotMatch(pro, /Your voice can act|\[laughs\]/); assert.doesNotMatch(local.instructions({ persona: pro }), /Your voice can act/);
  for (const t of PERSONA.match(/^Your voice can act.*$/m)[0].match(/\[[^\]]+\]/g)) assert.strictEqual(feel.plain(t), '', t);
});

// A tiny stand-in for ElevenLabs: its socket, and the plain Flash request.
async function fake(answer) {
  const seen = { ws: [], flash: [] }, socks = [];
  const srv = http.createServer().on('upgrade', (req, s) => {
    socks.push(s);
    s.write('HTTP/1.1 101 x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64') + '\r\n\r\n');
    const send = o => { const b = Buffer.from(JSON.stringify(o)); s.write(Buffer.concat([Buffer.from([0x81, b.length]), b])); };
    let buf = Buffer.alloc(0); s.on('error', () => {});
    s.on('data', d => { buf = Buffer.concat([buf, d]);
      while (buf.length > 6) {
        let n = buf[1] & 127, o = 2; if (n === 126) { n = buf.readUInt16BE(2); o = 4; } if (buf.length < o + 4 + n) return;
        const k = buf.subarray(o, o + 4), t = Buffer.from(buf.subarray(o + 4, o + 4 + n).map((b, i) => b ^ k[i % 4])).toString(), op = buf[0] & 15; buf = buf.subarray(o + 4 + n);
        if (op !== 1) return s.end(); const m = JSON.parse(t); seen.ws.push(m); if (m.close_socket) answer(send, s);
      } });
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const real = global.fetch, env = { ELEVENLABS_API_KEY: 'k', JARVIS_ELEVEN_WS: `ws://127.0.0.1:${srv.address().port}` }; Object.assign(process.env, env);
  global.fetch = async (_u, o) => { seen.flash.push(JSON.parse(o.body)); return new Response('flash'); };
  const speech = new Speech('/none', '/none'); Object.assign(speech.eleven, { voiceId: 'v', enabled: true });
  return { seen, speech, stop() { global.fetch = real; for (const k in env) delete process.env[k]; socks.forEach(s => s.destroy()); srv.close(); } };
}

test('ElevenLabs v4 gets the laugh, on the line opened beforehand', async () => {
  const f = await fake(send => { send({ audio: Buffer.from('ab').toString('base64') }); send({ audio: Buffer.from('c').toString('base64') }); send({ is_final: true }); });
  try {
    f.speech.eleven.warm(); const spare = f.speech.eleven.spare; assert.ok(spare); f.speech.eleven.warm(); assert.strictEqual(f.speech.eleven.spare, spare);
    const r = await f.speech.speak('[laughs] Good one, sir.'); assert.deepStrictEqual([String(r.buf), r.engine], ['abc', 'elevenlabs']); assert.ok(!f.speech.eleven.spare);
    assert.deepStrictEqual(f.seen.ws, [{ voices: ['v'], voice_settings: { stability: 0.5 }, xi_api_key: 'k' }, { inputs: [{ text: '[laughs] Good one, sir.', voice_id: 'v' }] }, { close_socket: true }]);
    assert.strictEqual(await f.speech.speak('[laughs]'), null); assert.strictEqual(f.seen.flash.length, 0);
    f.speech.eleven.expressive = false; assert.strictEqual(String((await f.speech.speak('[laughs] Good one, sir.')).buf), 'flash'); assert.strictEqual(f.seen.flash[0].text, 'Good one, sir.');
  } finally { f.stop(); }
});

test('v4 refused or cut off: Flash says the whole sentence without the laugh, and v4 rests', async () => {
  for (const bad of [send => send({ error: 'unsupported_model' }), (send, s) => { send({ audio: 'YWI=' }); s.destroy(); }]) {
    const f = await fake(bad);
    try {
      const say = async () => String((await f.speech.speak('[sighs] Fine.')).buf); assert.strictEqual(await say(), 'flash'); const n = f.seen.ws.length;
      assert.strictEqual(await say(), 'flash'); assert.strictEqual(f.seen.ws.length, n); assert.deepStrictEqual(f.seen.flash.map(x => [x.text, x.model_id]), Array(2).fill(['Fine.', 'eleven_flash_v2_5']));
    } finally { f.stop(); }
  }
});
