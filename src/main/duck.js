// Priority speaker: while he talks, every other app on the PC is turned down (Settings > Voice). The HUD says when he is talking,
// again every 2 s; if it goes quiet without saying so (a reload, a crash) everything comes back up. The work is in duck.ps1.
const { spawn } = require('child_process'), path = require('path');
const LEVELS = { off: 1, little: 0.25, lot: 0.08 };

class Duck {
  constructor(file, level, { spawn: sp = spawn, on = process.platform === 'win32', quiet = 5000 } = {}) { Object.assign(this, { file, level, sp, on, quiet }); }
  start() {
    if (!this.on || this.proc) return;
    const script = path.join(__dirname, '..', 'tools', 'duck.ps1').replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep);
    const p = this.proc = this.sp('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-Exe', process.execPath, '-File', this.file], { windowsHide: true });
    const gone = () => { if (this.proc === p) this.proc = null; };
    let err = ''; p.stderr.on('data', d => { err = (err + d).slice(-400); }); p.stdout.resume(); p.stdin.on('error', () => {});
    p.on('error', gone); p.on('exit', c => { gone(); if (c) console.error('[jarvis] priority speaker stopped:', err.trim() || c); });
  }
  talking(on) {
    clearTimeout(this.t);
    const to = on ? LEVELS[this.level()] ?? 1 : 1;
    if (to === 1 && !this.low) return;
    this.start(); this.proc?.stdin.write(to + '\n'); this.low = to < 1;
    if (this.low) this.t = setTimeout(() => this.talking(false), this.quiet);
  }
  stop() { clearTimeout(this.t); this.low = false; const p = this.proc; this.proc = null; p?.stdin.end(); }   // not killed: it puts the volumes back first
}
module.exports = { Duck, LEVELS };
