const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const { spawnSync } = require('child_process');
const { Show } = require('../src/main/show'), store = require('../src/main/store'), { actions } = require('../src/main/localtools'), { PERSONA } = require('../src/main/claude');
const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'show-'));

test('a picture is copied, so the chat keeps it when the original goes', async () => {
  const d = tmp(), f = path.join(d, 'my cat.gif'), s = new Show(path.join(d, 'pics')); fs.writeFileSync(f, GIF);
  const a = await s.run(`"${f}" ;; Here's the cat`), b = await s.run(f); fs.rmSync(f);
  assert.equal(a.text, "Here's the cat"); assert.equal(b.text, 'my cat.gif');
  assert.equal(await s.read(a.pic), 'data:image/gif;base64,' + GIF.toString('base64'));
});
test('only his own pictures can be read back', async () => {
  const d = tmp(), s = new Show(path.join(d, 'pics')); fs.writeFileSync(path.join(d, 'settings.json'), '{}'); fs.writeFileSync(path.join(d, 'x.png'), 'x');
  for (const id of ['../settings.json', '..\\x.png', '../x.png', 'settings.json', '', null, {}, 'gone.png']) assert.equal(await s.read(id), null, String(id));
});
test('old pictures make room, the newest 100 stay', async () => {
  const d = tmp(), s = new Show(d); fs.writeFileSync(path.join(d, '0old.gif'), GIF); let last; for (let i = 0; i < 100; i++) last = s.keep(GIF, '.gif');
  assert.equal(fs.readdirSync(d).length, 100); assert.ok(!fs.existsSync(path.join(d, '0old.gif'))); assert.ok(await s.read(last));
});
test('says plainly what it cannot show', async () => {
  const d = tmp(), s = new Show(d); fs.writeFileSync(path.join(d, 'a.mp4'), 'x');
  await assert.rejects(s.run(path.join(d, 'a.mp4')), /not \.mp4 files/); await assert.rejects(s.run(path.join(d, 'no.png')), /there is no file/);
  await assert.rejects(s.run(d), /no index\.html/); await assert.rejects(s.run(' ;; hi'), /^Error: show </);
});
test('the chat history remembers which message had a picture', () => {
  const db = store.create(tmp()); db.addChat('jarvis', 'hi'); db.addChat('jarvis', 'cat', 'a1.gif');
  assert.deepEqual(db.chat().map(m => m.pic), [undefined, 'a1.gif']);
});
test('every brain is told about it, ongoing jobs are not allowed it', () => {
  assert.ok(actions(PERSONA).short.some(l => /^show .*puts a picture in the chat/.test(l)));
  const r = spawnSync(process.execPath, [require.resolve('../src/tools/pc.js'), 'show', 'x.png'], { env: { ...process.env, JARVIS_JOB: 'x' }, encoding: 'utf8' });
  assert.equal(r.status, 1); assert.match(r.stderr, /not available to an ongoing job/);
});
