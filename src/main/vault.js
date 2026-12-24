// Memory vault (ai-memory-vault style): plain markdown notes, one per topic, in a folder
// Obsidian can open but doesn't need. Each memory is a bullet: "- [importance] text".
// Index.md is the boot note loaded every session; other notes are pulled in on demand (pc.js recall).
const fs = require('fs');
const path = require('path');
const os = require('os');

// Memory folder: Settings > Memory folder (settings.json memoryDir), else JarvisMemory in his user folder. It used to be
// fixed to E:, until that drive died (23 Dec 2026).
const DATA = path.join(process.env.JARVIS_USER_DATA || path.join(process.env.APPDATA || os.homedir(), 'jarvis'), 'data');
const saved = () => { try { return JSON.parse(fs.readFileSync(path.join(DATA, 'settings.json'), 'utf8')).memoryDir; } catch { return ''; } };
const root = () => saved() || path.join(os.homedir(), 'JarvisMemory');
const ROOT = root();
const DIR = process.env.JARVIS_VAULT || path.join(ROOT, 'Vault');
const LINE = /^- \[(\d+)\] (.+)$/;
const norm = t => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const noteFile = name => path.join(DIR, name.replace(/[^\w -]/g, '').trim() + '.md');
const notes = () => { try { return fs.readdirSync(DIR).filter(f => f.endsWith('.md')).map(f => f.slice(0, -3)); } catch { return []; } };
const read = name => { try { return fs.readFileSync(noteFile(name), 'utf8'); } catch { return ''; } };

function all() {
  return notes().flatMap(kind => read(kind).split(/\r?\n/).flatMap(l => {
    const m = LINE.exec(l); return m ? [{ kind, importance: +m[1], text: m[2] }] : [];
  }));
}

// Routines he has taught ("When he says bedtime: ...") live in one note and are always in the boot context, whatever else is
// saved. One set of words has one routine, so saving it again replaces it.
const says = t => norm(t.split(':')[0]);
function add(kind, importance, text) {
  if (all().some(m => norm(m.text) === norm(text))) return false;
  fs.mkdirSync(DIR, { recursive: true });
  const f = noteFile(kind[0].toUpperCase() + kind.slice(1));
  if (/^routine$/i.test(kind)) drop('Routine', t => says(t) === says(text));
  if (!fs.existsSync(f)) fs.writeFileSync(f, `# ${path.basename(f, '.md')}\n\n`);
  fs.appendFileSync(f, `- [${importance}] ${text.replace(/\s+/g, ' ')}\n`);
  return true;
}

// A note name returns the whole note; anything else the best matching bullets, exact words not needed (search.js).
function recall(q) {
  const hit = notes().find(n => norm(n) === norm(q));
  if (hit) return read(hit);
  const mem = all(), found = require('./search').rank(mem.map(m => `${m.kind} ${m.text}`), q).slice(0, 15).map(x => mem[x.i]);
  return found.length ? found.map(m => `- (${m.kind}) ${m.text}`).join('\n') : `nothing on "${q}". Notes: ${notes().join(', ')}`;
}

// Drop every bullet in a note containing all the words (tasks/goals marked done). Returns how many went.
function done(kind, q) {
  const words = norm(q).split(' ').filter(Boolean), f = noteFile(kind);
  if (!words.length || !fs.existsSync(f)) return 0;
  const lines = read(kind).split(/\r?\n/), keep = lines.filter(l => !(LINE.test(l) && words.every(w => norm(l).includes(w))));
  fs.writeFileSync(f, keep.join('\n'));
  return lines.length - keep.length;
}

// Takes out the bullets of a note that match, and returns them.
function drop(kind, match) {
  const lines = read(kind).split(/\r?\n/), hit = l => { const m = LINE.exec(l); return !!m && match(m[2]); }, gone = lines.filter(hit);
  if (gone.length) fs.writeFileSync(noteFile(kind), lines.filter(l => !hit(l)).join('\n'));
  return gone.map(l => LINE.exec(l)[2]);
}
// "forget bedtime routine": the memories with all of those words in them (or in the note's name). Vague words wipe nothing.
function forget(q) {
  const words = norm(q).split(' ').filter(w => w && !/^(the|a|an|my|his|about|that|when|he|i|says?|of|to|routines?)$/.test(w)), only = /\broutines?\b/i.test(q);
  if (!words.length) throw new Error('forget <words from the memory>');
  const match = kind => t => { const has = norm(kind + ' ' + t).split(' '); return words.every(w => has.includes(w)); };
  const find = ks => all().filter(m => ks.includes(m.kind) && match(m.kind)(m.text));
  let kinds = only ? ['Routine'] : notes(), hits = find(kinds); if (!hits.length) hits = find(kinds = notes());   // an old one, saved as an ordinary memory
  if (!hits.length) throw new Error(`no memory has all of those words. ${only ? 'His routines:\n' + routines() : 'Closest:\n' + recall(q)}`);
  if (hits.length > 3) throw new Error(`that fits ${hits.length} memories; use more words from the one he means:\n${hits.slice(0, 10).map(m => '- ' + m.text).join('\n')}`);
  return kinds.flatMap(k => drop(k, match(k)));
}
const routines = () => all().filter(m => m.kind === 'Routine').map(m => '- ' + m.text).join('\n');

// Business manager: the site folder he pointed Jarvis at, from "- [n] Website folder: <path>" in Business.md.
const website = () => (/Website folder: (.+)$/m.exec(read('Business')) || [])[1]?.trim() || null;

// Everything about his business, for the ongoing jobs (jobs.js): not the rest of his memories.
const business = () => ['Business', 'Goals', 'Tasks'].map(n => read(n).trim()).filter(Boolean).join('\n\n');

// Boot context: Index.md + the most important bullets + what other notes exist.
function boot(limit = 40) {
  const mine = routines(), top = all().filter(m => m.kind !== 'Routine').sort((a, b) => b.importance - a.importance).slice(0, limit).map(m => `- ${m.text}`).join('\n');
  const biz = business();
  return [mine && 'Routines he taught you (when he says the words, do every step):\n' + mine, read('Index').trim(), top, biz && 'His business (profile, goals, open tasks):\n' + biz, `Other notes in the vault (pull one with pc.js recall <note>): ${notes().filter(n => n !== 'Index').join(', ')}`]
    .filter(Boolean).join('\n\n');
}

// One-time move from memories.jsonl. The jsonl is copied to a .bak first and left in place.
function migrate(jsonl) {
  if (notes().length || !fs.existsSync(jsonl)) return 0;
  fs.copyFileSync(jsonl, jsonl + '.pre-vault.bak');
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(noteFile('Index'), '# Index\n\nBoot note: read every session. Keep it short: who he is, what matters now.\n\n');
  let n = 0;
  for (const l of fs.readFileSync(jsonl, 'utf8').split('\n').filter(Boolean)) {
    try { const r = JSON.parse(l); if (r.text && add(r.kind || 'fact', Math.min(10, r.importance ?? 6), r.text)) n++; } catch {}
  }
  return n;
}

// The app reads the vault through here, never directly: the work happens in a child process with a time limit, so a dying
// drive can't freeze Jarvis (23 Dec 2026: E: threw hardware errors and he hung until Windows closed him). The last good
// copy is kept in dataDir and used whenever the drive is missing, broken or slow.
const EMPTY = { all: [], boot: '', website: null, business: '' };
const cached = dataDir => { try { return { ...EMPTY, ...JSON.parse(fs.readFileSync(path.join(dataDir, 'vault-cache.json'), 'utf8')) }; } catch { return { ...EMPTY }; } };
// One vault job in a child process. Own timer, not just execFile's: a process stuck on a bad disk can't be killed until
// the disk answers. Rejects on failure or no answer.
const run = (args, ms, script = __filename) => new Promise((ok, fail) => {
  const t = setTimeout(() => { child.kill(); fail(new Error(`no answer in ${ms / 1000}s`)); }, ms);
  const child = require('child_process').execFile(process.execPath, [script, ...args],
    { windowsHide: true, maxBuffer: 32 << 20, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } }, (err, out, se) => {
      clearTimeout(t); let r; try { r = JSON.parse(out); } catch {}
      if (err || !r) return fail(new Error(String(se || err?.message || 'unreadable').trim().split('\n').find(l => /Error/.test(l)) || 'failed'));
      ok(r);
    });
});
const snapshot = (dataDir, ms = 5000, script) => run(['--snapshot', dataDir], ms, script).then(s => {
  fs.writeFile(path.join(dataDir, 'vault-cache.json'), JSON.stringify(s), () => {}); return s;
}, e => ({ ...cached(dataDir), error: e.message }));

// Adds everything in one memory folder to another: missing notes are copied, notes both have gain the lines they lack.
// The source is only read. Also how files recovered from a dead drive get merged in: node src/main/vault.js --merge <from> <to>
function merge(from, to) {
  const src = path.join(from, 'Vault'), dst = path.join(to, 'Vault'), files = fs.readdirSync(src).filter(f => f.endsWith('.md'));
  const lines = f => fs.readFileSync(f, 'utf8').split(/\r?\n/).filter(l => l.trim());
  const key = l => norm(l.replace(LINE, '- $2')) || l.trim();
  fs.mkdirSync(dst, { recursive: true });
  for (const f of files) {
    const s = path.join(src, f), d = path.join(dst, f);
    if (!fs.existsSync(d)) { fs.copyFileSync(s, d); continue; }
    const have = new Set(lines(d).map(key)), add = lines(s).filter(l => !have.has(key(l)));
    if (add.length) fs.appendFileSync(d, (fs.readFileSync(d, 'utf8').endsWith('\n') ? '' : '\n') + add.join('\n') + '\n');
  }
  const kl = path.join('elgato', 'keylights.json');
  if (fs.existsSync(path.join(from, kl)) && !fs.existsSync(path.join(to, kl))) { fs.mkdirSync(path.join(to, 'elgato'), { recursive: true }); fs.copyFileSync(path.join(from, kl), path.join(to, kl)); }
  for (const f of files) {   // prove it before anyone switches over
    const have = new Set(lines(path.join(dst, f)).map(key)), lost = lines(path.join(src, f)).filter(l => !have.has(key(l)));
    if (lost.length) throw new Error(`${f}: ${lost.length} line(s) did not copy`);
  }
  return files.length;
}
// Rebuilds notes from the last good copy, for when the old folder can't be read any more.
function seed(mems, vaultDir) {
  fs.mkdirSync(vaultDir, { recursive: true });
  const by = {}; for (const m of mems) (by[m.kind] ||= []).push(`- [${m.importance}] ${m.text}`);
  for (const [k, ls] of Object.entries(by)) { const f = path.join(vaultDir, k + '.md'); if (!fs.existsSync(f)) fs.writeFileSync(f, `# ${k}\n\n${ls.join('\n')}\n`); }
}
// Settings > Memory folder. Copies (never deletes) the current folder; falls back to the last good copy if it can't be read.
async function moveTo(dataDir, to, ms = 30000) {
  const from = root();
  if (path.resolve(from).toLowerCase() === path.resolve(to).toLowerCase()) return { same: true };
  try { return await run(['--merge', from, to], ms); }
  catch (e) { return { ...(await run(['--seed', dataDir, to], ms)), error: e.message }; }
}

module.exports = { DIR, ROOT, root, all, add, recall, forget, boot, migrate, done, website, business, cached, snapshot, merge, moveTo };

const [cmd, a, b] = process.argv.slice(2), isMain = require.main === module;
if (isMain && cmd === '--snapshot') {
  fs.mkdirSync(DIR, { recursive: true });   // throws if the drive is gone
  if (!fs.readdirSync(DIR).some(f => f.endsWith('.md'))) seed(cached(a).all, DIR);   // an empty folder: put the last good copy back
  migrate(path.join(a, 'memories.jsonl'));
  // Throws if any note can't be read, so a half-dead drive never overwrites the good copy with blanks.
  for (const f of fs.readdirSync(DIR)) if (f.endsWith('.md')) fs.readFileSync(path.join(DIR, f));
  process.stdout.write(JSON.stringify({ all: all(), boot: boot(), website: website(), business: business() }));
} else if (isMain && cmd === '--merge') process.stdout.write(JSON.stringify({ notes: merge(a, b) }));
else if (isMain && cmd === '--seed') { seed(cached(a).all, path.join(b, 'Vault')); process.stdout.write(JSON.stringify({ seeded: cached(a).all.length })); }
else if (require.main === module) {   // self-check: node src/main/vault.js
  const assert = require('assert');
  process.env.JARVIS_VAULT = fs.mkdtempSync(path.join(os.tmpdir(), 'vault-'));
  delete require.cache[__filename]; const v = require(__filename);
  const j = path.join(process.env.JARVIS_VAULT, '..', `m-${Date.now()}.jsonl`);
  fs.writeFileSync(j, JSON.stringify({ kind: 'identity', importance: 8, text: 'He is MarkyADHD.' }) + '\n');
  assert.strictEqual(v.migrate(j), 1);
  assert.ok(fs.existsSync(j + '.pre-vault.bak'));
  assert.strictEqual(v.add('fact', 5, 'Likes Spotify'), true);
  assert.strictEqual(v.add('fact', 5, 'likes spotify!'), false);
  assert.match(v.recall('spotify'), /Likes Spotify/);
  assert.match(v.recall('identity'), /MarkyADHD/);
  assert.match(v.boot(), /He is MarkyADHD[\s\S]*Other notes.*Fact/);
  v.add('tasks', 7, 'Fix the contact form'); v.add('business', 9, 'Website folder: C:/site');
  assert.match(v.boot(), /His business[\s\S]*contact form/);
  assert.strictEqual(v.website(), 'C:/site');
  assert.strictEqual(v.done('Tasks', 'contact form'), 1);
  assert.doesNotMatch(v.recall('Tasks'), /contact/);
  console.log('vault ok');
}
