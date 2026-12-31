// Conversation mode: who is talking, when he has finished, and who gets to cut in. No microphone and no screen in here
// (hud.js has those), so tests/convo.test.js can play whole conversations through it.
if (typeof module !== 'undefined') require('../main/name');   // His: what he is called
// These and the rules below know him as Jarvis: give them His.swap(what was said).
const END = /^(?:(?:ok|okay|right|alright|anyway|well|cheers|thanks|thank you|nice one)[\s,.]+)*(?:that(?:'s|'ll be| is| will be) (?:all|it)|(?:end|stop) (?:the |this )?(?:conversation|chat|listening)(?: mode)?|(?:leave|exit|turn off|switch off|stop|end) conversation mode|conversation mode off|(?:good ?)?bye(?: bye)?|good ?night|see you(?: later)?|(?:talk|speak)(?: to you)? later|catch you later|i'm done(?: talking| chatting)?)(?:[\s,]+(?:jarvis|mate|for now|then|now))*[\s.!]*$/i;
const START = /^(?:(?:hey|ok|okay|yo|right)?[\s,]*jarvis[\s,]+)?(?:(?:(?:start|turn on|switch on|open|enter|go into)(?: the)? )?conversation mode(?: on)?|(?:let's|lets|can we|i want to|i wanna|want to|wanna)(?: just)? (?:have a (?:chat|talk|conversation)|chat|talk)|fancy a chat)(?: for a (?:bit|minute|while))?(?:[\s,]+(?:please|jarvis|mate))*[\s.!?]*$/i;
const HUSH = /^(?:jarvis[\s,]+)?(?:(stop(?: it| that)?|cancel(?: that| it)?|never ?mind)|shut up|(?:be )?quiet|shush|enough|wait|hang on|hold on|(?:one|give me a) (?:sec|second|minute))(?:[\s,]+(?:jarvis|mate|a sec|a second|a minute))*[\s.!]*$/i;
// Listening noises: said while Jarvis talks they mean "go on", not "stop". On their own, as an answer, they count.
const NOD = /^(?:(?:mm+|mhm|m+hmm+|hmm+|uh[\s-]?huh|ah+|oh+|yeah|yep|yes|ok|okay|right|sure|true|cool|nice|exactly|(?:ha)+h?|heh|lol|no way|i see|go on)[\s,.!?]*)+$/i;
const DANGLING = /(?:,|\.\.\.|\b(?:and|but|so|because|cos|or|if|when|that|which|the|a|an|to|of|in|on|at|for|with|like|my|your|i|is|was|um+|uh+|er+|erm))[.,…]*$/i;
const NOT_ECHO = /^(?:stop|wait|no|nope|yes|jarvis|hang on|hold on|shut up|quiet)\b/i;

const HIS_NAME = /\bjarvis\b/i, words = t => String(t).toLowerCase().replace(/'/g, '').match(/[a-z0-9]+/g) || [];
// Second line of defence behind the browser's echo cancelling: is this just his own voice coming back through the speakers?
function isEcho(heard, spoken) {
  heard = His.swap(heard); spoken = His.swap(spoken);
  const h = words(heard), s = words(spoken); if (!h.length || !s.length || (HIS_NAME.test(heard) && !HIS_NAME.test(spoken))) return false;   // a name he didn't say is somebody calling him
  if (h.length <= 2) return !NOT_ECHO.test(heard) && (' ' + s.join(' ') + ' ').includes(' ' + h.join(' ') + ' ');
  let row = new Array(s.length + 1).fill(0);   // how many of the words he said too, in the same order
  for (const w of h) { const next = [0]; s.forEach((v, i) => next.push(v === w ? row[i] + 1 : Math.max(row[i + 1], next[i]))); row = next; }
  return row.at(-1) / h.length >= 0.75;
}
// What is left of a phrase without his own voice: '' if it was all him, and "... about the place Jarvis stop" starts at the name.
function notHim(heard, spoken) {
  if (isEcho(heard, spoken)) return '';
  const h = His.swap(heard), at = h.search(HIS_NAME); return at > 0 && !HIS_NAME.test(His.swap(spoken)) && isEcho(His.swap(h.slice(0, at)), spoken) ? His.swap(h.slice(at)) : heard;
}
// Said over him, his name often gets lost ("Corbus, stop talking", "Don't just stop"). Four words or fewer ending in stop: stop.
const pipeDown = t => words(t).length <= 4 && /\b(?:stop(?:ped|s)?(?: talking| it)?|shut up|(?:be )?quiet)[\s.!?]*$/i.test(t);
// How long a silence means "your turn" (ms). Longer when the words sound unfinished. Tune here if he feels slow or pushy.
const patience = t => !t ? 300 : DANGLING.test(t) ? 1500 : /\?$/.test(t) ? 500 : 700;
const LOOK = 300, RAMBLE = 20000, LONGEST = 60000, LULL = 15000, GONE = 90000;

// io: transcribe(pcm) -> text, busy() = he is thinking or talking, spoken() = what he is saying (or just said), else '',
//     jump() = may he speak up by himself; and what to do: duck(on), cut(), turn(text, { butt }), nudge(), gone().
class Turns {
  constructor(io) { this.io = io; this.reset(); }
  reset() { this.seg = null; this.pre = []; this.run = 0; this.idle = 0; this.lull = 0; this.talked = false; this.nudged = false; this.asking = false; }

  // d: the next bit of 16 kHz sound, p: how likely it is a voice (0 to 1). Time is counted in sound, not on a clock.
  feed(d, p) {
    const ms = d.length / 16; let s = this.seg;
    if (!s) {
      this.pre.push(d); while (this.pre.length * ms > 400) this.pre.shift();   // keep the start of his first word
      this.run = p > 0.5 ? this.run + ms : 0;
      if (this.run < 80) return this.quiet(ms);
      this.seg = { chunks: this.pre, ms: this.pre.length * ms, voiced: this.run, silent: 0, asked: 0, text: null, heard: this.io.spoken() || '' };
      this.pre = []; this.run = 0; return;
    }
    s.chunks.push(d); s.ms += ms;
    if (p > 0.35) { s.voiced += ms; s.silent = 0; s.text = null; } else s.silent += ms;
    const spoken = this.io.spoken(); if (spoken && !s.heard.endsWith(spoken)) s.heard += ' ' + spoken;   // everything he said meanwhile, not only this sentence
    if (spoken && !s.ducked && s.voiced >= 150) { s.ducked = true; this.io.duck(true); }   // "did he say something?": drops his voice, carries on
    if (s.text === null && (s.silent >= LOOK || s.ms > LONGEST || (!s.cut && this.io.busy() && s.voiced >= 350 && s.voiced - s.asked >= 300))) this.ask(s);
    this.settle(s);
  }

  async ask(s) {
    if (this.asking) return; this.asking = true;
    const v = s.asked = s.voiced, all = new Float32Array(s.chunks.reduce((n, c) => n + c.length, 0)); let o = 0; for (const c of s.chunks) { all.set(c, o); o += c.length; }
    let t = ''; try { t = String(await this.io.transcribe(all) || '').trim(); } catch {}
    this.asking = false;
    if (this.seg !== s) return;                    // conversation ended meanwhile
    if ((s.voiced === v && s.silent) || s.ms > LONGEST) s.text = t;   // still what he said: he hasn't added anything
    if (t && !s.cut && this.io.busy() && !this.ignore(s, t)) { s.cut = true; this.io.cut(); }   // real words: he stops
    this.settle(s);
  }
  ignore(s, t) { return (this.io.busy() && NOD.test(t)) || isEcho(t, s.heard); }

  settle(s) {
    if (s.text === null) return;
    const butt = !!s.text && this.io.jump() && !this.io.busy() && s.ms >= RAMBLE;   // he's been going on: the first breath will do
    if (s.silent < (butt ? LOOK : patience(s.text)) && s.ms <= LONGEST) return;
    this.seg = null; if (s.ducked) this.io.duck(false);
    if (!s.text || (!s.cut && this.ignore(s, s.text))) return;   // a cough, a game, a nod, or himself
    if (!s.cut && this.io.busy()) this.io.cut();
    this.idle = this.lull = 0; this.talked = true; this.nudged = false;
    this.io.turn(s.text, { butt });
  }

  // Nobody is talking. After a lull he may bring something up, once; after a long one the microphone goes off.
  quiet(ms) {
    if (this.io.busy()) { this.lull = 0; return; }
    this.idle += ms; this.lull += ms;
    if (this.idle >= GONE) { this.idle = 0; this.io.gone(); }
    else if (this.lull >= LULL && this.talked && !this.nudged && this.io.jump()) { this.nudged = true; this.io.nudge(); }
  }
}
if (typeof module !== 'undefined') module.exports = { Turns, isEcho, notHim, pipeDown, patience, END, START, HUSH, NOD };
