// Tools Jarvis builds into himself when he can't do something yet: one Node file each, used as ordinary pc.js actions, so
// every brain has them. They live with his data, not in the app's folder, so an update never touches them or trips over them.
// A new or changed tool is a draft until `tool check` has run it for real; only then does it replace the old one and get listed.
const fs = require('fs'), path = require('path'), os = require('os'), { execFile } = require('child_process');
const dir = () => path.join(process.env.APPDATA || os.homedir(), 'jarvis', 'data', 'tools'), PC = path.join(__dirname, '..', 'tools', 'pc.js');
const live = n => path.join(dir(), n + '.js'), draft = n => path.join(dir(), 'drafts', n + '.js');
const read = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
const builtin = n => require('../tools/pc').BUILTIN.has(n);
const named = s => {
  const n = String(s || '').trim().toLowerCase();
  if (!/^[a-z][a-z0-9-]{1,23}$/.test(n)) throw new Error('a tool name is one word: small letters, digits and dashes, such as parcel');
  if (builtin(n)) throw new Error(`"${n}" is already one of your actions; pick another name`);
  return n;
};
// The two comment lines at the top of a tool are how he knows, in every later chat, that he has it and how it works.
const head = (code, n) => {
  const get = k => (new RegExp(`^//\\s*${k}:\\s*(.+)$`, 'mi').exec(code)?.[1] || '').replace(/\s+/g, ' ').trim().slice(0, 300), use = get('use'), about = get('about');
  return use.split(' ')[0].toLowerCase() === n && about ? { name: n, use, about } : null;
};
const list = () => { try { return fs.readdirSync(dir()).filter(f => /^[a-z][\w-]*\.js$/.test(f)).map(f => f.slice(0, -3)).filter(n => !builtin(n)).map(n => head(read(live(n)), n)).filter(Boolean); } catch { return []; } };
// For his instructions, in the same shape as the built-in actions there.
const lines = () => { const l = list(); return l.length ? '\nTools you built into yourself:\n' + l.map(t => `  node src/tools/pc.js ${t.use}   (${t.about})`).join('\n') : ''; };

const start = n => `// use: ${n} <words>
// about: what it does and when to use it, in one sentence
module.exports = async (words, jarvis) => {
  return 'what happened, in plain words';
};
`;
const HOW = (n, f) => `Write the tool in this file: ${f}
This is what is in it now; replace the middle and keep its shape, with the two // lines first:
${read(f)}
- Plain Node 22 JavaScript, one file, no packages to install. fetch and Node's own modules are there; for Windows things run powershell.exe with execFile (windowsHide: true).
- Keep the two comment lines at the top true: "use:" starts with ${n}, "about:" says when to use it.
- It gets his words as one string and returns a short text saying what really happened. On any problem throw an Error that says what is wrong; never return made-up results.
- await jarvis.key() is the saved key or password for this tool. Needs one? Run tool key ${n}: a box opens on his screen for him to paste it in. He never tells it to you, and it never goes in the file.
- await jarvis.pc('phone', 'text') runs any of your other actions. jarvis.folder is a folder it can keep files in.
- If it sends, buys, posts or deletes something, make it do all but that last step when the words start with "test".
Then run: tool check ${n} ;; <example words>. That runs it for real and builds it in if it works. If it fails, fix the file and check again.`;

// Runs a tool in this process (pc.js, started for just this). JARVIS_DRAFT names the one being checked.
const file = n => process.env.JARVIS_DRAFT === n ? draft(n) : live(n), has = n => /^[a-z][a-z0-9-]{1,23}$/.test(n) && fs.existsSync(file(n));
async function run(n, words, pc) {
  const folder = path.join(dir(), n), tool = require(file(n)), go = tool.default || tool;
  if (typeof go !== 'function') throw new Error('the file must set module.exports to a function');
  fs.mkdirSync(folder, { recursive: true });
  const out = await go(words, { folder, pc, key: () => require('./bridge').call(path.dirname(dir()), 'tool.key', [n]) });
  if (out == null || out === '') throw new Error('it returned nothing, so there is no telling whether it worked');
  return typeof out === 'string' ? out : JSON.stringify(out, null, 1);
}

async function check(n, words) {
  const f = draft(n), code = read(f);
  if (!code) throw new Error(`nothing to check; start with: tool new ${n}`);
  if (code === start(n)) throw new Error(`the tool is still empty; write it first, in ${f}`);
  if (!head(code, n)) throw new Error(`the file must start with these two lines, slashes included:\n// use: ${n} <words>\n// about: what it does and when to use it\nAdd them at the top of ${f} and check again.`);
  const no = require('./localtools').forbidden(code); if (no) throw new Error(no);
  const out = await new Promise((ok, fail) => execFile(process.execPath, [PC, n, words], { env: { ...process.env, JARVIS_DRAFT: n }, cwd: path.join(__dirname, '..', '..'), windowsHide: true, timeout: 60000, maxBuffer: 8 << 20 },
    (e, o, se) => e ? fail(new Error(`it does not work yet: ${e.killed ? 'no answer after a minute' : String(se || e.message).trim().slice(-900)}\nFix ${f} and check again.`)) : ok(String(o).trim())));
  if (fs.existsSync(live(n))) fs.renameSync(live(n), live(n) + '.old');
  fs.renameSync(f, live(n));
  return `${n} works and is built in. It answered:\n${out.slice(0, 2000)}\nIf that answer is wrong, run tool new ${n} and fix it. Otherwise do what he first asked for with it now, unless this just did.`;
}

// pc.js tool <verb> ...
async function command(raw) {
  const [, verb = 'list', rest = ''] = /^(\S+)?\s*([\s\S]*)$/.exec(String(raw).trim()), [name, ...more] = rest.split(';;');
  switch (verb.toLowerCase()) {
    case 'list': return list().map(t => `${t.use}: ${t.about}`).join('\n') || 'no tools of your own yet';
    case 'new': case 'fix': {   // a tool he already has starts from what it is now, and keeps working until the new one does
      const n = named(name), f = draft(n); fs.mkdirSync(path.dirname(f), { recursive: true });
      if (!fs.existsSync(f)) fs.writeFileSync(f, read(live(n)) || start(n));
      return HOW(n, f);
    }
    case 'check': return check(named(name), more.join(';;').trim());
    case 'key': return require('./bridge').call(path.dirname(dir()), 'tool.askkey', [named(name)]);
    case 'remove': { const n = named(name); if (!fs.existsSync(live(n))) throw new Error(`no tool called ${n}`); fs.renameSync(live(n), live(n) + '.old'); return `${n} is gone from your tools (a copy is kept as ${n}.js.old)`; }
    default: throw new Error('tool: new <name> | check <name> ;; <example words> | key <name> | list | remove <name>');
  }
}
module.exports = { command, run, has, list, lines, dir };
