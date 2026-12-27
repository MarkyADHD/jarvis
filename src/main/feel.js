// Laughs, sighs and tone. Every brain writes small stage directions into its reply ("[laughs] That's awful, sir."); what
// becomes of them depends on the voice: ElevenLabs v3/v4 performs them, the voice on this PC does what it can (act), older
// ElevenLabs voices would read them out loud, so there they go. Nobody ever sees one: the chat shows the words only (Plain).
const TAG = /\[(?:[a-z]+ ){0,2}(?:laugh|chuckl|giggl|snort|wheez|sigh|exhal|gasp|gulp|clears? (?:his )?throat|whisper|excited|happ(?:y|ily)|shout|sarcas|curious|sad|cry|sob|angr|annoyed|nervous|tired|mischiev|playful|smug|deadpan|dramatic|warm|proud|surprised|serious|pause)[a-z]*(?: [a-z]+){0,2}\]/gi;

// What the local voice says or does instead. rate moves speed and pitch together; gain is loudness.
const LOCAL = [
  [/laugh|giggl|wheez/, { say: 'Ha ha ha! ' }], [/chuckl|snort/, { say: 'Heh heh. ' }],
  [/sigh|exhal/, { say: 'Haah. ', rate: 0.95 }], [/gasp/, { say: 'Oh! ', rate: 1.05 }], [/throat/, { say: 'Ahem. ' }],
  [/whisper/, { rate: 0.97, gain: 0.4 }], [/excited|happ|shout|surprised|proud/, { rate: 1.07, gain: 1.1 }],
  [/sad|cry|sob|tired|serious/, { rate: 0.93, gain: 0.85 }], [/angr|annoyed/, { rate: 1.03, gain: 1.15 }],
];

// Small local models often write *chuckles* however they are told; for the voice that is the same thing.
const tidy = t => String(t).replace(/\*((?:laughs?|chuckles?|giggles?|snorts?|sighs?|gasps?|clears throat)(?: [a-z]+)?)\*/gi, (_, w) => `[${w.toLowerCase()}]`);

// For the local voice: { text, rate, gain }.
function act(t) {
  let rate = 1, gain = 1, laughed = false;
  const text = tidy(t).replace(TAG, tag => {
    const how = LOCAL.find(([re]) => re.test(tag.toLowerCase()))?.[1] || {};
    rate = how.rate || rate; gain = how.gain || gain;
    if (!how.say || laughed) return ' ';
    laughed = true; return ` ${how.say}`;   // one noise a sentence: two in a row is a cartoon villain
  });
  return { text: text.replace(/\s+/g, ' ').trim(), rate, gain };
}

// Faster and higher, or slower and lower, by telling the player another sample rate; louder or quieter by the samples.
function shape(wav, { rate = 1, gain = 1 }) {
  if ((rate === 1 && gain === 1) || wav.length < 44 || wav.toString('latin1', 0, 4) !== 'RIFF' || wav.readUInt16LE(34) !== 16) return wav;
  const out = Buffer.from(wav), hz = Math.round(wav.readUInt32LE(24) * rate);
  out.writeUInt32LE(hz, 24); out.writeUInt32LE(hz * wav.readUInt16LE(32), 28);
  if (gain !== 1) for (let i = 44; i + 1 < out.length; i += 2) out.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(wav.readInt16LE(i) * gain))), i);
  return out;
}

// Streamed reply in, the same without stage directions out. Holds back an unfinished one, and the space before it.
class Plain {
  constructor(out) { this.out = out; this.end(); }
  push(t) {
    const s = (this.held + t).replace(new RegExp(' *' + TAG.source, 'gi'), ''), cut = s.search(/ *(?:\[[^\[\]\n]{0,40})?$/);
    this.held = s.slice(cut); this.give(s.slice(0, cut));
  }
  give(t) { if (this.fresh) t = t.replace(/^ +/, ''); if (t) { this.fresh = false; this.out(t); } }
  end() { if (this.held) this.give(this.held); this.held = ''; this.fresh = true; }
}
const plain = t => { let s = ''; const p = new Plain(x => s += x); p.push(String(t)); p.end(); return s; };

module.exports = { TAG, tidy, act, shape, Plain, plain };
