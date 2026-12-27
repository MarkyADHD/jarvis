// Speech-to-text, all local, no Python, no API.
// Live voice: NVIDIA Parakeet Unified EN 0.6B (ONNX, NVIDIA Open Model License) on onnxruntime-node -- GPU via DirectML or CPU int8.
// It replaced Parakeet TDT 0.6B v2, which needs a sentence to go on: 17 of 60 real one-word recordings wrong, against 2 for this one.
// Whisper (transformers.js) covers while Parakeet is loading, and if it can't load.
// Models download once to %LOCALAPPDATA%/jarvis-v3/models, then stay warm in memory.
const path = require('path');
const os = require('os');
const fs = require('fs');
const vad = require('./vad');

const CACHE = path.join(process.env.LOCALAPPDATA || os.homedir(), 'jarvis-v3', 'models');
const MODEL = process.env.JARVIS_STT_MODEL || 'Xenova/whisper-small.en';   // small handles accents (British) far better than base
// Pinned revisions, so what was tested is what people get.
const EARS = 'parakeet-unified-en-0.6b';
const INT8 = 'csukuangfj2/sherpa-onnx-nemo-parakeet-unified-en-0.6b-int8-non-streaming/resolve/8c3a10fb13408c7a7054f6898958bf1c64a8d6c7/';
const FULL = 'csukuangfj2/sherpa-onnx-nemo-parakeet-unified-en-0.6b-non-streaming/resolve/e69c9fb5322532e9995b116b6f1e4b34ab0c4b13/';
const MEL = 'istupakov/parakeet-tdt-0.6b-v2-onnx/resolve/13288b36e8b7a7e90d46f10cae60d9c5ec7b1d45/';   // sound -> features, the same for both models
const OLD = path.join(CACHE, 'istupakov', 'parakeet-tdt-0.6b-v2-onnx');   // the previous model, 650 MB or more
// Gaming: cap CPU inference to a quarter of the logical cores (ORT defaults to every physical core), so a hands-free
// phrase mid-match doesn't spike the whole CPU. ponytail: fixed ratio; make it a setting if he wants faster/slower.
const THREADS = Math.max(2, Math.floor(os.cpus().length / 4));
// CPU by default: on his RTX 4070 the int8 CPU encoder beat DirectML (0.1-0.4 s vs 0.25-0.7 s a phrase); GPU is opt-in.
let asrP = null, voiceP = null, live = null, mode = 'cpu', current = 'loading';

// Whisper pipeline (fallback if Parakeet can't load).
function load() {
  asrP ??= (async () => {
    const { pipeline, env } = await import('@huggingface/transformers');
    env.cacheDir = CACHE;
    return pipeline('automatic-speech-recognition', MODEL, { dtype: 'q8', session_options: { intraOpNumThreads: THREADS } });
  })().catch(e => { asrP = null; throw e; });
  return asrP;
}

async function download(from, files) {
  const dir = path.join(CACHE, EARS);
  fs.mkdirSync(dir, { recursive: true });
  for (const f of files) {
    const out = path.join(dir, f);
    if (fs.existsSync(out)) continue;
    const r = await fetch(`https://huggingface.co/${from}${f}`);
    if (!r.ok) throw new Error(`download ${f}: HTTP ${r.status}`);
    await require('stream/promises').pipeline(require('stream').Readable.fromWeb(r.body), fs.createWriteStream(out + '.part'));
    fs.renameSync(out + '.part', out);
  }
  return dir;
}

// One word gives the model little to go on, so anything this short is also checked against the orders he often gives on their
// own: how likely is it that he said exactly this? Below the bar it isn't one of them. "Yes" and "no" sit close to a lot of
// other short words, so theirs is higher. ponytail: bars set by hand from test clips (docs/build-ledger.md), not learned.
const ORDERS = ['Pair', 'Stop', 'Skip', 'Mute', 'Unmute', 'Pause', 'Play', 'Next', 'Yes', 'No', 'Louder', 'Quieter', 'Resume', 'Cancel'], bar = w => /^(?:Yes|No)$/.test(w) ? -5.5 : -8, SHORT = 1.6 * 16000;

// Parakeet: preprocessor -> encoder (GPU or CPU) -> greedy decode, one sound frame at a time (always CPU: tiny per-step calls).
async function parakeet(gpu) {
  const ort = require('onnxruntime-node');
  const T = (type, data, dims) => new ort.Tensor(type, data, dims);
  const dir = await download(MEL, ['nemo128.onnx']); await download(INT8, ['tokens.txt', 'decoder.int8.onnx', 'joiner.int8.onnx']);
  const open = (f, o) => ort.InferenceSession.create(path.join(dir, f), o);
  const pre = await open('nemo128.onnx');
  // DirectML works on any DX12 GPU without CUDA installs. Probe it on the tiny model before fetching 2.4 GB of weights.
  // ponytail: any DX12 adapter passes, integrated GPUs included; check adapter VRAM if a weak iGPU ever picks this.
  if (gpu) await (await open('nemo128.onnx', { executionProviders: ['dml'] })).release();
  await download(gpu ? FULL : INT8, gpu ? ['encoder.weights', 'encoder.onnx'] : ['encoder.int8.onnx']);
  const enc = gpu ? await open('encoder.onnx', { executionProviders: ['dml'] }) : await open('encoder.int8.onnx', { intraOpNumThreads: THREADS });
  const dec = await open('decoder.int8.onnx', { intraOpNumThreads: 1 }), joint = await open('joiner.int8.onnx', { intraOpNumThreads: 1 });
  const vocab = fs.readFileSync(path.join(dir, 'tokens.txt'), 'utf8').trim().split('\n').map(l => l.slice(0, l.lastIndexOf(' ')));
  const blank = vocab.length - 1;

  // Every way the model may spell an order, with what its decoder makes of it, ready to compare.
  const zero = () => T('float32', new Float32Array(1280), [2, 1, 640]);
  // What the last word piece was, and what came before it.
  const after = (tok, a, b) => dec.run({ targets: T('int32', Int32Array.of(tok), [1, 1]), target_length: T('int32', Int32Array.of(1), [1]), 'states.1': a, 'onnx::Slice_3': b });
  const pieces = w => { const out = []; for (let s = '▁' + w; s;) { let k = s.length; while (k && !vocab.includes(s.slice(0, k))) k--; if (!k) return null; out.push(vocab.indexOf(s.slice(0, k))); s = s.slice(k); } return out; };
  const orders = [];
  for (const word of ORDERS) for (const w of [word, word + '.', word.toLowerCase()]) {
    const toks = pieces(w); if (!toks) continue;
    const U = toks.length + 1, all = new Float32Array(640 * U); let d = { states: zero(), 162: zero() };
    for (let u = 0; u < U; u++) { d = await after(u ? toks[u - 1] : blank, d.states, d['162']); for (let i = 0; i < 640; i++) all[i * U + u] = d.outputs.data[i]; }
    orders.push({ word, toks, net: T('float32', all, [1, 640, U]) });
  }
  // The order he most likely gave, or '' if none fits. Adds up every way of lining the word up with the sound.
  async function order(outputs, len) {
    let best = -Infinity, word = '';
    for (const c of orders) {
      const U = c.toks.length + 1, V = blank + 1, o = (await joint.run({ encoder_outputs: outputs, decoder_outputs: c.net })).outputs.data;
      const plus = (a, b) => { const m = Math.max(a, b); return m === -Infinity ? m : m + Math.log(Math.exp(a - m) + Math.exp(b - m)); };
      const at = new Array(U).fill(-Infinity); at[0] = 0;
      for (let t = 0; t < len; t++) for (let u = 0; u < U; u++) {
        if (at[u] < -60) { at[u] = -Infinity; continue; }
        const s = (t * U + u) * V; let top = -Infinity, sum = 0;
        for (let i = 0; i < V; i++) if (o[s + i] > top) top = o[s + i]; for (let i = 0; i < V; i++) sum += Math.exp(o[s + i] - top);
        const norm = top + Math.log(sum);
        if (u < U - 1) at[u + 1] = plus(at[u + 1], at[u] + o[s + c.toks[u]] - norm);
        at[u] += o[s + blank] - norm;
      }
      if (at[U - 1] > best && at[U - 1] > bar(c.word)) { best = at[U - 1]; word = c.word; }
    }
    return word;
  }

  async function run(pcm, short) {
    const { features, features_lens } = await pre.run({ waveforms: T('float32', pcm, [1, pcm.length]), waveforms_lens: T('int64', BigInt64Array.of(BigInt(pcm.length)), [1]) });
    const { outputs, encoded_lengths } = await enc.run({ audio_signal: features, length: features_lens });
    const [, D, N] = outputs.dims, e = outputs.data, len = Number(encoded_lengths.data[0]), frame = new Float32Array(D), toks = [];
    if (short) { const w = await order(outputs, len); if (w) return w; }
    const start = await after(blank, zero(), zero());
    // A short word can come out as nothing, a hair behind "no word here". So if nothing was heard, listen for the next best thing.
    for (const lean of [0, 2, 4, 6]) {
      let d = start;
      for (let t = 0, emitted = 0; t < len;) {
        for (let i = 0; i < D; i++) frame[i] = e[i * N + t];
        const o = (await joint.run({ encoder_outputs: T('float32', frame, [1, D, 1]), decoder_outputs: d.outputs })).outputs.data;
        if (!toks.length) o[blank] -= lean;
        let tok = 0; for (let i = 1; i <= blank; i++) if (o[i] > o[tok]) tok = i;
        if (tok === blank || emitted === 10) { t++; emitted = 0; continue; }
        toks.push(tok); emitted++; d = await after(tok, d.states, d['162']);
      }
      if (toks.length) break;
    }
    return toks.map(i => vocab[i]).join('').replace(/▁/g, ' ').trim();
  }
  await run(new Float32Array(16000));   // warm-up: DirectML compiles its kernels on the first run
  return { name: `Parakeet on ${gpu ? 'GPU' : 'CPU'}`, run, release: () => Promise.all([pre, enc, dec, joint].map(s => s.release())) };
}

const whisper = async () => { const asr = await load(); return { name: 'Whisper on CPU', run: async pcm => (await asr(pcm)).text, release: async () => {} }; };
const fallback = (from, e, next) => { console.error(`[jarvis] hearing: ${from} failed (${e.message}), falling back`); return next(); };

// Live-voice engine for the current mode: GPU -> CPU Parakeet -> Whisper, each step only if the one before fails.
function voice(gpu = mode === 'gpu') {
  const p = voiceP ??= (gpu ? parakeet(true).catch(e => fallback('GPU', e, () => parakeet(false))) : parakeet(false))
    .catch(e => fallback('Parakeet', e, whisper))
    .then(v => { if (voiceP === p) { live = v; current = v.name; } if (/Parakeet/.test(v.name)) fs.rm(OLD, { recursive: true, force: true }, () => {}); return v; },
      e => { if (voiceP === p) { voiceP = null; current = 'unavailable'; } throw e; });
  return voiceP;
}

function swap(gpu) {
  const old = voiceP; voiceP = null; live = null; current = 'loading';
  old?.then(v => v.release()).catch(() => {});
  return voice(gpu);
}

// 'gpu' | 'cpu' from settings. A change swaps the engine in the background, no restart.
function setMode(m) {
  if (!['gpu', 'cpu'].includes(m) || m === mode) return;
  mode = m; swap().catch(() => {});
}

// Only the part with a voice in it, and never less than 2 seconds: given one word on its own, or one lost in a long
// silence, the model often hears nothing at all. No voice in there = null, because it makes words up from pure noise.
const ROOM = 9 * vad.FRAME;   // 0.3 s left either side, so soft first and last sounds survive
async function speech(pcm) {
  const p = await vad.scan(pcm).catch(() => null); if (!p) return { pcm };
  const loud = x => x > 0.3, from = p.findIndex(loud); if (from < 0) return null;
  const part = pcm.subarray(Math.max(0, from * vad.FRAME - ROOM), (p.findLastIndex(loud) + 1) * vad.FRAME + ROOM);
  if (part.length >= 32000) return { pcm: part.slice() };
  const out = new Float32Array(32000); out.set(part); return { pcm: out, short: part.length <= SHORT };
}

// pcm: Float32Array, mono, 16 kHz.
async function transcribe(pcm) {
  if (!(pcm instanceof Float32Array) || pcm.length < 16000 * 0.3) return '';
  voice().catch(() => {});
  const v = live || await whisper();   // still loading (first run downloads up to 2.4 GB): Whisper covers meanwhile
  const said = await speech(pcm); if (!said) return '';
  try { return cleanTranscript(await v.run(said.pcm, said.short)); }
  catch (e) {
    if (!v.name.includes('GPU')) throw e;
    console.error('[jarvis] hearing: GPU run failed, switching to CPU:', e.message);   // e.g. driver reset mid-game
    return cleanTranscript(await (await swap(false)).run(said.pcm, said.short));
  }
}

// Whisper hallucinates these on silence/noise.
const JUNK = /^(\[.*\]|\(.*\)|you\.?|thank you\.?|thanks for watching!?|\.+)$/i;
// Parakeet doesn't know the name "Jarvis" and spells it by sound ("Charvis", "Chavez", "Joffice", "Javis") -- fix it
// when it's the first word (after an optional greeting) so the hands-free wake word still matches.
// ponytail: sound-alike regex; train a hotword boost into the decoder if he keeps getting misses.
const WAKE_ISH = /^((?:hey|ok|okay|yo|you)[\s,]+)?(?:j|ch|g|dj|sh)\w{0,4}(?:v|f)\w{0,3}[szc]e?(?=[,.!?]|$)/i;
// So near his name that it needs no comma after it: "Javis pair", "Java's open OBS", and "Jorvis" or "Darvis" when said over his own voice.
const WAKE_NEAR = /^((?:hey|ok|okay|yo)[\s,]+)?(?:j[ao]r?v[ie]s|[dg][ao]rv[iu]s|[cs]h[ao]rvis|java's)(?=\s)/i;
// Later in the sentence only spellings that aren't words, or that stand alone after a comma: "next song Javis", "turn it up, Chavez".
const NAME_LATER = /\b(?:javis|jarvice|[cs]harvis)\b|(?<=,\s*)(?:chavez|java's|joffice)(?=\s*(?:[,.!?]|$))/gi;
// Words that sound the same as what he means when he's giving an order: "pear my nano leaf".
const PAIR = /^((?:(?:hey|ok|okay|yo)[\s,]+)?(?:jarvis[\s,.]+)?(?:(?:can|could) you |please )?)(?:pear|pare|payer)(?=[.!?]*$| (?:the|my|a|with|it|up|new|nanoleaf)\b)/i;
// "Jarvis, stop the music" often comes out as "Jarvis stopped the music".
const STOP = /^((?:(?:hey|ok|okay|yo)[\s,]+)?jarvis[\s,.]+)stop(?:s|ped) (?=(?:(?:the |this |that )?(?:music|song)|talking)[\s.!?]*$)/i;
function cleanTranscript(t) {
  const s = String(t || '').replace(/\s+/g, ' ').trim();
  return JUNK.test(s) ? '' : s.replace(WAKE_ISH, (_m, g) => (g ? g.replace(/^you\b/i, 'Yo') : '') + 'Jarvis').replace(WAKE_NEAR, '$1Jarvis').replace(NAME_LATER, 'Jarvis')
    .replace(/\bnann?o[ -]?lea(?:f|ve)(s?)\b/gi, 'Nanoleaf$1').replace(/\bto morrow\b/gi, 'tomorrow').replace(PAIR, (_m, g) => g + (g ? 'pair' : 'Pair')).replace(STOP, '$1stop ');
}

module.exports = { voice, setMode, engine: () => current, transcribe, cleanTranscript };
