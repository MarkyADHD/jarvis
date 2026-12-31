// Jarvis's hands: keeps one hands.ps1 open and runs steps on it. A step is a short line such as "open notepad",
// "click Save", "type hello" or "key ctrl+s"; steps() runs several joined with ";;" and stops at the first that fails.
// Used by the instant lane (instant.js) and by Claude (pc.js ui, over the bridge).
const { spawn } = require('child_process');
const path = require('path');
const pc = require('../tools/pc');

const wait = ms => new Promise(r => setTimeout(r, ms));
class Hands {
  // other(action, arg): how to run any pc.js action that isn't a hands step (lights, spotify...).
  constructor(other = async (a, b) => pc.run(a, b)) { this.other = other; this.pending = new Map(); this.n = 0; this.apps = []; this.gen = 0; this.pic = path.join(process.cwd(), 'temp_screenshots', 'jarvis_screen.png'); }
  start() {
    if (this.proc || process.platform !== 'win32') return;
    const script = path.join(__dirname, '..', 'tools', 'hands.ps1').replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep);
    const p = this.proc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-JarvisPid', String(process.pid)], { windowsHide: true });
    let buf = '', err = ''; p.stdout.setEncoding('utf8');
    p.stdout.on('data', d => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); this.answer(l); } });
    p.stderr.on('data', d => { err = (err + d).slice(-400); });
    p.stdin.on('error', () => {});
    const dead = why => { if (this.proc !== p) return; this.proc = null; for (const j of this.pending.values()) j.fail(new Error('hands stopped: ' + why)); this.pending.clear(); };
    p.on('error', e => dead(e.message)); p.on('exit', c => dead(err.trim() || 'exit ' + c));
    this.refresh();
  }
  stop() { this.gen++; const p = this.proc; this.proc = null; p?.kill(); }
  cancel() { this.gen++; }   // Esc / Stop: the step in flight finishes, the rest don't run
  answer(line) {
    let m; try { m = JSON.parse(line); } catch { return; }
    const j = this.pending.get(m.id); if (!j) return; this.pending.delete(m.id); clearTimeout(j.t);
    m.e ? j.fail(new Error(m.e)) : j.ok(m.r);
  }
  ask(op, a = '', ms = 8000) {
    this.start();   // comes back by itself if it ever died
    if (!this.proc) return Promise.reject(new Error('hands only work on Windows'));
    return new Promise((ok, fail) => {
      const id = ++this.n, p = this.proc;
      // An app that has hung can block UI Automation for ever: drop the helper, the next step starts a fresh one.
      const t = setTimeout(() => { this.pending.delete(id); if (this.proc === p) { this.proc = null; p.kill(); } fail(new Error(`${op} timed out`)); }, ms);
      this.pending.set(id, { ok, fail, t }); p.stdin.write(JSON.stringify({ id, op, a }) + '\n');
    });
  }
  async refresh() { try { const a = await this.ask('apps', '', 30000); if (a?.length) this.apps = a; } catch {} return this.apps; }

  async step(s, more = false) {
    const [, verb, rest = ''] = /^\s*(\S+)\s*([\s\S]*)$/.exec(s) || []; if (!verb) return '';
    const arg = rest.trim(), v = verb.toLowerCase(), K = pc.VK;
    switch (v) {
      case 'open': {
        const before = more && await this.ask('windows');
        let r; try { r = pc.openApp(arg, () => this.apps); } catch { await this.refresh(); r = pc.openApp(arg, () => this.apps); }   // installed since launch?
        // Another step follows: give it its window first. Already open = no new window, so carry on after 4 s with that one in front.
        if (more) { for (let i = 0; i < 40 && await this.ask('windows') === before; i++) await wait(100); await this.ask('focus', arg).catch(() => {}); await wait(150);
          if (/^notepad$/i.test(arg)) { await this.ask('combo', pc.comboCodes('ctrl+n')); await wait(250); } }   // Notepad reopens his old notes: never type into those
        return r;
      }
      // A window still opening, a page still loading, or a browser asked for its buttons for the first time: give it a moment.
      case 'focus': case 'click':
        const at = v === 'click' && /^at\s+(\d+)[\s,]+(\d+)$/i.exec(arg); if (at) return this.ask('clickat', [+at[1], +at[2]]);
        for (let i = 0; ; i++) try { return await this.ask(v, arg); } catch (e) {
          if (!/^(?:nothing called|no window)/.test(e.message)) throw e;
          // The app may hide its buttons (Spotify, games): click the label where it's written on screen.
          if (v === 'click' && (i === 2 || i === 10 || (i === 0 && /hides its buttons/.test(e.message)))) try { return await this.ask('clicktext', arg); } catch (x) { if (/^several/.test(x.message)) throw x; }
          if (i === 10) throw e; await wait(150);
        }
      case 'read': {
        const r = await this.ask('read', arg); if (arg || r.split('\n').length > 8) return r;   // a few lines = only the window's own buttons, the app hides the rest
        const t = await this.ask('text').catch(() => ''); return t ? `${r}\nWords on screen (click works on these too):\n${t}` : r;
      }
      case 'look': await this.ask('look', this.pic); return 'picture of the window in front saved: temp_screenshots/jarvis_screen.png (Read it, then: click at <x> <y>, in thousandths across and down the picture)';
      case 'close': return this.ask(v, arg);
      case 'type': {   // in pieces, so Stop works halfway and a long text never hits ask()'s time limit
        const gen = this.gen; let r; const parts = rest.match(/[^]{1,200}/g) || [''];
        for (let i = 0; i < parts.length; i++) { if (gen !== this.gen) throw new Error('stopped by him, only part of the text is typed'); r = await this.ask(i ? 'typemore' : 'type', parts[i]); }
        return r;
      }
      case 'windows': return this.ask('windows');
      case 'desktop': return this.ask('desktop');
      case 'key': await this.ask('combo', pc.comboCodes(arg)); return `pressed ${arg}`;
      case 'scroll': { const [d, n] = arg.toLowerCase().split(/\s+/); await this.ask('scroll', (d === 'up' ? 1 : -1) * (Math.min(50, +n) || 5)); return `scrolled ${d}`; }
      case 'wait': {
        if (/^\d+$/.test(arg)) { await wait(Math.min(10000, +arg)); return 'waited'; }
        for (let i = 0; i < 40; i++) { if (await this.ask('has', arg) || (i % 6 === 5 && await this.ask('hastext', arg).catch(() => false))) return `${arg} is there`; await wait(200); }
        throw new Error(`"${arg}" never appeared`);
      }
      case 'media': if (!['play', 'pause', 'next', 'previous'].includes(arg)) break; await this.ask('keys', [K[arg], 1]); return `media ${arg} sent`;
      case 'volume':
        if (/^\d{1,3}$/.test(arg)) { const p = Math.min(100, +arg); await this.ask('keys', [K.down, 50, K.up, Math.round(p / 2)]); return `volume set to ~${p}%`; }
        if (!['up', 'down', 'mute'].includes(arg)) break; await this.ask('keys', [K[arg], arg === 'mute' ? 1 : 5]); return `volume ${arg}`;
      case 'lights': case 'spotify': case 'lock': case 'projector': case 'hands': case 'calibrate': return this.other(v, arg);
    }
    throw new Error(`no such step "${s.trim()}". Steps: open, focus, close, click, type, key, scroll, wait, read, look, click at, windows, desktop, volume, media, lights, spotify, lock`);
  }
  async steps(raw) {
    const list = (Array.isArray(raw) ? raw : String(raw).split(/\s*;;\s*/)).filter(s => s.trim()), gen = this.gen, out = [];
    for (let i = 0; i < list.length; i++) {
      if (gen !== this.gen) throw new Error('stopped by him' + (out.length ? '. Done before that: ' + out.join('; ') : ''));
      try { out.push(await this.step(list[i], i + 1 < list.length)); }
      catch (e) { const x = new Error(`step ${i + 1} (${list[i].trim()}) failed: ${e.message}` + (out.length ? `. Done before that: ${out.join('; ')}` : '')); x.done = out; throw x; }
    }
    return out.join('\n');
  }
}
module.exports = { Hands };
