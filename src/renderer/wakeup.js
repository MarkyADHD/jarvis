// The entrance: he comes to the front, powers up, says hello and plays his song. What counts as waking him is in clap.js,
// his line and his song come from src/main/wakeup.js. No brain involved, so it works on any of them, or without one.
const WakeUp = (() => {
  const IGNITE = 1700, END = 4300, wait = ms => new Promise(r => setTimeout(r, ms));
  let clapped = -1e9, turn = 0, tune = null, at = 0, lit = false, arms = [], sparks = [];
  const claps = new Claps(() => { clapped = performance.now(); S.energy = Math.max(S.energy, 0.8); });   // a flicker: he heard the claps

  // One thing said (hands-free) or typed (direct). true = it was for this, and it is dealt with.
  function hear(text, direct = false) {
    if (window.PHONE) return false;
    if (wakeLine(text, { direct, clapped: performance.now() - clapped < 10000 })) { go(text); return true; }
    if (!tune || !STOP_SONG.test(His.swap(text))) return false;
    stop(); jarvis.cancel(); Voice.stop(); add('user', text); setMode('idle', 'Standing by'); return true;
  }
  function stop() { turn++; if (tune) { tune.pause(); tune.removeAttribute('src'); tune.load(); tune = null; } }

  async function go(text) {
    stop(); const mine = turn, still = () => mine === turn && S.mode !== 'thinking'; clapped = -1e9; Voice.stop(); add('user', text);
    const r = await jarvis.wakeup(text).catch(() => ({})); show();   // first to the front: hidden windows don't animate
    if (r.own) { setMode('thinking', 'Processing'); jarvis.send(text); return; }   // he taught a routine for these words: that wins
    await wait(IGNITE - 600); if (!still()) return;   // the voice takes a moment to make: started here, it lands as he lights up
    const said = await jarvis.say(r.text); add('jarvis', said || r.text);
    if (voiceOn) for (let i = 0; i < 60 && !Voice.busy(); i++) await wait(100);
    while (Voice.busy()) await wait(100);
    await wait(voiceOn ? 250 : IGNITE); if (!still()) return;
    const s = await jarvis.wakeSong().catch(e => ({ error: e.message }));
    if (s.error) return void add('err', s.error);
    if (!s.file || mine !== turn) return;
    tune = new Audio(s.file); tune.volume = 0.6; tune.onended = () => { tune = null; };
    tune.play().catch(() => { if (mine === turn) { tune = null; add('err', 'I couldn\'t play that song file.'); } });
  }

  // ---------- the show, drawn on the layer above everything ----------
  function show() {
    if (!S.booted) return;
    document.body.classList.remove('on');   // the panels leave, and rise again when he lights up
    if (matchMedia('(prefers-reduced-motion:reduce)').matches) { S.bootAt = performance.now(); return void setTimeout(() => document.body.classList.add('on'), 60); }
    at = performance.now(); lit = false; S.bootAt = at + IGNITE - 100;
    arms = Array.from({ length: 150 }, () => ({ a: Math.random() * TAU, r: 0.55 + Math.random() * 0.7, t: Math.random() * 0.55, v: 0.35 + Math.random() * 0.3, w: Math.random() < 0.15 ? 3 : 1.3, bend: (Math.random() - 0.5) * 1.4 }));
    sparks = Array.from({ length: 170 }, () => ({ a: Math.random() * TAU, v: 0.25 + Math.random() ** 2 * 0.9, s: Math.random() * 2.2 + 0.6, l: 0.5 + Math.random() * 0.5 }));
  }
  function draw(g, w, h) {
    if (!at) return;
    const t = performance.now() - at; if (t > END) { at = 0; return; }
    if (!lit && t >= IGNITE) { lit = true; S.energy = 1.4; S.glitch = 0.5; document.body.classList.add('on'); }
    const b = cv.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2, R = Math.min(b.width * 0.36, b.height * 0.44), D = Math.hypot(w, h);
    const k = clamp((t - IGNITE) / 1500), wave = (1 - (1 - k) ** 1.7) * D * 0.75;   // the shock wave: ahead of it dark, behind it him
    g.save();
    if (k < 1) {   // everything goes dark, then the wave uncovers it from the middle outwards
      if (t < IGNITE) g.fillStyle = rgba('#010208', ease(t / 260));
      else { const dark = g.createRadialGradient(x, y, wave * 0.8, x, y, wave + 1); dark.addColorStop(0, rgba('#010208', 0)); dark.addColorStop(1, '#010208'); g.fillStyle = dark; }
      g.fillRect(0, 0, w, h);
    }
    g.translate(x, y); g.globalCompositeOperation = 'lighter';
    for (const s of [260, 560]) {   // two pulses, one for each clap
      const p = (t - s) / 620; if (p > 0 && p < 1) { arc(g, R * lerp(0.05, 1.5, ease(p)), 0, TAU, 5 * (1 - p) + 1, rgba(C.cyan, (1 - p) * 0.9), 22); }
    }
    const c = clamp((t - 700) / (IGNITE - 700));
    if (c > 0 && t < IGNITE + 120) {   // power pours in from the edges
      for (const p of arms) {
        const q = (c - p.t) / p.v; if (q <= 0 || q >= 1) continue;
        const e = q * q, r0 = lerp(p.r * D * 0.55, 0, e), r1 = lerp(p.r * D * 0.55, 0, Math.max(0, q - 0.13) ** 2);
        g.strokeStyle = rgba(p.w > 2 ? C.white : C.cyan2, 0.25 + 0.6 * q); g.lineWidth = p.w; g.beginPath(); g.moveTo(...P(p.a + p.bend * (1 - e), r1)); g.lineTo(...P(p.a + p.bend * (1 - e) * 0.96, r0)); g.stroke();
      }
      for (let i = 0; i < 1 + c * 5; i++) if (Math.random() < 0.6) {   // lightning round the core
        let a = Math.random() * TAU; g.strokeStyle = rgba(C.white, 0.5 + 0.4 * c); g.lineWidth = 1.4; g.shadowBlur = 14; g.shadowColor = C.cyan; g.beginPath();
        for (let n = 0; n <= 8; n++) { a += (Math.random() - 0.5) * 0.35; g[n ? 'lineTo' : 'moveTo'](...P(a, R * lerp(0.08, 0.45 + 0.75 * c, n / 8))); } g.stroke(); g.shadowBlur = 0;
      }
      for (const [m, dir] of [[0.55, 1], [0.8, -1], [1.05, 1]]) for (let i = 0; i < 3; i++) { const a = dir * t / 260 * (1 + c * 2) + i * TAU / 3; arc(g, R * m, a, a + 1.5 * c, 2.5, rgba(C.cyan, 0.7 * c), 10); }
      const f = R * (0.12 + 0.5 * c * c) * (1 + 0.08 * Math.sin(t / 28)), glow = g.createRadialGradient(0, 0, 0, 0, 0, f);
      glow.addColorStop(0, '#fff'); glow.addColorStop(0.3, rgba(C.cyan2, 0.9)); glow.addColorStop(1, rgba(C.blue, 0)); g.fillStyle = glow; g.beginPath(); g.arc(0, 0, f, 0, TAU); g.fill();
    }
    const n = (t - IGNITE) / 1000;
    if (n >= 0) {
      if (n < 0.45) {   // one flash, never a flicker
        const f = g.createRadialGradient(0, 0, 0, 0, 0, D * 0.6), a = 1 - n / 0.45; f.addColorStop(0, rgba(C.white, 0.85 * a)); f.addColorStop(0.25, rgba(C.cyan2, 0.45 * a)); f.addColorStop(1, rgba(C.blue, 0));
        g.fillStyle = f; g.beginPath(); g.arc(0, 0, D * 0.6, 0, TAU); g.fill();
      }
      if (k < 1) {   // the wave lights up a honeycomb as it passes
        const s = 34, col = s * 1.5, row = s * Math.sqrt(3), band = 150;
        for (let i = Math.floor(-x / col) - 1; i * col < w - x + s; i++) for (let j = Math.floor(-y / row) - 1; j * row < h - y + row; j++) {
          const hx = i * col, hy = (j + (i & 1) / 2) * row, off = wave - Math.hypot(hx, hy); if (off < -20 || off > band) continue;
          g.strokeStyle = rgba(C.cyan, 0.75 * (1 - Math.max(0, off) / band) * (1 - k * 0.6)); g.lineWidth = 1.5; g.beginPath(); for (let m = 0; m < 6; m++) g[m ? 'lineTo' : 'moveTo'](hx + Math.cos(m * TAU / 6) * s * 0.92, hy + Math.sin(m * TAU / 6) * s * 0.92); g.closePath(); g.stroke();
        }
        arc(g, wave, 0, TAU, 9 * (1 - k) + 1.5, rgba(C.white, 0.9 * (1 - k)), 30); arc(g, wave * 0.86, 0, TAU, 2, rgba(C.cyan, 0.7 * (1 - k)));
      }
      for (const p of sparks) {   // embers, falling as they die
        const q = n / (p.l * 2.4); if (q >= 1) continue; const r = p.v * D * 0.42 * ease(q * 1.1), [px, py] = P(p.a, r + R * 0.3);
        g.fillStyle = rgba(p.s > 2 ? C.gold : C.cyan2, 1 - q); g.beginPath(); g.arc(px, py + 90 * q * q, p.s * (1 - q * 0.5), 0, TAU); g.fill();
      }
    }
    g.restore();
  }
  return { hear, stop, draw, playing: () => !!tune, feed: d => claps.feed(d), show };
})();
