// Self-update. Two kinds of copy, one rule each:
//   source copy (Marky's, run from the repo folder): follows every push to main, once GitHub's tests on it pass.
//   installed copy (Jarvis Setup.exe): follows GitHub releases, installed silently.
// check() returns null or { label, id, apply() }; main.js decides when it's a good moment to apply and restart.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile, spawn } = require('child_process');

const REPO = 'MarkyADHD/jarvis', API = `https://api.github.com/repos/${REPO}`;
const run = (bin, args, opts = {}) => new Promise((ok, fail) => execFile(bin, args, { windowsHide: true, timeout: 120000, maxBuffer: 1 << 24, ...opts,
  env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } }, (e, out, err) => e ? fail(new Error(String(err || e.message).trim().slice(-400))) : ok(String(out).trim())));
const getJson = async url => {
  const r = await fetch(url, { headers: { 'User-Agent': 'jarvis-updater', Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error('GitHub answered ' + r.status);
  return r.json();
};
const newer = (a, b) => { const [x, y] = [a, b].map(v => v.split('.').map(Number)); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]; return false; };

// Tests on that push finished and none failed. A push whose tests haven't started yet simply waits for the next check.
const testsPassed = async sha => {
  const runs = (await getJson(`${API}/commits/${sha}/check-runs`)).check_runs || [];
  return runs.length > 0 && runs.every(r => r.status === 'completed' && ['success', 'neutral', 'skipped'].includes(r.conclusion));
};

async function checkSource(root, { url = `https://github.com/${REPO}.git`, passed = testsPassed, install = installDeps } = {}) {
  const git = (...a) => run('git', a, { cwd: root }), list = async (...a) => (await git(...a, '-z')).split('\0').filter(Boolean);
  const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
  // A folder that was copied rather than cloned: hook it up to GitHub at the version it holds. No file is touched.
  if (!fs.existsSync(path.join(root, '.git'))) { await git('init', '-q', '-b', 'main'); await git('remote', 'add', 'origin', url); }
  const remote = await git('config', '--get', 'remote.origin.url').catch(() => '');
  if (remote !== url && !new RegExp(`[/:]${REPO}(\\.git)?$`, 'i').test(remote)) return null;   // a fork: not ours to move
  if (await git('symbolic-ref', '--short', 'HEAD').catch(() => '') !== 'main') return null;   // someone is working on a branch
  await git('fetch', '-q', '--tags', 'origin', '+refs/heads/main:refs/remotes/origin/main');
  if (!(await git('rev-parse', '-q', '--verify', 'HEAD').catch(() => ''))) await git('reset', '-q', 'v' + version);
  const from = await git('rev-parse', 'HEAD'), to = await git('rev-parse', 'origin/main');
  if (from === to || await git('merge-base', '--is-ancestor', to, from).then(() => true, () => false)) return null;
  if (!(await passed(to))) return null;
  const label = JSON.parse(await git('show', `${to}:package.json`)).version;
  const block = why => Object.assign(new Error(why), { blocked: to });
  if (!(await git('merge-base', '--is-ancestor', from, to).then(() => true, () => false))) throw block('my folder has its own commits that are not on GitHub');
  // His edits (or Jarvis's own) are never overwritten: if the update needs a file that was changed here, stop and say so.
  const clash = async () => {
    const changed = await list('diff', '--name-only', '--no-renames', from, to), out = [];
    const differs = new Set(await list('diff', '--name-only', '--no-renames', to)), edited = new Set(await list('diff', '--name-only', '--no-renames', from));
    const loose = new Set(await list('ls-files', '--others'));
    for (const f of changed) {
      if (f === 'package-lock.json') continue;   // npm install rewrites it by itself: nobody's work, replaced in apply()
      if (loose.has(f)) { if (await git('hash-object', '--', f) !== await git('rev-parse', `${to}:${f}`).catch(() => '')) out.push(f); else await git('add', '-f', '--', f); }
      else if (edited.has(f)) { if (differs.has(f)) out.push(f); else await git('add', '-A', '--', f); }   // already identical to the update
    }
    return out;
  };
  const stop = async () => { const c = await clash(); if (c.length) throw block('files I need to replace have unreleased changes: ' + c.slice(0, 4).join(', ') + (c.length > 4 ? ` and ${c.length - 4} more` : '')); };
  await stop();
  return { label, id: to, apply: async () => {
    await stop();   // he may have edited something since the check
    const deps = async c => { const p = JSON.parse(await git('show', `${c}:package.json`)); return JSON.stringify([p.dependencies, p.devDependencies]); };
    const needDeps = await deps(from) !== await deps(to);
    await git('checkout', '-q', from, '--', 'package-lock.json').catch(() => {});
    await git('merge', '-q', '--ff-only', to);
    if (needDeps) try { await install(root); } catch (e) { await git('reset', '-q', '--keep', from); throw e; }   // old code with old packages still runs
  } };
}
// --no-save: package-lock.json must stay exactly as pushed, or it would block the next update.
const installDeps = root => run('npm install --no-save --no-audit --no-fund', [], { cwd: root, shell: true, timeout: 600000 });

async function checkRelease(current, dir, exe, { api = API } = {}) {
  const rel = await getJson(`${api}/releases/latest`), to = String(rel.tag_name).replace(/^v/, '');
  if (!/^\d+\.\d+\.\d+$/.test(to) || !newer(to, current)) return null;
  const a = (rel.assets || []).find(x => /^Jarvis.Setup.*\.exe$/i.test(x.name)), sum = /^sha256:([0-9a-f]{64})$/.exec(a?.digest || '')?.[1];
  if (!sum) return null;   // installer not uploaded yet
  // ponytail: a copy installed for all users needs an admin prompt, so it isn't updated silently; add elevation if anyone asks.
  try { const t = path.join(path.dirname(exe), '.jarvis-write-test'); fs.writeFileSync(t, ''); fs.rmSync(t); }
  catch { throw Object.assign(new Error('this copy was installed for all users, so download the new installer from github.com/' + REPO + '/releases'), { blocked: to }); }
  const file = path.join(dir, `Jarvis-Setup-${to}.exe`);
  const hash = async () => { const h = crypto.createHash('sha256'); for await (const c of fs.createReadStream(file)) h.update(c); return h.digest('hex'); };
  if (!fs.existsSync(file) || await hash() !== sum) {
    fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
    const r = await fetch(a.browser_download_url, { signal: AbortSignal.timeout(3600e3) });
    if (!r.ok) throw new Error('download failed: ' + r.status);
    await require('stream/promises').pipeline(require('stream').Readable.fromWeb(r.body), fs.createWriteStream(file));
    if (await hash() !== sum) { fs.rmSync(file, { force: true }); throw new Error('the download was damaged'); }
  }
  // The installer closes nothing itself: main.js exits right after this. --force-run starts Jarvis again when it's done.
  return { label: to, id: to, installer: true, apply: async () => { spawn(file, ['--updated', '/S', '--force-run'], { detached: true, stdio: 'ignore' }).unref(); } };
}

module.exports = { checkSource, checkRelease, newer };
