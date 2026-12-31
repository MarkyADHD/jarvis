// Pictures he puts in the chat (pc.js show): a picture file, a picture on the web, or a photo of a web page, his own or online.
// Copies are kept in <data>/pictures under a new name, so the chat still has them when the original changes or goes.
const fs = require('fs'), path = require('path'), { pathToFileURL } = require('url');
const TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp', '.avif': 'image/avif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const KEEP = 100, MAX = 25e6;   // the chat shows the last 100 messages, so no older picture can be on it
const NAME = /^[a-z0-9]+\.[a-z]+$/;

class Show {
  constructor(dir) { this.dir = dir; }

  // "C:/pics/cat.png ;; Here's the cat" -> { pic, text }
  async run(raw) {
    const [what, ...rest] = String(raw).split(/\s*;;\s*/), from = what.trim().replace(/^(["'])(.*)\1$/, '$2'), text = rest.join(' ').replace(/\s+/g, ' ').trim().slice(0, 300);
    if (!from) throw new Error('show <picture file, web page file, website folder or web address> ;; <a few words about it>');
    const got = /^https?:\/\//i.test(from) ? await this.web(from) : await this.file(from);
    return { pic: this.keep(got.data, got.ext), text: text || got.name };
  }

  async file(f) {
    let s = await fs.promises.stat(f).catch(() => { throw new Error('there is no file at ' + f); });
    if (s.isDirectory()) { f = path.join(f, 'index.html'); s = await fs.promises.stat(f).catch(() => { throw new Error('that folder has no index.html; give the file itself'); }); }
    const ext = path.extname(f).toLowerCase(), name = path.basename(f);
    if (/^\.html?$/.test(ext)) return { data: await this.photo(pathToFileURL(f).href), ext: '.jpg', name };
    if (!TYPES[ext]) throw new Error(`the chat can show pictures and web pages, not ${ext || 'this kind of'} files; open it on the PC for him instead`);
    if (s.size > MAX) throw new Error('that picture is too big for the chat (over 25 MB); save a smaller copy and show that');
    return { ...shrink(await fs.promises.readFile(f), ext), name };
  }

  async web(url) {
    const { net } = require('electron'), name = new URL(url).hostname;
    const r = await net.fetch(url, { signal: AbortSignal.timeout(20000), credentials: 'omit' }).catch(e => { throw new Error('could not open that address: ' + e.message); });
    const type = (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase(), ext = Object.keys(TYPES).find(k => TYPES[k] === type);
    if (!ext || !r.ok || +r.headers.get('content-length') > MAX) {
      await r.body?.cancel().catch(() => {});
      if (!r.ok) throw new Error(`that address answered ${r.status}`);
      if (ext) throw new Error('that picture is too big for the chat (over 25 MB)');
      if (!/html/.test(type)) throw new Error(`that address is a ${type || 'file'}, not a picture or a page`);
      return { data: await this.photo(url), ext: '.jpg', name };
    }
    const data = Buffer.from(await r.arrayBuffer()); if (data.length > MAX) throw new Error('that picture is too big for the chat (over 25 MB)');
    return { ...shrink(data, ext), name };
  }

  // A photo of the first screenful of a page, in a window nobody sees: none of his logins, no sound, no pop-ups, no downloads.
  async photo(url) {
    const { BrowserWindow, session } = require('electron'), ses = session.fromPartition('preview');   // no "persist:": forgotten when he quits
    if (!this.ready) { this.ready = true; ses.setPermissionRequestHandler((_w, _p, cb) => cb(false)); ses.on('will-download', e => e.preventDefault()); }
    const w = new BrowserWindow({ show: false, width: 1280, height: 800, useContentSize: true, webPreferences: { offscreen: true, session: ses, sandbox: true, contextIsolation: true, disableDialogs: true } });
    try {
      w.webContents.setAudioMuted(true); w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      let img; w.webContents.on('paint', (_e, _part, i) => { img = i; });   // unseen windows are only ever handed over like this; capturePage() stays empty
      let t; const late = new Promise(r => { t = setTimeout(r, 15000); });   // still loading after 15 s: take what is there
      await Promise.race([w.loadURL(url).catch(e => { if (e.code !== 'ERR_ABORTED') throw new Error('that page would not open: ' + (e.code || e.message)); }), late]); clearTimeout(t);
      await new Promise(r => setTimeout(r, 1200));   // fonts, and things that fade in
      for (let i = 0; i < 20 && !img; i++) { w.webContents.invalidate(); await new Promise(r => setTimeout(r, 250)); }
      if (!img || img.isEmpty()) throw new Error('the page gave no picture');
      return img.toJPEG(88);
    } finally { w.destroy(); }
  }

  keep(data, ext) {
    fs.mkdirSync(this.dir, { recursive: true });
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8) + ext; fs.writeFileSync(path.join(this.dir, id), data);
    for (const old of fs.readdirSync(this.dir).filter(n => NAME.test(n)).sort().slice(0, -KEEP)) fs.rmSync(path.join(this.dir, old), { force: true });   // the name begins with the time
    return id;
  }

  // For the HUD and the phone page. null = no longer kept.
  async read(id) {
    if (typeof id !== 'string' || !NAME.test(id) || !TYPES[path.extname(id)]) return null;
    try { return `data:${TYPES[path.extname(id)]};base64,` + (await fs.promises.readFile(path.join(this.dir, id))).toString('base64'); } catch { return null; }
  }
}

// A 4K screenshot is needlessly slow on a phone: big PNGs and JPEGs become a 2000 pixel JPEG. The rest goes as it is.
function shrink(data, ext) {
  if (!/^\.(png|jpe?g)$/.test(ext)) return { data, ext };
  const img = require('electron').nativeImage.createFromBuffer(data); if (img.isEmpty()) throw new Error('that file is not a picture that can be opened');
  if (data.length < 1.5e6) return { data, ext };
  const { width: w, height: h } = img.getSize(), k = Math.min(1, 2000 / Math.max(w, h));
  return { data: img.resize({ width: Math.round(w * k), height: Math.round(h * k), quality: 'best' }).toJPEG(88), ext: '.jpg' };
}
module.exports = { Show };
