// Finds old chats and memories without needing the exact words: best match first, word endings and small typos forgiven.
// Runs on this PC with no AI, so it costs nothing and works with any brain.
const STOP = new Set('a an and are about as at be been but by can could did do does for from had has have he her him his how i if in is it its jarvis just me my of on or our said say she should so sir some talk talked tell that the their them then there they this to told up us was we were what when where which who why will with would you your remember'.split(' '));
const stem = w => { const r = w.replace(/(?:'s|ies|ing|ed|es|s)$/, m => m === 'ies' ? 'y' : ''); return (r.length >= 3 ? r : w).replace(/([^aeiouls])\1$/, '$1').replace(/e$/, ''); };
const words = t => (String(t).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').match(/[\p{L}\p{N}]+/gu) || []).filter(w => !STOP.has(w)).map(stem);
// One letter wrong, missing or extra, in words long enough for that to mean something.
function near(a, b) {
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1 || a[0] !== b[0]) return false;
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i);
}
const like = (q, w) => q === w ? 1 : q.length >= 4 && (w.startsWith(q) || (w.length >= 4 && q.startsWith(w))) ? 0.7 : near(q, w) ? 0.5 : 0;

// docs: strings. Returns [{ i, score }], best first (BM25: rare words count for more, long texts for a little less).
function rank(docs, query) {
  const qs = [...new Set(words(query))]; if (!qs.length) return [];
  const ds = docs.map(words), avg = ds.reduce((n, d) => n + d.length, 0) / (ds.length || 1) || 1;
  const tf = ds.map(d => qs.map(q => { const hits = d.map(w => like(q, w)); return hits.reduce((a, b) => a + b, 0); }));
  const idf = qs.map((_, k) => { const n = tf.filter(t => t[k]).length; return Math.log(1 + (ds.length - n + 0.5) / (n + 0.5)); });
  return tf.map((t, i) => ({ i, score: t.reduce((s, f, k) => s + idf[k] * f * 2.2 / (f + 1.2 * (0.25 + 0.75 * ds[i].length / avg)), 0) * (t.filter(Boolean).length / qs.length) }))
    .filter(x => x.score > 0).sort((a, b) => b.score - a.score || b.i - a.i);
}

// "mugs last week" -> { q: 'mugs', from, to }. Local days; no time words = everything.
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
function when(raw, now = new Date()) {
  const day = n => new Date(now.getFullYear(), now.getMonth(), now.getDate() + n), mon = -((now.getDay() + 6) % 7), dow = d => -(((now.getDay() - DAYS.indexOf(d.toLowerCase()) + 6) % 7) + 1);
  const at = s => new Date(s + 'T00:00:00'), next = d => new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  const rules = [[/\btoday\b/i, () => [day(0), day(1)]], [/\b(?:yesterday|last night)\b/i, () => [day(-1), day(0)]],
    [/\bthis week\b/i, () => [day(mon), day(1)]], [/\blast week\b/i, () => [day(mon - 7), day(mon)]],
    [/\bthis month\b/i, () => [new Date(now.getFullYear(), now.getMonth(), 1), day(1)]], [/\blast month\b/i, () => [new Date(now.getFullYear(), now.getMonth() - 1, 1), new Date(now.getFullYear(), now.getMonth(), 1)]],
    [/\b(?:in the )?(?:last|past) (\d{1,3}) days?\b/i, m => [day(-m[1]), day(1)]],
    [/\b(?:on |last )?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i, m => [day(dow(m[1])), day(dow(m[1]) + 1)]],
    [/\bsince (\d{4}-\d\d-\d\d)\b/i, m => [at(m[1]), day(1)]], [/\b(?:on )?(\d{4}-\d\d-\d\d)\b/i, m => [at(m[1]), next(at(m[1]))]]];
  for (const [re, f] of rules) { const m = re.exec(raw); if (m) { const [from, to] = f(m); return { q: raw.replace(m[0], ' ').trim(), from, to }; } }
  return { q: raw.trim() };
}

// chat: [{ role, text, at }]. A question and its answer are one thing, so half a conversation is never what comes back.
const cut = (s, n) => (s = String(s).replace(/\s+/g, ' ').trim()).length > n ? s.slice(0, n) + '...' : s;
function chats(chat, raw, { now = new Date(), max = 6 } = {}) {
  const { q, from, to } = when(raw, now), turns = [];
  for (const m of chat) {
    const t = new Date(m.at); if (typeof m.text !== 'string' || isNaN(t) || (from && (t < from || t >= to))) continue;
    if (m.role === 'user' || !turns.length) turns.push({ at: t, ms: [m] }); else turns.at(-1).ms.push(m);
  }
  const asked = words(q).length > 0, hits = asked ? rank(turns.map(t => t.ms.map(m => m.text).join(' ')), q).slice(0, max).map(x => turns[x.i]).sort((a, b) => a.at - b.at)
    : from ? turns.slice(-15) : [];
  return hits.map(t => `[${t.at.toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}] ${t.ms.slice(0, 4).map(m => `${m.role === 'user' ? 'Him' : 'You'}: ${cut(m.text, asked ? 350 : 160)}`).join(' | ')}`).join('\n');
}
module.exports = { rank, chats, when, words };
