// Jarvis on the wall. A window of its own on the projector: a camera looks at the wall, wallmap.js works out what is on it,
// and he is drawn in the space that is left, able to point at things. This file finds the projector, opens that window, and
// turns his words ("projector on", "projector point guitar") into requests to it. The rest is in renderer/wall.js.
const fs = require('fs'), path = require('path');
const { BrowserWindow, screen, ipcMain } = require('electron');
const wait = ms => new Promise(r => setTimeout(r, ms));
const HELP = 'projector: on [number or name of the screen] | off | scan | items | look | name <number> <what it is> ;; ... | point <item or number>';
// Screens that say what they are. Anything else has to be the only other screen, or be picked by him once.
const MAKES = /projector|proj\b|epson|optoma|xgimi|nebula|benq (?:th|tk|tw|w\d|gv|gs|lh|lw|mh|mw)|viewsonic (?:p[axj]|x\d|m\d)|infocus|vivitek|jmgo|dangbei|hisense c|formovie/i;

// Which screen is the projector? asked = his words, saved = the one picked before, fresh = ids that just appeared.
function pick(all, main, { asked = '', saved, fresh = [], any } = {}) {
  const others = any ? all : all.filter(d => d.id !== main), label = d => d.label || '';
  if (/^\d$/.test(asked)) return others[asked - 1]; if (asked) return others.find(d => label(d).toLowerCase().includes(asked.toLowerCase()));
  return others.find(d => fresh.includes(d.id)) || others.find(d => saved && d.id === saved.id && label(d) === saved.label) || others.find(d => MAKES.test(label(d))) || null;
}
// "name 1 guitar ;; 2 the clock" -> [[1, 'guitar'], [2, 'clock']]
const names = raw => raw.split(/\s*(?:;;|,|\n)\s*/).filter(Boolean).map(p => {
  const m = /^(?:number |item )?(\d{1,2})\s*(?:is|=|:)?\s+(?:the |my |a |an )?(.{1,40})$/i.exec(p.trim()); if (!m) throw new Error(`"${p}" should be a number, then what it is, e.g. name 1 guitar`); return [+m[1], m[2].trim()]; });

class Projector {
  constructor(dataDir, { onChange = () => {} } = {}) {
    this.file = path.join(dataDir, 'projector.json'); this.onChange = onChange; this.asks = new Map(); this.n = 0;
    try { this.s = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { this.s = {}; }
    ipcMain.handle('wall:reply', (e, id, r) => { if (this.on && e.sender === this.win.webContents) this.asks.get(id)?.(r || {}); });
    screen.on('display-removed', (_e, d) => { if (this.on && d.id === this.id) this.close(); });
    screen.on('display-metrics-changed', (_e, d) => { if (this.on && d.id === this.id) this.win.setBounds(d.bounds); });
    // Left on the wall when he last closed (an update restarts him): back up, if that screen is there. Never lights the camera.
    setTimeout(() => { if (this.s.on && !this.on && this.s.map && this.others().some(d => d.id === this.s.id && d.label === this.s.label)) this.start('').catch(() => {}); }, 6000);
  }
  get on() { return !!this.win && !this.win.isDestroyed(); }
  save(x) { Object.assign(this.s, x); try { fs.writeFileSync(this.file, JSON.stringify(this.s)); } catch {} }
  others() { const m = screen.getPrimaryDisplay().id, any = !!process.env.JARVIS_WALL_ANY; return screen.getAllDisplays().filter(d => any || d.id !== m); }   // JARVIS_WALL_ANY: for tests on a PC with one screen
  send(ch, a) { if (this.on) this.win.webContents.send(ch, a); }
  close() { const w = this.win; this.win = null; for (const f of this.asks.values()) f({ error: 'the projector was switched off' }); if (w && !w.isDestroyed()) w.destroy(); this.onChange(false); }

  async find(asked) {
    const o = () => ({ asked, saved: this.s.label !== undefined && this.s, any: !!process.env.JARVIS_WALL_ANY }), main = screen.getPrimaryDisplay().id;
    let d = pick(screen.getAllDisplays(), main, o()); if (d) return d;
    if (!asked && process.platform === 'win32') {   // plugged in but left out, or showing a copy of the main screen: tell Windows to use it as a screen of its own
      const had = screen.getAllDisplays().map(x => x.id);
      require('child_process').execFile(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'DisplaySwitch.exe'), ['/extend'], { windowsHide: true }, () => {});
      for (let i = 0; i < 16; i++) { await wait(500); const fresh = screen.getAllDisplays().map(x => x.id).filter(x => !had.includes(x)); if (fresh.length) { await wait(1500); d = pick(screen.getAllDisplays(), main, { ...o(), fresh }); if (d) return d; } }
    }
    const l = this.others(); if (!asked && l.length === 1) return l[0];
    const list = l.map((x, i) => `${i + 1} ${x.label || 'screen'} (${x.size.width}x${x.size.height})`).join(', ');
    throw new Error(l.length ? `not sure which screen is the projector. Ask him, then run projector on <number>: ${list}` : 'Windows can\'t see a projector. Ask him to check it is switched on and plugged into the PC; for a wireless one, press Windows+K and pick it, then try again');
  }
  async start(asked) {
    if (this.on && !asked) return;
    const d = await this.find(asked); if (this.on) this.close();
    if (this.s.id !== d.id || this.s.label !== d.label) this.save({ map: null });
    this.id = d.id; this.save({ id: d.id, label: d.label, on: true });
    // Never takes the keyboard or mouse from what he is doing on the PC.
    const w = this.win = new BrowserWindow({ ...d.bounds, frame: false, show: false, focusable: false, skipTaskbar: true, resizable: false, backgroundColor: '#000000', title: require('./name').name + ' on the wall',
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, backgroundThrottling: false } });
    w.setAlwaysOnTop(true, 'screen-saver'); w.setBounds(d.bounds);
    w.webContents.on('render-process-gone', () => this.close());
    await w.loadFile(path.join(__dirname, '..', 'renderer', 'wall.html')); w.showInactive(); w.setBounds(d.bounds); this.onChange(true);
    if (this.s.map) await this.ask('show', { map: this.s.map });
  }
  ask(what, more = {}, ms = 90000) {
    if (!this.on) return Promise.reject(new Error('he is not on the wall; run projector on first'));
    const id = ++this.n;
    return new Promise((ok, fail) => {
      const t = setTimeout(() => { this.asks.delete(id); fail(new Error('the wall did not answer')); }, ms);
      this.asks.set(id, r => { clearTimeout(t); this.asks.delete(id); r.error ? fail(new Error(r.error)) : ok(r); });
      this.send('wall', { id, do: what, ...more });
    });
  }
  async scan() {
    const { map } = await this.ask('scan', { old: this.s.map }); this.save({ map });
    const n = map.items.length, un = map.items.filter(i => !i.name).length;
    return `looked at the wall and fitted round ${n ? `${n} thing${n > 1 ? 's' : ''} on it: ${this.list()}` : 'it; nothing on it, all clear'}`
      + (map.seen < 0.9 ? `. The camera only sees ${Math.round(map.seen * 100)}% of the picture, so the rest is left dark` : '')
      + (un ? '. To learn what the unnamed ones are: run projector look, Read the picture and use projector name; if you can\'t see pictures, their numbers are lit up on the wall, so ask him' : '');
  }
  list() { return (this.s.map?.items || []).map(i => `${i.id} ${i.name || '(unnamed)'}`).join(', ') || 'nothing'; }
  item(q) {
    const all = this.s.map?.items || [], t = q.toLowerCase().replace(/^(?:the|my|number|item)\s+/, '').trim();
    const it = all.find(i => String(i.id) === t) || all.find(i => i.name?.toLowerCase() === t) || (t.length > 2 && all.find(i => i.name && (i.name.toLowerCase().includes(t) || t.includes(i.name.toLowerCase()))));
    if (!it) throw new Error(`nothing on the wall called "${q}". On it: ${this.list()}`); return it;
  }
  // -> { text, img? (JPEG base64, for look) }
  async run(raw = '') {
    const [, verb, rest] = /^\s*(\S*)\s*([\s\S]*?)\s*$/.exec(raw), v = verb.toLowerCase() || 'items';
    switch (v) {
      case 'on': await this.start(rest); return { text: 'on the wall' + (this.s.map ? `, laid out as before. If the projector or anything on the wall has moved, run projector scan` : '. ' + await this.scan()) };
      case 'off': if (!this.on) return { text: 'already off' }; this.save({ on: false }); this.close(); return { text: 'off the wall (this does not switch the projector itself off)' };
      case 'scan': await this.start(''); return { text: await this.scan() };
      case 'items': return { text: (this.on ? 'On the wall: ' : 'Projector is off. Last seen on the wall: ') + this.list() };
      case 'look': return { text: 'numbered: ' + this.list(), img: (await this.ask('look')).img };
      case 'name': {
        const l = names(rest); if (!l.length) throw new Error(HELP); if (!this.s.map) throw new Error('scan the wall first');
        for (const [id, name] of l) this.item(String(id)).name = name; this.save({}); if (this.on) await this.ask('names', { map: this.s.map }); return { text: 'on the wall: ' + this.list() };
      }
      case 'point': { const it = this.item(rest); await this.ask('point', { item: it.id }); return { text: `pointing at ${it.name || 'number ' + it.id}` }; }
    }
    throw new Error(HELP);
  }
}
module.exports = { Projector, pick, names, HELP };
