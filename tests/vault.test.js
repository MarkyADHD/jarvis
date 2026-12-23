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
