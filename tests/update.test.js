// Self-update against a real local git "GitHub" and a fake releases API.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), crypto = require('crypto');
const { execFileSync } = require('child_process');
const { checkSource, checkRelease, newer } = require('../src/main/update');

const tmp = t => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'jarvis-upd-')); t.after(() => fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 })); return d; };
const git = (cwd, ...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd, encoding: 'utf8' }).trim();
const put = (d, f, s) => fs.writeFileSync(path.join(d, f), s), get = (d, f) => fs.readFileSync(path.join(d, f), 'utf8').replace(/\r/g, '');
const pkg = (v, deps = {}) => JSON.stringify({ version: v, dependencies: deps });

// hub = the pushing side; live = a plain copied folder with no .git, like C:\AI-Agent.
function setup(t) {
  const d = tmp(t), hub = path.join(d, 'hub'), live = path.join(d, 'live'); fs.mkdirSync(hub); fs.mkdirSync(live);
  git(hub, 'init', '-q', '-b', 'main');
  for (const x of [hub, live]) { put(x, 'package.json', pkg('1.0.0')); put(x, 'a.js', 'old a\n'); put(x, 'b.js', 'old b\n'); put(x, 'package-lock.json', 'lock 1\n'); }
  git(hub, 'add', '.'); git(hub, 'commit', '-qm', 'one'); git(hub, 'tag', 'v1.0.0');
  const push = (files, v = '1.0.1', deps) => { put(hub, 'package.json', pkg(v, deps)); for (const f in files) put(hub, f, files[f]); git(hub, 'add', '.'); git(hub, 'commit', '-qm', v); };
  return { hub, live, push, check: (o = {}) => checkSource(live, { url: hub, passed: async () => true, ...o }) };
}

test('source copy: a push arrives, local edits elsewhere survive', async t => {
  const { live, push, check } = setup(t);
  assert.strictEqual(await check(), null);                 // same version: nothing to do
  put(live, 'b.js', 'my unreleased work\n'); put(live, 'notes.txt', 'mine\n');
  put(live, 'package-lock.json', 'rewritten by npm\n');
  push({ 'a.js': 'new a\n', 'c.js': 'new c\n', 'package-lock.json': 'lock 2\n' });
  assert.strictEqual(await check({ passed: async () => false }), null);   // tests on the push still running
  const u = await check(); assert.strictEqual(u.label, '1.0.1');
  assert.strictEqual(get(live, 'a.js'), 'old a\n');        // checking changes nothing
  await u.apply();
  assert.strictEqual(get(live, 'package-lock.json'), 'lock 2\n');
  assert.strictEqual(get(live, 'a.js'), 'new a\n'); assert.strictEqual(get(live, 'c.js'), 'new c\n');
  assert.strictEqual(get(live, 'b.js'), 'my unreleased work\n'); assert.strictEqual(get(live, 'notes.txt'), 'mine\n');
  assert.strictEqual(await check(), null);
});

test('source copy: unreleased edits to a file the update replaces stop it', async t => {
  const { live, push, check } = setup(t);
  await check(); put(live, 'a.js', 'my edit\n'); put(live, 'new.js', 'mine\n');
  push({ 'a.js': 'new a\n', 'new.js': 'theirs\n' });
  await assert.rejects(check(), e => !!e.blocked && /a\.js/.test(e.message) && /new\.js/.test(e.message));
  assert.strictEqual(get(live, 'a.js'), 'my edit\n'); assert.strictEqual(get(live, 'new.js'), 'mine\n');
  put(live, 'a.js', 'new a\n'); put(live, 'new.js', 'theirs\n');   // same edits as were pushed: no longer in the way
  await (await check()).apply();
  assert.strictEqual(git(live, 'status', '--porcelain'), '');
});

test('source copy: edited between check and apply, failed package install, other branch', async t => {
  const { live, push, check } = setup(t);
  await check(); push({ 'a.js': 'new a\n' }, '1.0.1', { x: '1' });
  let u = await check(); put(live, 'a.js', 'last second\n');
  await assert.rejects(u.apply()); assert.strictEqual(get(live, 'a.js'), 'last second\n');
  put(live, 'a.js', 'old a\n'); put(live, 'b.js', 'mine\n');
  u = await check({ install: async () => { throw new Error('npm broke'); } });
  await assert.rejects(u.apply(), /npm broke/);
  assert.strictEqual(get(live, 'a.js'), 'old a\n'); assert.strictEqual(get(live, 'b.js'), 'mine\n');   // rolled back, edit kept
  git(live, 'checkout', '-qb', 'work'); assert.strictEqual(await check(), null);
});

test('installed copy: newer release is downloaded and verified', async t => {
  const dir = path.join(tmp(t), 'updates'), body = Buffer.from('installer'); let sum = crypto.createHash('sha256').update(body).digest('hex'), tag = 'v1.10.0', hits = 0;
  const srv = http.createServer((q, r) => { if (q.url === '/f') { hits++; return r.end(body); }
    r.end(JSON.stringify({ tag_name: tag, assets: [{ name: 'Jarvis.Setup.1.10.0.exe', digest: 'sha256:' + sum, browser_download_url: `http://127.0.0.1:${srv.address().port}/f` }] })); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r)); t.after(() => srv.close());
  const check = v => checkRelease(v, dir, path.join(path.dirname(dir), 'Jarvis.exe'), { api: 'http://127.0.0.1:' + srv.address().port });
  assert.strictEqual(await check('1.10.0'), null);
  assert.strictEqual((await check('1.9.9')).label, '1.10.0'); await check('1.9.9'); assert.strictEqual(hits, 1);   // kept, not fetched again
  sum = '0'.repeat(64); await assert.rejects(check('1.9.9'), /damaged/); assert.deepStrictEqual(fs.readdirSync(dir), []);
  tag = 'nightly'; assert.strictEqual(await check('1.9.9'), null);
  assert.ok(newer('3.10.0', '3.9.9') && !newer('3.2.9', '3.2.10') && !newer('1.0.0', '1.0.0'));
});
