// Memory vault (ai-memory-vault style): plain markdown notes, one per topic, in a folder
// Obsidian can open but doesn't need. Each memory is a bullet: "- [importance] text".
// Index.md is the boot note loaded every session; other notes are pulled in on demand (pc.js recall).
const fs = require('fs');
const path = require('path');

const DIR = process.env.JARVIS_VAULT || 'E:/JarvisMemory/Vault';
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

function add(kind, importance, text) {
  if (all().some(m => norm(m.text) === norm(text))) return false;
  fs.mkdirSync(DIR, { recursive: true });
  const f = noteFile(kind[0].toUpperCase() + kind.slice(1));
  if (!fs.existsSync(f)) fs.writeFileSync(f, `# ${path.basename(f, '.md')}\n\n`);
  fs.appendFileSync(f, `- [${importance}] ${text.replace(/\s+/g, ' ')}\n`);
  return true;
}

// A note name returns the whole note; anything else returns bullets containing every word.
function recall(q) {
  const hit = notes().find(n => norm(n) === norm(q));
  if (hit) return read(hit);
  const words = norm(q).split(' ').filter(Boolean);
  const found = all().filter(m => words.every(w => norm(m.text).includes(w)));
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

// Business manager: the site folder he pointed Jarvis at, from "- [n] Website folder: <path>" in Business.md.
const website = () => (/Website folder: (.+)$/m.exec(read('Business')) || [])[1]?.trim() || null;

// Boot context: Index.md + the most important bullets + what other notes exist.
function boot(limit = 40) {
  const top = all().sort((a, b) => b.importance - a.importance).slice(0, limit).map(m => `- ${m.text}`).join('\n');
  const biz = ['Business', 'Goals', 'Tasks'].map(n => read(n).trim()).filter(Boolean).join('\n\n');
  return [read('Index').trim(), top, biz && 'His business (profile, goals, open tasks):\n' + biz, `Other notes in the vault (pull one with pc.js recall <note>): ${notes().filter(n => n !== 'Index').join(', ')}`]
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
const EMPTY = { all: [], boot: '', website: null };
const cached = dataDir => { try { return { ...EMPTY, ...JSON.parse(fs.readFileSync(path.join(dataDir, 'vault-cache.json'), 'utf8')) }; } catch { return { ...EMPTY }; } };
function snapshot(dataDir, ms = 5000, script = __filename) {
  return new Promise(ok => {
    const giveUp = why => { clearTimeout(t); ok({ ...cached(dataDir), error: why }); };
    // Own timer, not just execFile's: a process stuck on a bad disk can't be killed until the disk answers.
    const t = setTimeout(() => { child.kill(); giveUp(`no answer in ${ms / 1000}s`); }, ms);
    const child = require('child_process').execFile(process.execPath, [script, '--snapshot', dataDir],
      { windowsHide: true, maxBuffer: 32 << 20, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } }, (err, out, se) => {
        let s; try { s = JSON.parse(out); } catch {}
        if (err || !s) return giveUp(String(se || err?.message || 'unreadable').trim().split('\n').find(l => /Error/.test(l)) || 'failed');
        clearTimeout(t); fs.writeFile(path.join(dataDir, 'vault-cache.json'), JSON.stringify(s), () => {}); ok(s);
      });
  });
}

module.exports = { DIR, all, add, recall, boot, migrate, done, website, cached, snapshot };

if (require.main === module && process.argv[2] === '--snapshot') {
  const dataDir = process.argv[3];
  // Legacy Python memory locations (read-only import), then the one-time move into the vault.
  require('./store').create(dataDir).importLegacy(['E:/JarvisMemory/jarvis_memory.jsonl', 'E:/JarvisMemory/jarvis_long_memory_v2.jsonl', 'C:/AI-Agent/JarvisMemory/jarvis_long_memory_v2.jsonl']);
  migrate(path.join(dataDir, 'memories.jsonl'));
  // Throws if the folder or any note can't be read, so a half-dead drive never overwrites the good copy with blanks.
  for (const f of fs.readdirSync(DIR)) if (f.endsWith('.md')) fs.readFileSync(path.join(DIR, f));
  process.stdout.write(JSON.stringify({ all: all(), boot: boot(), website: website() }));
} else
if (require.main === module) {   // self-check: node src/main/vault.js
  const assert = require('assert'), os = require('os');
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
