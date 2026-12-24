// Is that sound a voice? Silero VAD v6 (MIT, github.com/snakers4/silero-vad, silero_vad.onnx beside this file) on the
// onnxruntime Jarvis already ships. Used by conversation mode, where loudness alone would take game noise for talking.
const fs = require('fs'), path = require('path');
const FRAME = 512, CTX = 64;   // what the model expects at 16 kHz
let loading = null, live, left, turn = Promise.resolve();

const fresh = () => ({ state: new Float32Array(256), ctx: new Float32Array(CTX) });
const reset = () => { live = fresh(); left = new Float32Array(0); };
reset();
// The file is read here, not by onnxruntime: in an installed copy it sits inside app.asar, which only Node can open.
const load = () => loading ||= require('onnxruntime-node').InferenceSession.create(fs.readFileSync(path.join(__dirname, 'silero_vad.onnx')), { intraOpNumThreads: 1, interOpNumThreads: 1 })
  .catch(e => { loading = null; throw e; });

// One frame. m: what the model remembers of the sound so far.
async function frame(net, m, pcm) {
  const { Tensor } = require('onnxruntime-node'), input = new Float32Array(CTX + FRAME); input.set(m.ctx); input.set(pcm, CTX);
  const r = await net.run({ input: new Tensor('float32', input, [1, CTX + FRAME]), state: new Tensor('float32', m.state, [2, 1, 128]), sr: new Tensor('int64', BigInt64Array.of(16000n), []) });
  m.state = Float32Array.from(r.stateN.data); m.ctx = input.slice(-CTX); return r.output.data[0];
}
// A whole recording at once, on its own memory: how sure it is for each 32 ms.
async function scan(pcm) {
  const net = await load(), m = fresh(), out = [];
  for (let i = 0; i + FRAME <= pcm.length; i += FRAME) out.push(await frame(net, m, pcm.subarray(i, i + FRAME)));
  return out;
}

// pcm: the next piece of 16 kHz mono sound, any length. Resolves to how sure it is that someone is talking (0 to 1).
// Pieces are taken strictly in order: the model remembers what it just heard.
function voice(pcm) {
  const p = turn.then(async () => {
    const net = await load(), m = live;
    const all = new Float32Array(left.length + pcm.length); all.set(left); all.set(pcm, left.length);
    let best = 0, i = 0;
    for (; i + FRAME <= all.length; i += FRAME) best = Math.max(best, await frame(net, m, all.subarray(i, i + FRAME)));
    left = all.slice(i);
    return best;
  });
  turn = p.catch(() => {});
  return p;
}
module.exports = { voice, scan, reset, load, FRAME };
