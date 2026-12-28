// barehands server: serves the hand-tracked board on localhost. No Python: Jarvis runs it himself, or `node server.js`.
// Copyright (C) 2026 Jared Rhodenizer
// Modified for Jarvis by MarkyADHD (2026-12-28): barehands' server.py rewritten in JavaScript, same addresses and rules;
// the default name is Jarvis; requests from other websites are refused.
//
// This program is free software: you can redistribute it and/or modify it under the terms of the GNU Affero General Public
// License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version.
// This program is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the GNU Affero General Public License for more details.
// You should have received a copy of the GNU Affero General Public License along with this program. If not, see
// <https://www.gnu.org/licenses/>.
// SPDX-License-Identifier: AGPL-3.0-or-later
//
//   GET  /stage.html, /media/*   the pages, and the props folder       POST /state   the tracker's scene; answers with queued commands
//   GET  /state   the scene, for the OBS page                          POST /cmd     put something on the board
//   GET  /config  name and folders      GET /tree?orb=N  a notes folder      GET /note?f=N/<path>  one note
//   GET  /props   the props folder      GET /orb         what Jarvis is doing, from the small files in state/
// Settings: barehands.json next to this file (see barehands.json.example).
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const HERE = __dirname;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.webm': 'video/webm', '.woff2': 'font/woff2', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json' };
const PROPS = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.webm', '.glb', '.gltf'];
const ACTIONS = ['add_img', 'add_card', 'clear', 'reset', 'hand', 'give', 'yank', 'hover', 'scroll_note', 'widget', 'explode', 'assemble', 'present'];

function loadConfig() {
  const c = { name: 'Jarvis', port: 8794, orbs: [], state_timeout_s: 600 };
  try { Object.assign(c, JSON.parse(fs.readFileSync(path.join(HERE, 'barehands.json'), 'utf8').replace(/^\ufeff/, ''))); } catch {}
  if (!Array.isArray(c.orbs) || !c.orbs.length) c.orbs = [{ title: 'Notes', path: 'sample-notes', kind: 'notes' }, { title: 'Props', path: 'media', kind: 'media' }];
  return c;
}
const real = p => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
const folder = p => real(path.resolve(HERE, String(p || '').replace(/^~(?=$|[\\/])/, os.homedir())));
// The file, only if it really is inside root (links followed), else null.
function inside(root, rel) {
  const f = real(path.join(root, rel)), r = path.relative(root, f);
  try { return r && r.split(path.sep)[0] !== '..' && !path.isAbsolute(r) && fs.statSync(f).isFile() ? f : null; } catch { return null; }
}
const list = d => fs.readdirSync(d).filter(n => !n.startsWith('.')).sort().map(name => { const p = path.join(d, name); try { return { name, p, dir: fs.statSync(p).isDirectory() }; } catch { return null; } }).filter(Boolean);
const slash = (root, p) => path.relative(root, p).split(path.sep).join('/');   // the page tells fx/ and holo/ apart by forward slashes

function start(config = loadConfig()) {
  const media = () => folder(config.orbs.find(o => o.kind === 'media')?.path || 'media');
  const notes = i => { const o = config.orbs[+i]; return o?.kind === 'notes' ? folder(o.path) : null; };
  let scene = '{}', queue = [];

  function tree(d, root, i) {
    const out = { name: path.basename(d), notes: [], dirs: [] };
    for (const e of list(d)) {
      if (e.dir) { const s = tree(e.p, root, i); if (s.notes.length || s.dirs.length) out.dirs.push(s); }
      else if (e.name.endsWith('.md') && e.name !== 'CLAUDE.md') out.notes.push({ title: e.name.slice(0, -3), file: `${i}/${slash(root, e.p)}` });
    }
    return out;
  }
  function props(d, root) {
    const out = { name: path.basename(d), items: [], dirs: [] };
    for (const e of list(d)) {
      // An empty folder with a README was made on purpose (holo/, models/), so it is still shown.
      if (e.dir) { const s = props(e.p, root); if (s.items.length || s.dirs.length || fs.existsSync(path.join(e.p, 'README.md'))) out.dirs.push(s); }
      else if (PROPS.includes(path.extname(e.name).toLowerCase())) out.items.push(slash(root, e.p));
    }
    return out;
  }
  // A picture or model may only come from the props folder. A wrong folder is forgiven if just one file there has that name.
  function prop(src) {
    const root = media(), rel = String(src).replace(/^\/+/, '').replace(/^media\//, '');
    let f = inside(root, rel);
    if (!f) {
      const name = path.basename(rel).toLowerCase(), hits = [], look = d => list(d).forEach(e => e.dir ? look(e.p) : e.name.toLowerCase() === name && hits.push(e.p));
      if (name) look(root); if (hits.length !== 1) throw new Error('not in the props folder'); f = hits[0];
    }
    return '/media/' + slash(root, f);
  }
  function orb() {
    const out = { state: 'idle', mood: 'green', wave: null }, file = n => path.join(HERE, 'state', n), now = Date.now() / 1000;
    const json = n => { try { return JSON.parse(fs.readFileSync(file(n), 'utf8')); } catch { return {}; } };
    try {
      const s = fs.readFileSync(file('state'), 'utf8').trim().toLowerCase();   // an old "thinking" means its writer died: back to idle
      if (['listening', 'thinking', 'speaking'].includes(s) && now - fs.statSync(file('state')).mtimeMs / 1000 < (+config.state_timeout_s || 600)) out.state = s;
    } catch {}
    const m = json('mood.json'); if (now - (+m.ts || 0) < 45) out.mood = m.mood || 'green';
    if (out.state === 'speaking') { const w = json('wave.json'); if (now - (+w.ts || 0) < 0.6) out.wave = (w.samples || []).slice(0, 64); }
    return out;
  }

  const srv = http.createServer((req, res) => {
    const send = (code, body = '', type = 'application/json') => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
    // Only this PC's own pages: no other website may read his notes or put things on the board through his browser.
    const host = req.headers.host || '', from = req.headers.origin;
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host) || (from && from !== 'http://' + host)) return send(403);
    let url; try { url = new URL(req.url, 'http://x'); } catch { return send(400); }
    const at = url.pathname;
    if (req.method === 'POST') {
      const parts = []; let n = 0;
      req.on('data', d => { n += d.length; if (n > 262144) req.destroy(); else parts.push(d); });
      req.on('end', () => {
        const body = Buffer.concat(parts).toString() || '{}';
        if (at === '/state') { scene = body; return send(200, queue.splice(0, 8)); }
        if (at !== '/cmd') return send(404);
        try {
          const c = JSON.parse(body); if (!ACTIONS.includes(c.a)) throw new Error('no such action');
          if (['add_img', 'hand', 'give', 'present'].includes(c.a) && c.src) c.src = prop(c.src);
          queue.push(c); send(204);
        } catch { send(400); }
      });
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(405);
    try {
      if (at === '/config') return send(200, { name: config.name, orbs: config.orbs.map(o => ({ title: o.title || '?', kind: o.kind || 'notes' })) });
      if (at === '/state') return send(200, scene);
      if (at === '/orb') return send(200, orb());
      if (at === '/props') return send(200, { ...props(media(), media()), name: 'Props' });
      if (at === '/tree') { const i = +(url.searchParams.get('orb') || 0), root = notes(i); return root && fs.existsSync(root) ? send(200, { ...tree(root, root, i), name: config.orbs[i].title || path.basename(root) }) : send(404, { name: '?', notes: [], dirs: [] }); }
      if (at === '/note') {
        const m = /^(\d+)\/(.+\.md)$/s.exec(url.searchParams.get('f') || ''), root = m && notes(m[1]), f = root && inside(root, m[2]);
        return f ? send(200, fs.readFileSync(f), 'text/plain; charset=utf-8') : send(404);
      }
      const rel = decodeURIComponent(at), f = rel.startsWith('/media/') ? inside(media(), rel.slice(7)) : inside(real(HERE), rel);
      return f ? send(200, fs.readFileSync(f), TYPES[path.extname(f).toLowerCase()] || 'application/octet-stream') : send(404);
    } catch { send(500, {}); }
  });
  fs.mkdirSync(path.join(HERE, 'state'), { recursive: true });
  srv.listen(config.port, '127.0.0.1');
  return srv;
}
module.exports = { start };
if (require.main === module || process.parentPort) start();
