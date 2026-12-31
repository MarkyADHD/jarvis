// Waking him like in the film: two claps and "wake up, daddy's home" (or a line like it). No microphone and no screen in
// here (hud.js and wakeup.js have those), so tests/wakeup.test.js can clap at it. The claps alone do nothing: they only let
// a shorter line through for the next few seconds, so a door or a drum on the telly can't set him off.
if (typeof module !== 'undefined') require('../main/name');   // His: what he is called
const { Claps, wakeLine, STOP_SONG } = (() => {   // boxed in: hud.js, wake.js and the rest share one set of names
const NAME = '(?:j|ch|g)\\w{0,4}[vf]\\w{0,3}[szc]e?';   // how speech recognition spells "Jarvis" (see stt.js)
const LINE = new RegExp(`^(?:(?:hey|ok|okay|yo|oi|right|alright|come on|good (?:morning|afternoon|evening))[\\s,.!]+)*(?:(${NAME})[\\s,.!]+)?`
  + `(?:(wake up|wakey wakey)(?:[\\s,.!]+(?:time to )?wake up)?)?[\\s,.!]*`
  + `((?:your )?(?:daddy|dad|mummy|mommy|mum|mom|mama|papa|boss|king|queen)(?:'?s| is) (?:home|back|here)|(?:i'm|i am|we're|we are) (?:home|back))?`
  + `(?:[\\s,.!]+(?:(${NAME})|mate|buddy|now|please|sleepyhead|sir))*[\\s.!?]*$`, 'i');
// clapped: he clapped just before. Without it, his name has to be in there with "wake up"; direct: typed, or already known to be for him.
function wakeLine(text, { clapped = false, direct = false } = {}) {
  const m = LINE.exec(His.swap(String(text || '')).replace(/[’`]/g, "'").trim()); if (!m || !(m[2] || m[3])) return false;
  return clapped || (!!m[2] && (direct || !!(m[1] || m[4])));
}
// "Stop the music" and friends, for the wake-up song. Bare "stop" counts too, but only while it is playing (wakeup.js asks).
const STOP_SONG = new RegExp(`^(?:(?:hey|ok|okay|yo)[\\s,]+)?(?:${NAME}[\\s,.!]+)?(?:(?:can|could) you |please )?(?:(?:stop|pause|kill|cut|end|turn off|switch off|shut off)(?: (?:the |this |that |my )?(?:music|song|track|tune|playing|it))?|(?:turn|switch|shut) (?:the |this |that )?(?:music|song|it) off|(?:music|song) off|shut up|quiet|enough)(?:[\\s,]+(?:please|now|${NAME}|mate))*[\\s.!]*$`, 'i');

// Two claps: each one jumps out of the quiet within a few thousandths of a second and is gone again, sounds bright (a voice
// or a thump on the desk doesn't), and there are exactly two, about as loud as each other. Counted in sound, not on a clock.
// ponytail: hand-set numbers, tuned on real recordings through Chromium's own noise filter; tune here if his claps get missed.
const FR = 128, LOUD = 0.018, JUMP = 5, BRIGHT = 0.35, GAP = [120, 800], ALIKE = 5;
class Claps {
  constructor(onPair = () => {}) { this.onPair = onPair; this.left = new Float32Array(0); this.t = 0; this.past = []; this.hits = []; this.cand = null; }
  feed(d) {   // the next bit of 16 kHz sound, any length
    const all = new Float32Array(this.left.length + d.length); all.set(this.left); all.set(d, this.left.length); let i = 0;
    for (; i + FR <= all.length; i += FR) this.frame(all, i);
    this.left = all.slice(i);
  }
  frame(x, at) {   // 8 ms
    let sum = 0, dif = 0, prev = at ? x[at - 1] : x[at];
    for (let i = at; i < at + FR; i++) { sum += x[i] * x[i]; dif += (x[i] - prev) ** 2; prev = x[i]; }
    const e = Math.sqrt(sum / FR), t = this.t += FR / 16, c = this.cand;
    const before = this.past.slice(0, -1), floor = before.reduce((a, b) => a + b, 0) / Math.max(1, before.length);
    if (c) {
      if (t - c.t <= 24) { if (e > c.e) c.e = e; c.sum += sum; c.dif += dif; }
      else if (t - c.t >= 130) {   // over with already? then it was a knock of some sort, and a bright one is a clap
        if (e < c.e * 0.5 && Math.sqrt(c.dif / c.sum) > BRIGHT) this.hits.push(c);
        this.cand = null;
      }
    } else if (e > LOUD && e > floor * JUMP) this.cand = { t, e, sum, dif };
    this.past.push(e); if (this.past.length > 10) this.past.shift();
    this.pair(t);
  }
  pair(t) {
    const h = this.hits; if (!h.length || t - h.at(-1).t < GAP[1] + 150) return;   // wait and see whether a third one follows
    this.hits = []; if (h.length !== 2) return;
    const gap = h[1].t - h[0].t, r = h[0].e / h[1].e;
    if (gap >= GAP[0] && gap <= GAP[1] && r < ALIKE && r > 1 / ALIKE) this.onPair();
  }
}
return { Claps, wakeLine, STOP_SONG };
})();
if (typeof module !== 'undefined') module.exports = { Claps, wakeLine, STOP_SONG };
