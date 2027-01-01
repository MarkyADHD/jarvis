// Learning how one person says things (Settings > Voice > Learn your voice). They read a few lines once, and from those:
//   - their own recordings of the one-word orders and his name, which a lone word is compared with (nearest, used by stt.js);
//   - how his name comes out when they say it ("Java", "Job is"), put right only in front of a clear order (named);
//   - words of their own he should expect ("Barehands"), told to the speech model before it listens (hints).
// Kept in voice.json in his data folder: it holds short recordings of their voice, so it never leaves the PC.
const fs = require('fs'), path = require('path');
const His = require('./name'), { ASK } = require('../renderer/wake');

// Not "yes" and "no": those are hardly ever missed, and their recordings also matched "yeah" and "huh".
const ORDERS = ['Pair', 'Mute', 'Louder', 'Skip', 'Stop', 'Pause', 'Play', 'Next'];
const SAY = ['{}, stop.', "Hey {}, what's the time?", '{}, pause the music.', '{}, close Chrome.', '{}, open YouTube.', '{}, turn the lights off.', '{}, search for a film.', '{}, restart yourself.', '{}'];
const lines = () => [...SAY.map(t => ({ text: t.replace('{}', () => His.name), name: t === '{}' })), ...ORDERS.map(w => ({ text: w, word: w }))];

const words = t => String(t).toLowerCase().replace(/['’]/g, '').match(/[\p{L}\p{N}]+/gu) || [];
const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
// How far apart two words sound: the model's own picture of each, slice by slice, stretched to fit (dynamic time warping).
function apart(a, b) {
  let row = new Array(b.length + 1).fill(Infinity); row[0] = 0;
  for (const x of a) { const next = [Infinity]; for (let j = 1; j <= b.length; j++) next.push(1 - dot(x, b[j - 1]) + Math.min(row[j], row[j - 1], next[j - 1])); row = next; }
  return row[b.length] / (a.length + b.length);
}
// 90 real people saying ten words twice: the same word from the same person is under this 9 times in 10, another word 1 in 100.
const SAME = 0.04;
function nearest(sound, list) {
  let best = SAME, word = '';
  for (const t of list) { const d = apart(sound, t.sound); if (d < best) { best = d; word = t.word; } }
  return word;
}
// Two different words that sound the same from this person would be mixed up: neither is used.
const distinct = list => list.filter(a => !list.some(b => a.word !== b.word && apart(a.sound, b.sound) < SAME));

// "Jarvis, turn the lights off." came out as "Job is turned the lights off": 'job is'. '' when it was right, or can't be told.
function misheard(line, heard) {
  const name = words(His.name), said = words(line), got = words(heard);
  if (said[0] === 'hey') { said.shift(); if (/^(?:hey|he|here|hay)$/.test(got[0])) got.shift(); }
  const rest = said.slice(name.length), near = (a, b) => a && b && (a === b || (b.length > 3 && a.startsWith(b)));
  if (!rest.length || got.join(' ').includes(name.join(' '))) return '';
  for (let i = 1; i <= 3 && i < got.length; i++) if (near(got[i], rest[0]) || (rest[1] && near(got[i + 1], rest[1]))) {
    const as = got.slice(0, i).join(' '), a = as.replace(/ /g, ''), b = name.join('');
    return His.apart(a, b) <= Math.max(a.length, b.length) / 2 ? as : '';
  }
  return '';
}
// Those spellings are ordinary words too, so they only count at the very start and straight before an order or a question.
function named(names) {
  if (!names?.length) return t => t;
  const r = new RegExp(`^((?:hey|ok|okay|yo)[\\s,]+)?(?:${names.map(n => n.replace(/ /g, '[\\s,]+')).join('|')})[\\s,.]+(?=\\S)`, 'iu');
  return t => { const m = r.exec(t); return m && ASK.test(t.slice(m[0].length)) ? (m[1] || '') + His.name + ', ' + t.slice(m[0].length) : t; };
}

const cleanWord = w => String(w ?? '').normalize('NFC').replace(/[^\p{L}\p{M}\p{N} '’&+.-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 30);
const pack = pcm => Buffer.from(Int16Array.from(pcm, v => Math.max(-1, Math.min(1, v)) * 32767).buffer).toString('base64');
const unpack = s => { const b = Buffer.from(s, 'base64'); return Float32Array.from({ length: b.length >> 1 }, (_, i) => b.readInt16LE(i * 2) / 32767); };

// ears: stt.js. read(pcm) -> { text, short, pcm, order }, tune(what was learned), expects() = can it be told words to expect (only Nano can)?
class Calibration {
  constructor(file, ears) {
    this.file = file; this.ears = ears; this.run = null;
    let d = {}; try { d = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch {}
    const list = v => (Array.isArray(v) ? v : []);
    this.data = { his: String(d.his || ''), at: +d.at || 0, names: list(d.names).map(n => words(n).join(' ')).filter(Boolean), clips: list(d.clips).filter(c => typeof c?.word === 'string' && typeof c.pcm === 'string'), extra: list(d.extra).map(cleanWord).filter(Boolean) };
    this.tune();
  }
  // Called something else since: what was learned about the old name no longer counts, the rest does.
  tune() {
    const d = this.data, same = d.his === His.name;
    this.ears.tune({ hints: d.extra, names: same ? d.names : [], clips: d.clips.filter(c => c.word || same).map(c => ({ word: c.word || His.name, pcm: unpack(c.pcm) })) });
  }
  save() { fs.mkdirSync(path.dirname(this.file), { recursive: true }); fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.data)); fs.renameSync(this.file + '.tmp', this.file); this.tune(); }
  state() { const d = this.data; return { at: d.at, words: d.extra, renamed: !!d.at && d.his !== His.name }; }
  start() { this.run = { got: new Map() }; return { lines: lines() }; }
  async say(i, pcm) {
    const run = this.run, line = lines()[i]; if (!run || !line) return {};
    const r = await this.ears.read(pcm), lone = line.word || line.name;
    if (!r) return { again: 'I didn\'t hear anything. Check your microphone and say it again.' };
    // Another word, or half a sentence, would teach him something wrong.
    if (lone && !r.short) return { again: 'Just that one word, please.' };
    const other = lone && r.order && r.order !== line.word && ORDERS.includes(r.order) ? r.order : '';
    if (other && !run.got.get(i)?.doubt) { run.got.set(i, { doubt: true }); return { again: `That sounded like "${other.toLowerCase()}". Once more.` }; }
    const ok = words(r.text).join(' ') === words(line.text).join(' ');
    run.got.set(i, { ok, text: r.text, clip: lone ? pack(r.pcm) : '', name: lone ? '' : misheard(line.text, r.raw) });
    return { heard: r.text, ok };
  }
  done() {
    const got = [...(this.run?.got || [])].filter(([, g]) => !g.doubt); this.run = null; if (!got.length) return { error: 'Nothing was read, so nothing changed.' };
    const all = lines(), d = this.data, clips = got.filter(([, g]) => g.clip).map(([i, g]) => ({ word: all[i].word || '', pcm: g.clip }));
    // A line that was skipped keeps what was learned from it before; words they taught him themselves always stay.
    d.clips = [...d.clips.filter(c => !clips.some(n => n.word === c.word) && (c.word || d.his === His.name)), ...clips];
    d.names = [...new Set([...(d.his === His.name ? d.names : []), ...got.map(([, g]) => g.name).filter(Boolean)])].slice(-20);
    d.his = His.name; d.at = Date.now(); this.save();
    return { right: got.filter(([, g]) => g.ok).length, of: got.length, fixed: got.filter(([, g]) => !g.ok && (g.clip || g.name)).map(([i]) => all[i].text) };
  }
  // A word of their own: always one to expect, and with a recording also known by its sound when said by itself.
  async teach(raw, pcm) {
    const w = cleanWord(raw); if (!/\p{L}{2}/u.test(w)) return { error: 'Type the word first.' };
    const d = this.data, same = x => x.toLowerCase() === w.toLowerCase();
    if (!d.extra.some(same)) { if (d.extra.length >= 30) return { error: 'That\'s 30 words, the most I can keep in mind. Remove one first.' }; d.extra.push(w); }
    let r; if (pcm) { r = await this.ears.read(pcm); if (r?.short) d.clips = [...d.clips.filter(c => !same(c.word)), { word: w, pcm: pack(r.pcm) }]; }
    this.save(); return { word: w, heard: r?.text || '', inside: this.ears.expects(), alone: d.clips.some(c => same(c.word)) };
  }
  forget(raw) {
    const d = this.data, w = cleanWord(raw).toLowerCase();
    if (!w) { fs.rmSync(this.file, { force: true }); this.data = { his: '', at: 0, names: [], clips: [], extra: [] }; this.tune(); return {}; }
    const had = d.extra.length; d.extra = d.extra.filter(x => x.toLowerCase() !== w); if (had === d.extra.length) return { error: `"${raw}" is not on the list.` };
    if (!ORDERS.some(o => o.toLowerCase() === w)) d.clips = d.clips.filter(c => c.word.toLowerCase() !== w);
    this.save(); return {};
  }
}
module.exports = { Calibration, lines, misheard, named, nearest, distinct, apart, unpack };
