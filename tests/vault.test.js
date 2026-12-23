const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path');
const vault = require('../src/main/vault');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'jv-'));

test('vault snapshot reads the notes, and falls back to the last good copy when the drive is gone', async () => {
  const notes = tmp(), data = tmp(), old = process.env.JARVIS_VAULT;
  fs.writeFileSync(path.join(notes, 'Fact.md'), '# Fact\n\n- [5] Likes Spotify\n');
  process.env.JARVIS_VAULT = notes;
  try {
    const s = await vault.snapshot(data, 20000);
    assert.equal(s.error, undefined); assert.ok(s.all.some(m => m.text === 'Likes Spotify')); assert.match(s.boot, /Likes Spotify/);
    await new Promise(r => setTimeout(r, 100));
    process.env.JARVIS_VAULT = path.join(notes, 'Fact.md', 'unreachable');
    const gone = await vault.snapshot(data, 20000);
    assert.ok(gone.error); assert.ok(gone.all.some(m => m.text === 'Likes Spotify'));
  } finally { if (old === undefined) delete process.env.JARVIS_VAULT; else process.env.JARVIS_VAULT = old; }
});

test('a drive that never answers does not block the app', async () => {
  const data = tmp(), stuck = path.join(data, 'stuck.js');
  fs.writeFileSync(path.join(data, 'vault-cache.json'), JSON.stringify({ all: [{ text: 'kept' }], boot: 'kept', website: null }));
  fs.writeFileSync(stuck, 'Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 15000)');
  let ticks = 0; const beat = setInterval(() => ticks++, 20), t0 = Date.now();
  const s = await vault.snapshot(data, 600, stuck); clearInterval(beat);
  assert.ok(Date.now() - t0 < 3000); assert.ok(ticks > 10); assert.match(s.error, /no answer/); assert.equal(s.boot, 'kept');
});

test('merging adds what is missing, keeps what is there, and never touches the source', () => {
  const from = tmp(), to = tmp(), w = (d, f, s) => { fs.mkdirSync(path.join(d, 'Vault'), { recursive: true }); fs.writeFileSync(path.join(d, 'Vault', f), s); };
  w(from, 'Fact.md', '# Fact\n\n- [5] Likes Spotify\n- [7] Plays Fortnite\n'); w(from, 'Goals.md', '# Goals\n\n- [8] Ship v4\n');
  w(to, 'Fact.md', '# Fact\n\n- [9] likes spotify!\n- [6] Has a GoXLR');
  assert.equal(vault.merge(from, to), 2); vault.merge(from, to);   // twice: no duplicates
  const got = fs.readFileSync(path.join(to, 'Vault', 'Fact.md'), 'utf8');
  assert.equal(got.match(/spotify/gi).length, 1); assert.equal(got.match(/Fortnite/g).length, 1); assert.match(got, /GoXLR\n- \[7\]/);
  assert.match(fs.readFileSync(path.join(to, 'Vault', 'Goals.md'), 'utf8'), /Ship v4/);
  assert.equal(fs.readFileSync(path.join(from, 'Vault', 'Fact.md'), 'utf8').includes('GoXLR'), false);
});

test('changing the folder when the old one is unreadable uses the last good copy', async () => {
  const user = tmp(), to = path.join(tmp(), 'JarvisMemory'), data = path.join(user, 'data');
  fs.mkdirSync(data);
  fs.writeFileSync(path.join(data, 'settings.json'), JSON.stringify({ memoryDir: path.join(user, 'gone') }));
  fs.writeFileSync(path.join(data, 'vault-cache.json'), JSON.stringify({ all: [{ kind: 'Fact', importance: 5, text: 'kept' }] }));
  const code = `require(${JSON.stringify(require.resolve('../src/main/vault'))}).moveTo(${JSON.stringify(data)}, ${JSON.stringify(to)}).then(r => console.log(JSON.stringify(r)))`;
  const env = { ...process.env, JARVIS_USER_DATA: user }; delete env.JARVIS_VAULT;
  const r = JSON.parse(require('child_process').execFileSync(process.execPath, ['-e', code], { env }));
  assert.ok(r.error); assert.equal(r.seeded, 1);
  assert.match(fs.readFileSync(path.join(to, 'Vault', 'Fact.md'), 'utf8'), /- \[5\] kept/);
});
