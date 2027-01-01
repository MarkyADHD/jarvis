// J.A.R.V.I.S. HUD. Everything on screen is driven by real app state or live system stats;
// the only decorative-random bits are particles and lightning.
const $ = id => document.getElementById(id);
const TAU = Math.PI * 2, rad = d => d * Math.PI / 180, lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v)), ease = t => 1 - Math.pow(1 - clamp(t), 3);
const C = { red: '#ff4d5e' }; applyTheme(C);   // the rest of the palette comes from theme.js
const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${n >> 8 & 255},${n & 255},${a})`; };

// ---------- shared state ----------
const S = {
  mode: 'idle', energy: 0, heat: 0,           // heat: smoothed "busy" level used for speeds
  stats: { cpu: 0, mem: 0, cores: [], disks: [], net: [] }, coresS: [], peaks: [],
  status: null, memories: [],
  mx: 0, my: 0, px: 0, py: 0,                 // mouse target + smoothed parallax
  booted: false, bootAt: 0, glitch: 0,
  mouth: { open: 0, wide: 0, teeth: 0 },      // from the voice, for his face (face.js lipSync)
  work: [],                                   // jobs still running in the background (main.js 'work')
};
function setMode(m, label) {
  if (m === 'idle' && S.convo) { m = 'listening'; label = 'Listening, just talk'; }   // never looks idle while the microphone is open
  if (m === 'idle' && S.work.length) label = 'Still working';
  S.mode = m; $('stateLbl').textContent = label;
  document.body.classList.toggle('busy', m !== 'idle');   // phone: Stop only shows when there is something to stop
  if (m !== 'idle') S.glitch = 0.4;
}
// WORKING light: shown while any background job runs, even after he's had his answer.
function showWork(w = []) {
  S.work = w; const chip = $('workChip');
  chip.hidden = !w.length; chip.title = w.join('\n');
  chip.querySelector('span').textContent = w.length > 1 ? `Working on ${w.length} tasks` : 'Working';
  if (S.mode === 'idle') setMode('idle', 'Standing by');
}
jarvis.onWork(showWork);
// Feed the voice overlay (main decides whether it shows): mode + live level while listening/speaking.
let coreLive = false;
setInterval(() => {
  if (anim === 'off' || boarded()) S.energy *= 0.8;   // drawReactor normally decays it, but it isn't running while hidden
  const on = S.mode !== 'idle';   // listening -> thinking -> speaking, stays up until he's done
  if (on || coreLive) jarvis.core(on ? { mode: S.mode, energy: S.energy, mouth: S.mouth } : null);
  if (!voiceOn) S.mouth.open *= 0.7;
  coreLive = on;
}, 33);
addEventListener('mousemove', e => { S.mx = e.clientX / innerWidth - 0.5; S.my = e.clientY / innerHeight - 0.5; });

// ---------- canvas helpers ----------
// Pixel budget: a canvas gets at most ~1.4 MP of backing store. Windowed, nothing changes (the reactor is 0.9 MP at 175 %
// scaling); maximised on 4K the reactor would be 3 MP and every glow (shadowBlur) is paid per pixel, which is what made it lag.
function fit(cv) {
  const w = cv.clientWidth, h = cv.clientHeight;   // layout size: getBoundingClientRect would give the tilted panel's outline
  const d = Math.min(devicePixelRatio || 1, Math.max(1, Math.sqrt(1.4e6 / Math.max(1, w * h)))), W = Math.round(w * d), H = Math.round(h * d);
  if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; cv._dirty = true; }
  const g = cv.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0);
  return { g, w, h };
}
function arc(g, r, a0, a1, width, color, glow = 0) {
  g.beginPath(); g.arc(0, 0, r, a0, a1); g.lineWidth = width; g.strokeStyle = color;
  if (glow) { g.shadowBlur = glow; g.shadowColor = color; }
  g.stroke(); g.shadowBlur = 0;
}
const P = (a, r) => [Math.cos(a) * r, Math.sin(a) * r];

// ---------- background: sky, grid floor and the projector under the reactor, drawn once per size/theme; dust on top ----------
const bg = $('bg'), floor = $('floor');
let dust = [], proj = null, floorKey = '';
function drawFloor() {
  const w = innerWidth, h = innerHeight, d = devicePixelRatio || 1, rc = cv.getBoundingClientRect(), co = $('core').getBoundingClientRect();
  const x = rc.left + rc.width / 2, y = rc.top + scrollY + rc.height / 2, R = Math.min(rc.width * 0.36, rc.height * 0.44);   // same sums as drawReactor
  const key = [w, h, d, C.cyan, ...[x, y, R].map(Math.round)].join();
  if (key === floorKey) return; floorKey = key;
  floor.width = w * d; floor.height = h * d;
  const g = floor.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0);
  const hz = y + R * 0.95, fy = Math.min(y + R * 1.55, co.bottom + scrollY - R * 0.1), rr = R * 1.3;
  proj = { x, y, fy, rr }; $('stateLbl').style.top = `${lerp(y + R * 1.05, fy - rr * 0.11, 0.42) - co.top - scrollY - 12}px`;
  const sky = g.createLinearGradient(0, 0, 0, hz); [0, 0.62, 1].forEach((k, i) => sky.addColorStop(k, C.sky[i])); g.fillStyle = sky; g.fillRect(0, 0, w, hz);
  const gr = g.createLinearGradient(0, hz, 0, h); gr.addColorStop(0, C.ground[0]); gr.addColorStop(1, C.ground[1]); g.fillStyle = gr; g.fillRect(0, hz, w, h - hz);
  g.lineWidth = 1; g.strokeStyle = rgba(C.pale, 0.17);
  const gap = w / 46;
  for (let i = -40; i <= 40; i++) { g.beginPath(); g.moveTo(x + i * gap, hz); g.lineTo(x + i * gap * 6.4, h); g.stroke(); }
  for (let i = 1; i < 18; i++) { const ly = hz + (h - hz) * (i / 18) ** 2; g.strokeStyle = rgba(C.pale, 0.05 + 0.2 * i / 18); g.beginPath(); g.moveTo(0, ly); g.lineTo(w, ly); g.stroke(); }
  g.globalCompositeOperation = 'lighter';
  const beam = g.createLinearGradient(0, fy, 0, y); beam.addColorStop(0, rgba(C.cyan, 0.42)); beam.addColorStop(1, rgba(C.cyan, 0));
  g.fillStyle = beam; g.beginPath(); g.moveTo(x - rr * 0.95, y); g.lineTo(x + rr * 0.95, y); g.lineTo(x + rr * 0.55, fy); g.ellipse(x, fy, rr * 0.55, rr * 0.11, 0, 0, Math.PI); g.fill();
  g.save(); g.translate(x, fy); g.scale(1, 0.2);
  const glow = g.createRadialGradient(0, 0, 0, 0, 0, rr * 1.5); glow.addColorStop(0, rgba(C.cyan2, 0.8)); glow.addColorStop(0.35, rgba(C.blue, 0.45)); glow.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = glow; g.beginPath(); g.arc(0, 0, rr * 1.5, 0, TAU); g.fill();
  for (const [k, lw, a] of [[0.55, 8, 1], [0.7, 3, 0.7], [1, 5, 0.55], [1.25, 2, 0.3]]) arc(g, rr * k, 0, TAU, lw, rgba(C.pale, a), 18);
  for (let i = 0; i < 72; i++) { const a = i * TAU / 72; g.strokeStyle = rgba(C.pale, 0.65); g.lineWidth = i % 6 ? 2 : 6; g.beginPath(); g.moveTo(...P(a, rr * 0.76)); g.lineTo(...P(a, rr * (i % 6 ? 0.82 : 0.88))); g.stroke(); }
  g.restore();
}
function drawBg(t) {
  const { g, w, h } = fit(bg);
  if (bg._dirty) { bg._dirty = false; dust = Array.from({ length: 90 }, () => ({ x: Math.random() * w, y: Math.random() * h, v: 0.1 + Math.random() * 0.35, r: Math.random() * 1.4 + 0.3, a: Math.random() })); }
  g.clearRect(0, 0, w, h);
  g.globalCompositeOperation = 'lighter';
  const lvl = Math.min(1, S.energy * 0.5 + S.heat * 0.25);   // the projector flares while he's busy or talking
  if (proj && lvl > 0.02) {
    g.save(); g.translate(proj.x, proj.fy); g.scale(1, 0.2);
    const f = g.createRadialGradient(0, 0, 0, 0, 0, proj.rr * 1.4); f.addColorStop(0, rgba(C.pale, 0.7 * lvl)); f.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = f; g.beginPath(); g.arc(0, 0, proj.rr * 1.4, 0, TAU); g.fill();
    const k = t / 1400 % 1; arc(g, proj.rr * lerp(0.55, 1.6, k), 0, TAU, 5, rgba(C.pale, (1 - k) * lvl));
    g.restore();
  }
  for (const p of dust) {
    p.y -= p.v * (1 + S.heat * 2); p.x += Math.sin(t / 2000 + p.a * 10) * 0.15;
    if (p.y < -5) { p.y = h + 5; p.x = Math.random() * w; }
    g.fillStyle = rgba(C.cyan2, 0.25 + 0.25 * Math.sin(t / 700 + p.a * 20));
    g.beginPath(); g.arc(p.x - S.px * 12, p.y - S.py * 12, p.r, 0, TAU); g.fill();
  }
  g.globalCompositeOperation = 'source-over';
}

// ---------- reactor ----------
const cv = $('reactor');
const swarm = Array.from({ length: 220 }, () => ({ a: Math.random() * TAU, r: 0.6 + Math.random() * 0.5, v: (0.2 + Math.random()) * (Math.random() < 0.5 ? -1 : 1), s: Math.random() * 1.6 + 0.4, p: Math.random() * TAU }));
const orbits = [{ tilt: 0.28, rot: rad(-25), sp: 0.35, r: 1.12 }, { tilt: 0.18, rot: rad(40), sp: -0.25, r: 1.2 }, { tilt: 0.42, rot: rad(95), sp: 0.5, r: 1.05 }];
let bolts = [];
const ticks = { cv: document.createElement('canvas'), key: '' };   // cached tick ring (see drawReactor)

function layer(g, k, fn) {           // boot build-in: layer k scales/fades in on its turn
  const b = S.booted ? ease((performance.now() - S.bootAt) / 700 - k * 0.18) : 0;
  if (b <= 0) return;
  g.save(); g.globalAlpha *= b; g.scale(lerp(0.85, 1, b), lerp(0.85, 1, b)); fn(); g.restore();
}

function drawReactor(t) {
  const { g, w, h } = fit(cv);
  g.clearRect(0, 0, w, h);
  const R = Math.min(w * 0.36, h * 0.44), s = t / 1000;
  const target = S.mode === 'thinking' ? 1 : S.mode === 'speaking' ? 0.7 : S.mode === 'listening' ? 0.4 : 0;
  S.heat = lerp(S.heat, target, 0.03); S.energy *= 0.94;
  const sp = 1 + S.heat * 2.6, pulse = 0.5 + 0.5 * Math.sin(s * lerp(1.2, 5, S.heat));
  S.px = lerp(S.px, S.mx, 0.05); S.py = lerp(S.py, S.my, 0.05);
  g.save(); g.translate(w / 2 + S.px * 18, h / 2 + S.py * 14);

  // halo
  const halo = g.createRadialGradient(0, 0, R * 0.25, 0, 0, R * 1.35);
  halo.addColorStop(0, rgba(C.blue, 0.22 + S.energy * 0.25 + S.heat * 0.1)); halo.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = halo; g.beginPath(); g.arc(0, 0, R * 1.35, 0, TAU); g.fill();

  // 3D orbit rings (tilted ellipses with a travelling spark)
  layer(g, 5, () => {
    for (const o of orbits) {
      g.save(); g.rotate(o.rot + s * 0.03 * sp);
      g.beginPath(); g.ellipse(0, 0, R * o.r, R * o.r * o.tilt, 0, 0, TAU);
      g.strokeStyle = rgba(C.cyan, 0.16); g.lineWidth = 1; g.stroke();
      const a = s * o.sp * sp, x = Math.cos(a) * R * o.r, y = Math.sin(a) * R * o.r * o.tilt;
      const tail = g.createRadialGradient(x, y, 0, x, y, 14);
      tail.addColorStop(0, rgba(C.white, 0.95)); tail.addColorStop(0.3, rgba(C.cyan, 0.6)); tail.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = tail; g.beginPath(); g.arc(x, y, 14, 0, TAU); g.fill();
      g.restore();
    }
  });

  // outer broken ring with bracket notches + side rails
  layer(g, 0, () => {
    g.save(); g.rotate(s * 0.05 * sp);
    for (let i = 0; i < 6; i++) {
      const a = i * TAU / 6;
      arc(g, R, a + rad(4), a + rad(50), 2, C.cyan, 12);
      g.save(); g.rotate(a + rad(55)); g.fillStyle = C.cyan; g.fillRect(R - 7, -2.5, 14, 5); g.restore();
    }
    g.restore();
    g.save(); g.rotate(-s * 0.02 * sp);
    for (const a of [rad(-20), rad(20), rad(160), rad(200)]) {
      g.save(); g.rotate(a); g.fillStyle = rgba(C.cyan, 0.85); g.fillRect(R + 8, -16, 4, 32); g.fillRect(R + 15, -8, 2, 16); g.restore();
    }
    arc(g, R * 1.06, rad(-40), rad(40), 1, rgba(C.cyan, 0.4));
    arc(g, R * 1.06, rad(140), rad(220), 1, rgba(C.cyan, 0.4));
    g.restore();
  });

  // fine tick ring: 180 strokes that only ever rotate, so draw them once per size/theme and spin the image
  layer(g, 1, () => {
    g.save(); g.rotate(-s * 0.08 * sp);
    const d = devicePixelRatio || 1, key = `${R}|${C.cyan}|${d}`;
    if (ticks.key !== key) {
      ticks.key = key; const sz = Math.ceil(R * 2 + 8); ticks.cv.width = ticks.cv.height = sz * d;
      const t = ticks.cv.getContext('2d'); t.setTransform(d, 0, 0, d, sz / 2 * d, sz / 2 * d);
      for (let i = 0; i < 180; i++) {
        const long = i % 5 === 0, a = i * TAU / 180, r2 = R * (long ? 0.955 : 0.935);
        t.strokeStyle = long ? rgba(C.cyan, 0.95) : rgba(C.cyan, 0.3); t.lineWidth = long ? 2 : 1;
        t.beginPath(); t.moveTo(...P(a, R * 0.905)); t.lineTo(...P(a, r2)); t.stroke();
      }
    }
    const sz = ticks.cv.width / d; g.drawImage(ticks.cv, -sz / 2, -sz / 2, sz, sz);
    g.restore();
  });

  // segmented blue band
  const r0 = R * 0.72, r1 = R * 0.865, A0 = rad(80), A1 = rad(380);
  layer(g, 2, () => {
    g.save(); g.rotate(Math.sin(s * 0.15 * sp) * 0.08 + S.heat * s * 0.3);
    const band = g.createRadialGradient(0, 0, r0, 0, 0, r1);
    band.addColorStop(0, rgba(C.blue, 0.5)); band.addColorStop(0.5, rgba(C.hi, 0.78 + S.energy * 0.22)); band.addColorStop(1, rgba(C.blue, 0.42));
    g.beginPath(); g.arc(0, 0, r1, A0, A1); g.arc(0, 0, r0, A1, A0, true); g.closePath();
    g.fillStyle = band; g.shadowBlur = 26 + S.energy * 34; g.shadowColor = C.blue; g.fill(); g.shadowBlur = 0;
    // inner bevel lines inside each segment
    g.strokeStyle = rgba(C.bg, .78); g.lineWidth = 2.2;
    for (let a = A0; a <= A1 + 1e-6; a += rad(7.5)) { g.beginPath(); g.moveTo(...P(a, r0)); g.lineTo(...P(a, r1)); g.stroke(); }
    arc(g, (r0 + r1) / 2 + R * 0.035, A0, A1, 1, rgba(C.pale, .18));
    // sweep highlight
    if (S.heat > 0.05) {
      const sa = A0 + ((s * 0.9 * sp) % 1) * (A1 - A0), len = rad(24);
      const gr = g.createConicGradient(sa - len, 0, 0);
      gr.addColorStop(0, rgba(C.pale, 0)); gr.addColorStop(len / TAU, rgba(C.pale, 0.7 * S.heat)); gr.addColorStop(len / TAU + 0.001, 'rgba(0,0,0,0)');
      g.beginPath(); g.arc(0, 0, r1, sa - len, sa); g.arc(0, 0, r0, sa, sa - len, true); g.closePath(); g.fillStyle = gr; g.fill();
    }
    arc(g, r1 + 4, A0, A1, 1.5, C.cyan, 8);
    arc(g, r0 - 4, A0, A1, 1, rgba(C.cyan, 0.6));
    // end caps of the band
    for (const a of [A0, A1]) { g.save(); g.rotate(a); g.fillStyle = C.cyan; g.fillRect(r0 - 6, -1.5, r1 - r0 + 12, 3); g.restore(); }
    // gold status dots: count = memories shown (max 7), chase when busy
    const n = 5;
    for (let i = 0; i < n; i++) {
      const a = rad(-112 + i * 11), rr = (r0 + r1) / 2;
      const on = S.heat > 0.1 || S.work.length ? (Math.floor(s * 8) % n === i ? 1 : 0.35) : 0.65 + 0.35 * pulse;
      g.globalAlpha = on; g.fillStyle = C.gold; g.shadowBlur = 12; g.shadowColor = C.gold;
      g.beginPath(); g.arc(...P(a, rr), 3.4, 0, TAU); g.fill(); g.shadowBlur = 0; g.globalAlpha = 1;
    }
    g.restore();
  });

  // amber arc + capsule; lower blue sweep tracks CPU
  layer(g, 3, () => {
    arc(g, R * 0.67, rad(148), rad(212), 3.5, C.amber, 14);
    arc(g, R * 0.655, rad(152), rad(208), 1, rgba(C.amber, 0.4));
    g.save(); g.rotate(rad(212)); g.strokeStyle = C.amber; g.lineWidth = 2; g.shadowBlur = 10; g.shadowColor = C.amber;
    g.strokeRect(R * 0.635, -3.5, R * 0.1, 7); g.restore(); g.shadowBlur = 0;
    const cpuA = rad(18 + 20 + S.stats.cpu * 0.6);
    arc(g, R * 0.975, rad(18), cpuA, 3.5, C.blue, 12);
    arc(g, R * 0.975, cpuA + rad(2), rad(80), 1, rgba(C.blue, 0.3));
  });

  // particle swarm
  layer(g, 4, () => {
    g.globalCompositeOperation = 'lighter';
    for (const p of swarm) {
      p.a += p.v * 0.003 * sp;
      const rr = R * (p.r + Math.sin(s * 2 + p.p) * 0.015 * (1 + S.energy * 4));
      const [x, y] = P(p.a, rr);
      g.fillStyle = rgba(p.r > 0.95 ? C.cyan2 : C.cyan, 0.25 + 0.4 * Math.abs(Math.sin(s + p.p)));
      g.fillRect(x, y, p.s, p.s);
    }
    g.globalCompositeOperation = 'source-over';
  });

  // inner rings + voice waveform
  layer(g, 3, () => {
    arc(g, R * 0.62, 0, TAU, 3, C.cyan, 16 + S.energy * 24);
    arc(g, R * 0.585, 0, TAU, 1, rgba(C.cyan, 0.5));
    if (S.energy > 0.02 || S.heat > 0.05) {
      g.beginPath();
      for (let i = 0; i <= 240; i++) {
        const a = i * TAU / 240, n = Math.sin(a * 11 + s * 13) * Math.sin(a * 5 - s * 7) + 0.4 * Math.sin(a * 23 + s * 21);
        const rr = R * 0.64 + n * (S.energy * 0.06 + S.heat * 0.012) * R;
        i ? g.lineTo(...P(a, rr)) : g.moveTo(...P(a, rr));
      }
      g.strokeStyle = rgba(C.cyan2, Math.min(1, S.energy + S.heat * 0.5)); g.lineWidth = 1.5; g.stroke();
    }
  });

  // lightning between inner ring and band while thinking
  if (S.heat > 0.3 && Math.random() < S.heat * 0.35) {
    const a = Math.random() * TAU, pts = [];
    for (let i = 0; i <= 7; i++) pts.push(P(a + (Math.random() - 0.5) * 0.12, lerp(R * 0.62, R * 0.72, i / 7)));
    bolts.push({ pts, life: 1 });
  }
  bolts = bolts.filter(b => (b.life -= 0.12) > 0);
  for (const b of bolts) {
    g.beginPath(); b.pts.forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p));
    g.strokeStyle = rgba(C.white, b.life); g.lineWidth = 1.2; g.shadowBlur = 12; g.shadowColor = C.cyan; g.stroke(); g.shadowBlur = 0;
  }

  // dark core + circuitry + radar sweep
  layer(g, 1, () => {
    const core = g.createRadialGradient(0, 0, 0, 0, 0, R * 0.58);
    core.addColorStop(0, C.core0); core.addColorStop(0.7, C.core1); core.addColorStop(1, C.core2);
    g.fillStyle = core; g.beginPath(); g.arc(0, 0, R * 0.575, 0, TAU); g.fill();
    if (faceMode) return drawFace(g, R * 0.575, s, C, S);   // face.js: instead of the circuitry and name
    g.save(); g.beginPath(); g.arc(0, 0, R * 0.57, 0, TAU); g.clip();
    const sw = g.createConicGradient(s * 0.8 * sp, 0, 0);
    sw.addColorStop(0, rgba(C.cyan, 0.22)); sw.addColorStop(0.12, rgba(C.cyan, 0)); sw.addColorStop(1, rgba(C.cyan, 0));
    g.fillStyle = sw; g.fillRect(-R, -R, 2 * R, 2 * R);
    g.restore();
    g.save(); g.rotate(s * 0.2 * sp); g.globalAlpha = 0.4;
    g.setLineDash([2, 6]); arc(g, R * 0.5, 0, TAU, 1, C.cyan); g.setLineDash([12, 5]); arc(g, R * 0.41, 0, TAU, 1, C.cyan); g.setLineDash([]);
    for (let i = 0; i < 30; i++) { g.save(); g.rotate(i * TAU / 30); g.fillStyle = C.cyan; g.fillRect(R * 0.44, -2.5, R * 0.035, 5); g.restore(); }
    g.restore();
    g.save(); g.rotate(-s * 0.12 * sp); g.globalAlpha = 0.22; g.strokeStyle = C.cyan; g.lineWidth = 1;
    for (let i = 0; i < 10; i++) {
      const a = i * TAU / 10; g.beginPath(); g.moveTo(...P(a, R * 0.16)); g.lineTo(...P(a, R * 0.28)); g.lineTo(...P(a + 0.22, R * 0.35));
      g.stroke(); g.beginPath(); g.arc(...P(a + 0.22, R * 0.35), 2, 0, TAU); g.stroke();
    }
    arc(g, R * 0.16, 0, TAU, 1, C.cyan);
    g.restore(); g.globalAlpha = 1;
  });

  // name plate with occasional chromatic glitch
  if (!faceMode) layer(g, 2, () => {
    const fs = Math.max(18, R * 0.15);
    g.font = `600 ${fs * His.fit}px Bahnschrift, "Segoe UI", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    if (Math.random() < 0.004) S.glitch = 0.25;
    if (S.glitch > 0) {
      S.glitch -= 0.016; const o = (Math.random() - 0.5) * 8;
      g.globalCompositeOperation = 'lighter';
      g.fillStyle = 'rgba(255,60,90,.55)'; g.fillText(His.mark, o, 0);
      g.fillStyle = 'rgba(60,200,255,.55)'; g.fillText(His.mark, -o, 1);
      g.globalCompositeOperation = 'source-over';
    }
    g.shadowBlur = 20 + pulse * 12 + S.energy * 24; g.shadowColor = C.cyan;
    const grad = g.createLinearGradient(0, -fs / 2, 0, fs / 2); grad.addColorStop(0, '#ffffff'); grad.addColorStop(1, C.glow);
    g.fillStyle = grad; g.fillText(His.mark, 0, 0); g.shadowBlur = 0;
    g.font = `${Math.max(9, R * 0.03)}px Consolas, monospace`; g.fillStyle = rgba(C.cyan, 0.7);
    g.fillText(S.mode === 'idle' ? (S.work.length ? 'BACKGROUND TASK RUNNING' : 'ALL SYSTEMS NOMINAL') : S.mode === 'thinking' ? 'PROCESSING REQUEST' : S.mode === 'listening' ? 'LISTENING' : 'TRANSMITTING', 0, fs * 0.85);
  });

  g.restore();
}

// ---------- side widgets ----------
function drawGauge(id, v, label) {
  const { g, w, h } = fit($(id)), R = Math.min(w, h) * 0.44;
  g.clearRect(0, 0, w, h); g.save(); g.translate(w / 2, h / 2);
  const a0 = rad(135), a1 = rad(405), col = v > 85 ? C.red : v > 65 ? C.amber : C.cyan, f = v / 100;
  for (let i = 0; i <= 48; i++) {
    const a = a0 + (a1 - a0) * i / 48, on = i / 48 <= f, major = i % 6 === 0;
    g.strokeStyle = on ? col : rgba(C.cyan, 0.13); g.lineWidth = major ? 2.5 : 1.4;
    g.beginPath(); g.moveTo(...P(a, R * 0.92)); g.lineTo(...P(a, R * (major ? 0.78 : 0.84))); g.stroke();
  }
  arc(g, R, a0, a0 + (a1 - a0) * f, 2.5, col, 12);
  arc(g, R, a0 + (a1 - a0) * f, a1, 1, rgba(C.cyan, 0.15));
  arc(g, R * 0.7, 0, TAU, 1, rgba(C.cyan, 0.15));
  const na = a0 + (a1 - a0) * f;
  g.fillStyle = col; g.shadowBlur = 10; g.shadowColor = col; g.beginPath(); g.arc(...P(na, R), 3.5, 0, TAU); g.fill(); g.shadowBlur = 0;
  g.restore();
}
function drawCores() {
  const { g, w, h } = fit($('coresC')), n = S.coresS.length; g.clearRect(0, 0, w, h);
  if (!n) return;
  const bw = w / n;
  for (let i = 0; i < n; i++) {
    const v = S.coresS[i] / 100, x = i * bw + 1, segs = 10;
    for (let k = 0; k < segs; k++) {
      const on = k / segs < v, y = h - (k + 1) * (h / segs);
      g.fillStyle = on ? (k > 7 ? C.red : k > 5 ? C.amber : rgba(C.cyan, 0.5 + k * 0.05)) : rgba(C.cyan, 0.07);
      g.fillRect(x, y + 1, bw - 2, h / segs - 2);
    }
    const py = h - S.peaks[i] / 100 * h; g.fillStyle = C.white; g.fillRect(x, py - 1, bw - 2, 1.5);
  }
}
function drawDisks() {
  $('disks').replaceChildren(...(S.stats.disks || []).map(k => {
    const d = document.createElement('div'); d.className = 'disk';
    d.innerHTML = '<b></b><div class="bar"><i></i></div><em></em>';
    d.children[0].textContent = `${k.name}:`; d.children[2].textContent = `${k.used}% of ${k.totalGB} GB`;
    const i = d.querySelector('i'); i.style.width = `${k.used}%`; i.classList.toggle('hot', k.used > 90);
    return d;
  }));
}

// ---------- data-burst particles from input to reactor on send ----------
const fx = $('fx'); let burst = [];
function fire() {
  const a = $('q').getBoundingClientRect(), c = $('core').getBoundingClientRect();
  const tx = c.left + c.width / 2, ty = c.top + c.height / 2;
  for (let i = 0; i < 60; i++) burst.push({ x: a.left + Math.random() * a.width, y: a.top + a.height / 2, tx, ty, t: -Math.random() * 0.4, sp: 0.018 + Math.random() * 0.02, c: Math.random() * 60 - 30 });
}
function drawFx() {
  const { g, w, h } = fit(fx); g.clearRect(0, 0, w, h); WakeUp.draw(g, w, h);
  if (!burst.length) return;
  g.globalCompositeOperation = 'lighter';
  burst = burst.filter(p => (p.t += p.sp) < 1);
  for (const p of burst) {
    if (p.t < 0) continue;
    const e = ease(p.t), x = lerp(p.x, p.tx, e) + Math.sin(e * Math.PI) * p.c * 3, y = lerp(p.y, p.ty, e) - Math.sin(e * Math.PI) * 60;
    g.fillStyle = rgba(C.cyan2, 1 - p.t); g.beginPath(); g.arc(x, y, 2, 0, TAU); g.fill();
  }
  g.globalCompositeOperation = 'source-over';
  if (burst.length && burst.every(p => p.t > 0.9)) S.energy = Math.min(1.2, S.energy + 0.3);
}

// ---------- main loop ----------
let anim = 'on', lastDraw = 0;
const boarded = () => document.body.classList.contains('board');   // Barehands tab open: the reactor is on the board instead, and the graphics card has hands to track
jarvis.onAnim(a => { anim = a; });
function frame(t) {
  window.__f = t;
  if (anim === 'off') return requestAnimationFrame(frame);   // paused while hidden/minimised (gaming)
  if (t - lastDraw < 13) return requestAnimationFrame(frame);   // ~60 fps on 240 Hz, 72 on 144 Hz: the glows are GPU-heavy and gain nothing above this
  lastDraw = t;
  if (!boarded()) { drawFloor(); drawBg(t); drawReactor(t); drawCores(); }
  drawFx();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---------- live data ----------
const dur = s => { const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60); return `${d}d ${h}h ${m}m`; };
let tweenFrom = { cpu: 0, mem: 0 }, tweenTo = { cpu: 0, mem: 0 }, tweenAt = 0;
async function poll() {
  const st = await jarvis.stats();
  tweenFrom = { cpu: +$('cpuV').textContent || 0, mem: +$('memV').textContent || 0 }; tweenTo = st; tweenAt = performance.now();
  S.stats = st;
  st.cores.forEach((v, i) => { S.coresS[i] = v; S.peaks[i] = Math.max(v, (S.peaks[i] ?? 0) - 4); });
  $('up').textContent = dur(st.uptime); $('ram').textContent = `${st.memGB} GB`; $('host').textContent = st.host;
  $('model').textContent = st.model || '-'; $('model').title = st.model || '';
  $('net').textContent = st.net[0]?.ip || 'offline';
  drawDisks();
}
// Gauges only redraw while a tween is running (they used to repaint every frame, even hidden behind a game).
(function tween() {
  const age = performance.now() - tweenAt;
  if (age < 1100 && anim === 'on') {
    const k = ease(age / 900);
    const cpu = Math.round(lerp(tweenFrom.cpu, tweenTo.cpu, k)), mem = Math.round(lerp(tweenFrom.mem, tweenTo.mem, k));
    $('cpuV').textContent = cpu; $('memV').textContent = mem; drawGauge('gCpu', cpu); drawGauge('gMem', mem);
  }
  requestAnimationFrame(tween);
})();
setInterval(() => { if (anim !== 'off') poll(); }, 1500); poll();   // hidden/minimised: no stats work at all

function tick() {
  const d = new Date();
  $('clock').textContent = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  $('date').textContent = d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'long' });
}
setInterval(tick, 1000); tick();

// Next up (title of the chat panel): the next reminder or calendar event; hover lists the next few.
const whenLbl = at => {
  const d = new Date(at), days = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86400000);
  const t = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return days === 0 ? t : days === 1 ? 'tomorrow ' + t : d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }) + ' ' + t;
};
async function agenda() {
  let a; try { a = await jarvis.agenda(); } catch { return; }
  if (!Array.isArray(a)) return;                    // phone talking to an older app: leave the dash
  $('next').textContent = a[0] ? `Next: ${a[0].text}, ${whenLbl(a[0].at)}` : '';
  $('next').title = a.map(x => `${whenLbl(x.at)} · ${x.text}`).join('\n');
}
setInterval(() => { if (anim !== 'off') agenda(); }, 60000); setTimeout(agenda, 5000);

// ---------- memories ----------
function renderMemories(ms) {
  $('memCount').textContent = `${ms.length} saved`;
  ms.forEach((m, i) => {
    const d = document.createElement('div'); d.className = 'mem'; d.style.animationDelay = `${1.2 + i * 0.12}s`;
    const k = document.createElement('i'), imp = document.createElement('span'); imp.className = 'imp';
    for (let j = 0; j < 10; j++) { const u = document.createElement('u'); if (j < (m.importance ?? 0)) u.className = 'f'; imp.append(u); }
    k.append(document.createTextNode(m.kind || 'note'), imp);
    d.append(k, document.createTextNode(m.text || ''));
    $('mems').append(d);
  });
}

// ---------- his name (main/name.js): kept on this device too, so the next start shows it straight away ----------
const plate = () => { $('bootTitle').textContent = His.mark; $('bootTitle').style.zoom = His.fit; $('bootSub').textContent = His.renamed ? 'At your service' : 'Just a rather very intelligent system'; };
plate();
function called(n) {
  try { localStorage.setItem('jarvis.name', n || ''); } catch {}
  His.set(n); plate();
  document.querySelectorAll('.m.jarvis b').forEach(b => { b.textContent = His.name; }); if (HandsFree.active()) $('hfLbl').textContent = `Say "${His.name}"`;
}
jarvis.onName?.(called);
// ---------- chat ----------
const log = $('log'), q = $('q');
let live = null, liveText = null;
function add(cls, text, when) {
  const d = document.createElement('div'); d.className = 'm ' + cls;
  const h = document.createElement('div'); h.className = 'h';
  const b = document.createElement('b'); b.textContent = cls === 'user' ? 'You' : cls === 'err' ? 'System' : His.name;
  const tm = document.createElement('time'); tm.textContent = (when ? new Date(when) : new Date()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  h.append(b, tm); d.title = `${b.textContent}, ${tm.textContent}`; const body = document.createElement('span'); body.textContent = text;
  d.append(h, body); log.append(d); log.scrollTop = 1e9; return body;
}
// A picture from him (pc.js show). Fetched when it comes into view: on the phone, a long chat full of them would take ages.
const near = new IntersectionObserver(es => es.forEach(async e => {
  if (!e.isIntersecting) return; near.unobserve(e.target);
  const gone = () => { e.target.className = ''; e.target.textContent = 'This picture is no longer kept.'; };
  const url = await jarvis.picture(e.target.dataset.pic).catch(() => null); if (!url) return gone();
  const low = log.scrollHeight - log.scrollTop - log.clientHeight < 40, i = new Image(); i.alt = e.target.dataset.alt; i.onerror = gone;
  i.onload = () => { if (low) log.scrollTop = 1e9; }; i.src = url; e.target.replaceChildren(i);
}));
function addPic(p, when) {
  const body = add('jarvis', p.text, when), b = document.createElement('button'); b.type = 'button'; b.className = 'pic'; b.dataset.pic = p.pic; b.dataset.alt = p.text; b.title = 'Make it bigger';
  body.parentNode.append(b); log.scrollTop = 1e9; near.observe(b);
}
jarvis.onPicture?.(p => addPic(p));
$('picBig').onclick = () => $('picBig').close();
log.addEventListener('click', e => { const i = e.target.closest('.pic,.thumbs img'), img = i && (i.matches('img') ? i : i.querySelector('img')); if (img) { $('picBig').firstElementChild.src = img.src; $('picBig').firstElementChild.alt = img.alt; $('picBig').showModal(); } });
jarvis.onDelta(t => {
  if (S.mode !== 'speaking') setMode('speaking', 'Responding');
  S.energy = Math.min(1.3, S.energy + 0.22);
  if (!voiceOn) S.mouth = { open: 0.4 + Math.random() * 0.6, wide: Math.random() * 2 - 1, teeth: 0 };   // voice off: his mouth goes with the words as they appear
  if (!live) { live = add('jarvis', ''); liveText = document.createTextNode(''); live.append(liveText); const c = document.createElement('i'); c.className = 'caret'; live.append(c); }
  liveText.data += t; log.scrollTop = 1e9;
});
jarvis.onDone(r => {
  live?.querySelector('.caret')?.remove();
  if (!live && r.text) add('jarvis', r.text);
  if (r.error) add('err', r.error === 'cancelled' ? 'Stopped.' : r.error);
  live = null; if (!r.cut && !Voice.busy()) setMode('idle', 'Standing by');
});
// ---------- attachments: images only, downscaled to JPEG so history/IPC stay small ----------
let files = [];
function toJpeg(src, w, h) {
  const k = Math.min(1, 1568 / Math.max(w, h)), c = document.createElement('canvas');
  c.width = Math.round(w * k); c.height = Math.round(h * k); c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', .85);
}
function addFile(f) {
  if (!f || !/^image/.test(f.type) || files.length >= 5) return;
  const img = new Image(), u = URL.createObjectURL(f);
  img.onload = () => {
    const url = toJpeg(img, img.width, img.height), o = { data: url.split(',')[1] }; URL.revokeObjectURL(u);
    files.push(o); const d = document.createElement('div'); d.className = 'achip';
    d.innerHTML = `<img src="${url}"><b title="Remove">×</b>`;
    d.querySelector('b').onclick = () => { files = files.filter(x => x !== o); d.remove(); };
    $('chips').append(d);
  };
  img.src = u;
}
$('att').onclick = () => $('file').click();
$('file').onchange = e => { [...e.target.files].forEach(addFile); e.target.value = ''; };
q.addEventListener('paste', e => [...e.clipboardData.files].forEach(f => { e.preventDefault(); addFile(f); }));
document.addEventListener('dragover', e => e.preventDefault());
document.addEventListener('drop', e => { e.preventDefault(); [...e.dataTransfer.files].forEach(addFile); });
let sent = Promise.resolve();
async function send() {
  const text = q.value.trim(); if (!text && !files.length) return;
  if (!files.length && START.test(His.swap(text))) { q.value = ''; Convo.start(); return; }
  if (!files.length && WakeUp.hear(text, true)) { q.value = ''; return; }
  const imgs = files.map(f => f.data); q.value = ''; files = []; $('chips').innerHTML = '';
  const body = add('user', text || 'Look at this'); fire(); setMode('thinking', 'Processing');
  const before = sent; let done; sent = new Promise(r => { done = r; });   // a picture takes a second: what he says next must not overtake it
  try {
    const cam = await Cam.hear(text, imgs.length); await before; if (cam.done) return;   // camera.js: "camera on", or a picture to go with "what's this?"
    if (cam.img) imgs.push(cam.img);
    if (imgs.length) { const r = document.createElement('div'); r.className = 'thumbs'; imgs.forEach(d => { const i = new Image(); i.src = 'data:image/jpeg;base64,' + d; r.append(i); }); body.parentNode.append(r); log.scrollTop = 1e9; }
    jarvis.send(cam.text || text || 'Look at this', imgs, cam.mode);
  } finally { done(); }
}
$('f').onsubmit = e => { e.preventDefault(); send(); };
q.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
$('stop').onclick = () => { jarvis.cancel(); Voice.stop(); WakeUp.stop(); };
$('core').onclick = () => q.focus();
// Esc with Settings open only closes that (its own listener); it used to cut Jarvis off mid-sentence as well.
addEventListener('keydown', e => { if (e.key === 'Escape' && !$('picBig').open && $('setModal').hidden && $('jobModal').hidden && $('brainModal').hidden && $('calModal').hidden) { jarvis.cancel(); Voice.stop(); WakeUp.stop(); } });

function showBrain() {
  const b = S.status?.brain; if (!b) return;
  $('linkDot').className = 'dot ' + (b.ok ? 'on' : 'warn'); $('link').textContent = b.label; $('linkChip').title = b.title;
}
// ---------- setting up a brain: the free local one at a press, or Claude. Opens by itself when there is none ----------
const Brain = (() => {
  const m = $('brainModal'), say = (t, bad) => { $('bMsg').textContent = t; $('bMsg').style.color = bad ? 'var(--amber)' : ''; };
  const bar = pct => { $('bBar').hidden = pct == null; $('bBar').firstElementChild.style.width = (pct || 0) + '%'; };
  let busy = false, mine = '';   // mine: a local model that is already here, for someone still choosing
  const choosing = () => !!S.status?.brain.choose;
  const picked = t => { m.hidden = true; jarvis.say(t).then(x => add('jarvis', x || t)); };
  const again = async () => { S.status = await jarvis.status(); showBrain(); return S.status.brain; };
  async function open() {
    m.hidden = false; $('bGo').focus(); if (busy) return;
    say(''); bar(null); $('bPlan').textContent = 'Checking what this PC can run...'; $('bGo').disabled = true;
    const has = S.status?.claude?.connected; $('bClaude').textContent = has ? 'Use Claude' : 'Install Claude for me'; $('bCheck').hidden = !!has;
    $('bHow').textContent = has ? 'Claude Code is already on this PC. If you are not signed in, a page opens for that.' : 'This installs Claude Code, then opens a page for you to sign in.';
    const p = await jarvis.brainPlan().catch(e => ({ error: e.message })); mine = '';
    if (p.error) return $('bPlan').textContent = p.error;
    $('bGo').textContent = 'Set it up for me';
    if (choosing() && p.now && !p.busy) { mine = p.now; $('bGo').textContent = 'Use this one'; $('bPlan').textContent = `Already on this PC: ${p.now}. Nothing to download.`; $('bGo').disabled = false; return; }
    $('bPlan').textContent = p.now === p.model ? `Already set up, with ${p.model}.` : `Downloads ${p.app ? '' : 'Ollama (a free app that runs AI models) and '}the model ${p.model}, ${p.gb} GB. ${p.speed}` + (p.room < p.need ? ` It needs ${p.need} GB free and you have ${p.room} GB.` : '');
    $('bGo').disabled = p.room < p.need || p.now === p.model; if (p.busy) { busy = true; $('bGo').disabled = true; say('Already on it.'); }
  }
  $('bGo').onclick = async () => {
    if (mine) { await jarvis.setSettings({ brain: 'local' }); await again(); mine = ''; return picked('My brain is in, sir. Ask me something.'); }
    busy = true; $('bGo').disabled = true; say('Starting. You can close this and carry on; he will tell you when it is done.'); bar(0); jarvis.brainSetup();
  };
  jarvis.onBrainSetup(async p => {
    if (p.text) { busy = true; say(p.text + (p.pct ? `, ${Math.floor(p.pct)}%` : '')); return bar(p.pct); }
    busy = false; bar(null);
    if (p.error) { $('bGo').disabled = false; say('That did not work: ' + p.error, true); if (m.hidden) add('err', 'Setting up my local brain did not work: ' + p.error); return; }
    await again(); say('Done. He is ready.'); $('bPlan').textContent = `Set up with ${p.model}.`;
    const t = S.status.brain.kind === 'local' ? 'My brain is in, sir. Ask me something.' : 'My local backup brain is ready, sir.'; jarvis.say(t).then(x => add('jarvis', x || t));
  });
  $('bClaude').onclick = async () => {
    if (busy) return say('One thing at a time: still busy with the last one.');
    busy = true; $('bClaude').disabled = $('bGo').disabled = true; say(`Starting. Leave ${His.name} open.`);
    const first = choosing(), r = await jarvis.brainClaude().catch(e => ({ error: e.message })); busy = false; $('bClaude').disabled = false;
    if (r.error) { await open(); return say('That did not work: ' + r.error + '.', true); }
    await again(); if (first) return picked('Claude it is, sir. Ask me something.'); await open(); say('Done. Claude is linked.');
  };
  $('bCheck').onclick = async () => { say('Looking for Claude...'); await again(); if (S.status.claude.connected) return $('bClaude').onclick(); say('No Claude Code on this PC yet. Press Install Claude for me.', true); };
  $('bClose').onclick = () => { m.hidden = true; }; m.onclick = e => { if (e.target === m) m.hidden = true; };
  addEventListener('keydown', e => { if (e.key === 'Escape') m.hidden = true; });
  $('linkChip').onclick = open;
  return { open, again };
})();

// ---------- boot sequence (real checks, shown as they resolve) ----------
// The black-screen safety net in main.js reloads this page, twice in the first minute after the PC starts. That isn't a restart,
// so he comes straight back without the start-up show or the welcome. sessionStorage lasts as long as the window does.
const back = (() => { try { return !!sessionStorage.getItem('jarvis.up'); } catch { return false; } })();
(async function boot() {
  const logEl = $('bootLog'), bar = $('bootBar').firstElementChild, wait = ms => back ? null : new Promise(r => setTimeout(r, ms));
  if (back) { $('boot').style.transition = 'none'; $('boot').classList.add('gone'); }
  const line = (txt, ok) => { const d = document.createElement('div'); d.innerHTML = ''; d.textContent = '> ' + txt + ' '; if (ok) { const s = document.createElement('span'); s.className = 'ok'; s.textContent = ok; d.append(s); } logEl.append(d); };
  const steps = [
    ['INITIALISING STARK INTERFACE', async () => 'OK'],
    ['ESTABLISHING NEURAL LINK', async () => { S.status = await jarvis.status(); called(S.status.name); showWork(S.status.work); return S.status.brain.ok ? S.status.brain.title : 'NO BRAIN YET'; }],
    ['MOUNTING MEMORY CORE', async () => { S.memories = await jarvis.memories(); return `${S.memories.length} ENGRAMS`; }],
    ['SCANNING HOST SYSTEMS', async () => { const s = await jarvis.stats(); return `${s.host} · ${s.cores.length} CORES · ${s.memGB} GB`; }],
    ['RESTORING COMMS LOG', async () => { const h = await jarvis.history(); h.forEach(m => m.pic ? addPic(m, m.at) : add(m.role, m.text, m.at || m.ts)); return `${h.length} MESSAGES`; }],
  ];
  for (let i = 0; i < steps.length; i++) {
    let res; try { res = await steps[i][1](); } catch (e) { res = 'ERROR'; }
    line(steps[i][0], res); bar.style.width = `${(i + 1) / steps.length * 100}%`; await wait(230);
  }
  line('ALL SYSTEMS ONLINE', 'WELCOME BACK, SIR'); await wait(650);
  $('boot').classList.add('gone'); document.body.classList.add('on');
  S.booted = true; S.bootAt = performance.now(); window.__booted = true; try { sessionStorage.setItem('jarvis.up', '1'); } catch {}
  showBrain(); if (S.status && !S.status.brain.ok && (!back || S.status.brain.choose)) Brain.open();
  renderMemories(S.memories);
  setTimeout(() => q.focus(), 1200);
})();

// --demo: fake a thinking phase then a streamed reply, locally, to preview the animations (no Claude call).
if (location.search.includes('demo')) setTimeout(() => {
  add('user', 'Demo: how are the systems looking?'); fire(); setMode('thinking', 'Processing');
  setTimeout(() => {
    setMode('speaking', 'Responding');
    jarvis.say('All systems nominal, sir. Reactor stable, memory core mounted, and every one of your 24 cores is behaving itself.');
    const words = 'All systems nominal, sir. Reactor stable, memory core mounted, and every one of your 24 cores is behaving itself.'.split(' ');
    let i = 0; live = add('jarvis', ''); liveText = document.createTextNode(''); live.append(liveText);
    const iv = setInterval(() => { liveText.data += words[i++] + ' '; S.energy = Math.min(1.3, S.energy + 0.22); if (i >= words.length) { clearInterval(iv); live = null; if (!Voice.busy()) setMode('idle', 'Standing by'); } }, 180);
  }, 5000);
}, 5000);

// ---------- voice playback: in-order queue through an analyser that drives the reactor ----------
const Voice = (() => {
  let ctx, an, data, playing = null, queue = [], vol, deaf = false, text = '', endedAt = 0, said = [];
  const busy = () => !!playing || queue.length > 0;
  // Priority speaker: main turns other apps down while he talks, or somebody talks to him (duck.js). A breath between sentences doesn't count as done.
  let talked = -1e9, told = 0, low = false;
  if (!window.PHONE) (function others() {
    const now = performance.now(); if (busy()) talked = now;
    const on = now - talked < 900; if (on !== low || (on && now - told > 2000)) { low = on; told = now; jarvis.talking(on); }
    setTimeout(others, 50);
  })();
  function ensure() {
    if (ctx) return;
    ctx = new AudioContext(); an = ctx.createAnalyser(); an.fftSize = 512;
    const boost = vol = ctx.createGain(); boost.gain.value = window.PHONE ? 3 : 1; an.connect(boost).connect(ctx.destination);   // phone speakers play it quiet
    data = new Uint8Array(an.fftSize);
    (function meter() {
      if (playing) {
        an.getByteTimeDomainData(data);
        let sum = 0; for (const v of data) sum += (v - 128) ** 2;
        S.energy = Math.max(S.energy, Math.min(1.4, Math.sqrt(sum / data.length) / 22));
      }
      setTimeout(meter, 33);   // timer, not rAF: keeps metering for the voice overlay while the HUD is hidden
    })();
    const lips = ctx.createAnalyser(); lips.fftSize = 1024; lips.smoothingTimeConstant = 0; an.connect(lips);
    const wave = new Uint8Array(1024), freq = new Uint8Array(512), mem = {};
    (function mouth() {
      if (playing && faceMode) {
        lips.getByteTimeDomainData(wave); lips.getByteFrequencyData(freq);
        S.mouth = lipSync(wave, freq, ctx.sampleRate / 1024, mem);
      } else if (voiceOn) S.mouth.open = 0;
      setTimeout(mouth, faceMode ? 16 : 500);
    })();
  }
  async function pump() {
    if (playing) return;
    const a = queue.shift(); if (!a) return;   // main sends them in order. Waiting for a number here went silent for good when one never came (a failed sentence, a HUD reload)
    ensure(); if (ctx.state === 'suspended') ctx.resume(); const claim = playing = {};   // claim before the async decode, or the next sentence starts on top of this one
    try {
      const u8 = a.buf instanceof Uint8Array ? a.buf : new Uint8Array(a.buf);
      const audio = await ctx.decodeAudioData(u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength));
      if (playing !== claim) { if (!busy() && !live && S.mode === 'speaking') setMode('idle', 'Standing by'); return; }   // stopped while decoding
      const src = ctx.createBufferSource(); src.buffer = audio; src.connect(an);
      playing = src; text = a.text || ''; const line = { text, to: 0 }; said = [...said.slice(-30), line]; setMode('speaking', 'Speaking');
      src.onended = () => { endedAt = line.to = performance.now(); const ended = playing === src; if (ended) playing = null; if (!busy() && !live) setMode('idle', 'Standing by'); else if (ended && !busy()) setMode('thinking', 'Working'); pump(); };
      src.start();
    } catch { if (playing === claim) playing = null; pump(); }
  }
  // phone browsers only allow audio after a user gesture: unlock on the first tap anywhere, not just MIC
  const unlock = () => { ensure(); ctx.resume(); };
  ['pointerdown', 'touchend', 'keydown'].forEach(e => globalThis.addEventListener?.(e, unlock, { passive: true }));
  jarvis.onAudio(a => {
    if (deaf || Mic.active()) return;       // made before he was cut off, or he'd talk into the question being asked
    queue.push(a); showEngine(a.engine); pump();
  });
  function stop() { queue = []; if (playing) { const p = playing; playing = null; try { p.stop(); } catch {} } }
  return { busy, stop,
    hear: () => { const now = performance.now(), first = now - talked > 900; talked = now; return first; },   // he is being talked to: other apps go down now, or their sound is in the words
    // For conversation mode: what he is saying, up to a moment after he stops; talk quieter; and stop for good, together with whatever is still on its way.
    text: () => playing || performance.now() - endedAt < 800 ? text : '',
    since: ms => said.filter(l => !l.to || performance.now() - l.to < ms + 800).map(l => l.text).join(' '),   // all he said in the last ms
    duck: on => vol?.gain.setTargetAtTime((on ? 0.25 : 1) * (window.PHONE ? 3 : 1), ctx.currentTime, 0.04),
    async cut() { const heard = playing ? text : ''; stop(); endedAt = 0; deaf = true; try { await jarvis.convo('cut', heard); } finally { deaf = false; } } };
})();

let voiceOn = true;
function showEngine(engine) {
  $('voiceDot').className = 'dot ' + (voiceOn ? (engine === 'none' ? 'warn' : 'on') : '');
  $('voiceLbl').textContent = !voiceOn ? 'Voice off' : engine === 'elevenlabs' ? 'ElevenLabs voice' : engine === 'piper' ? 'Local voice' : 'Voice unavailable';
}
try { voiceOn = localStorage.getItem('jarvis.voice') !== 'off'; } catch {}
jarvis.voice(voiceOn).then(v => showEngine(v.engine));
$('voiceChip').onclick = async () => {
  voiceOn = !voiceOn; try { localStorage.setItem('jarvis.voice', voiceOn ? 'on' : 'off'); } catch {}
  if (!voiceOn) Voice.stop();
  showEngine((await jarvis.voice(voiceOn)).engine);
};
// Averaging downsampler: any mic rate -> 16 kHz mono for Whisper.
function to16k(d, rate) {
  if (rate === 16000) return new Float32Array(d);
  const k = rate / 16000, out = new Float32Array(Math.floor(d.length / k));
  for (let i = 0; i < out.length; i++) {
    const a = Math.floor(i * k), b = Math.min(d.length, Math.floor((i + 1) * k)); let s = 0;
    for (let j = a; j < b; j++) s += d[j];
    out[i] = s / Math.max(1, b - a);
  }
  return out;
}

// ---------- the microphone, with what the speakers play taken out of it ----------
// Everything the PC plays if Windows can do that (main.js switches it on), otherwise his own voice. If listening in on the
// PC's sound fails, the microphone dies with it a moment after it opened: then it's his own voice only until the next start.
let micAll = !window.PHONE, micSure = false;
async function openMic() {
  const get = all => navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: all ? { ideal: 'all' } : true, noiseSuppression: true, autoGainControl: true } });
  const s = await get(micAll), t = s.getAudioTracks()[0];
  if (micSure || t.getSettings().echoCancellation !== 'all') return s;
  await new Promise(r => { t.addEventListener('ended', r); setTimeout(r, 400); });   // only the first time
  if (t.readyState !== 'ended') { micSure = true; return s; }
  console.warn('[jarvis] microphone: cannot cancel the sound of other apps here, only his own voice'); micAll = false; return get(false);
}

// ---------- hearing: mic -> 16 kHz PCM -> local Whisper; auto-stops after you finish talking ----------
const join = cs => { const pcm = new Float32Array(cs.reduce((n, c) => n + c.length, 0)); let o = 0; for (const c of cs) { pcm.set(c, o); o += c.length; } return pcm; };
const Mic = (() => {
  let ctx, stream, node, chunks = [], on = false, heard = false, peeked = false, silent = 0, t0 = 0, held = false, taker = null, nth = 0;
  async function start(hold = false) {
    if (on) return; held = hold; on = true; Voice.stop(); const mine = ++nth; let s;
    try {
      s = await openMic();
    } catch { if (mine !== nth) return; on = false; if (taker) return give(null); add('err', 'Microphone unavailable.'); return; }
    if (!on || mine !== nth) return s.getTracks().forEach(t => t.stop());   // let go of the key while it was opening
    stream = s; ctx = new AudioContext();   // device's native rate: forcing 16 kHz errors on some interfaces (e.g. GoXLR); we downsample instead
    const src = ctx.createMediaStreamSource(stream);
    node = ctx.createScriptProcessor(4096, 1, 1);
    src.connect(node); node.connect(ctx.destination);
    chunks = []; heard = false; peeked = false; silent = 0; t0 = performance.now();
    $('mic').classList.add('on'); setMode('listening', 'Listening');
    node.onaudioprocess = e => {
      if (!on) return; Voice.hear(); taker?.ready?.(); if (taker) taker.ready = null;
      const d = to16k(e.inputBuffer.getChannelData(0), ctx.sampleRate); chunks.push(d);
      let sum = 0; for (let i = 0; i < d.length; i++) sum += d[i] * d[i];
      const rms = Math.sqrt(sum / d.length);
      S.energy = Math.max(S.energy, Math.min(1.3, rms * 12));
      if (rms > 0.015) { heard = true; silent = 0; } else silent += d.length / 16;
      const el = performance.now() - t0;
      if (!held && !taker && heard && silent > 350 && !peeked) {   // a pause: if it's already a plain command, do it now
        peeked = true; const mine = chunks;
        jarvis.peek(join(chunks)).then(r => { if (r?.text && on && chunks === mine && silent > 350) { finish(); q.value = r.text; send(); } });
      } else if (rms > 0.015) peeked = false;
      if (!held && ((heard && silent > (taker ? 800 : 1200)) || el > (taker ? 9000 : 30000) || (!heard && el > 8000))) stop();
    };
  }
  function finish() {
    on = false; $('mic').classList.remove('on');
    try { node.disconnect(); stream.getTracks().forEach(t => t.stop()); ctx.close(); } catch {}
  }
  async function stop() {
    if (!on) return; finish();
    if (taker) { setMode('idle', 'Standing by'); return give(heard ? join(chunks) : new Float32Array(0)); }
    if (!heard) { setMode('idle', 'Standing by'); return; }
    const pcm = join(chunks);
    setMode('thinking', 'Transcribing');
    const r = await jarvis.transcribe(pcm);
    if (r.text) { q.value = r.text; send(); }
    else { setMode('idle', 'Standing by'); if (r.error) add('err', `Hearing failed: ${r.error}`); }
  }
  // One recording for the voice calibration, not an order: resolves to the sound, or null if there is no microphone or it was dropped.
  const give = pcm => { const t = taker; taker = null; t?.got(pcm); };
  const take = ready => new Promise(got => { if (on) return got(null); taker = { got, ready }; start(); });   // ready: the microphone is open now
  const drop = () => { if (!taker) return; if (on) finish(); setMode('idle', 'Standing by'); give(null); };
  return { toggle: () => (on ? stop() : start()), start, stop, take, drop, active: () => on };
})();
const micButton = () => Convo.active() ? Convo.stop() : Mic.toggle();
$('mic').onclick = micButton;
jarvis.onPtt(micButton);
// Push-to-talk: main forwards each auto-repeat of the held key; once the repeats stop, the key was released.
let pttT;
jarvis.onPttHold(() => {
  if (Convo.active()) return;   // already listening
  const first = !Mic.active(); if (first) Mic.start(true);
  clearTimeout(pttT); pttT = setTimeout(() => Mic.stop(), first ? 1100 : 450);   // first gap = Windows key-repeat delay; echo cancelling holds the sound back 170 ms
});
// ---------- tool activity: show exactly what Jarvis ran ----------
jarvis.onTool(t => {
  const cmd = t.input?.command || t.input?.query || t.input?.url || '';
  const pc = /pc\.js\s+(.*)$/.exec(cmd);
  const label = pc ? pc[1] : t.name === 'WebSearch' ? `SEARCH · ${cmd}` : t.name === 'WebFetch' ? `FETCH · ${cmd}` : `${t.name} · ${cmd}`;
  const row = add('err', label).parentElement; row.classList.add('tool'); row.querySelector('b').textContent = 'Executing';
  setMode('thinking', 'Executing'); S.glitch = 0.3; S.energy = Math.min(1.3, S.energy + 0.6);
});

jarvis.onReminder(r => { agenda(); const row = add('err', r.text).parentElement; row.classList.add('tool'); row.querySelector('b').textContent = 'Reminder'; S.glitch = 0.4; S.energy = 1.2; });

// ---------- ongoing jobs: what he looks after by himself, and what he did while nobody was watching ----------
jarvis.onJob?.(r => add('jarvis', r.text));
const JobsUI = (() => {
  const m = $('jobModal'), el = (tag, text, cls) => { const e = document.createElement(tag); if (text) e.textContent = text; if (cls) e.className = cls; return e; };
  const at = t => new Date(t).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const msg = t => { $('jobMsg').textContent = t || ''; };
  const act = (label, verb, id) => { const b = el('button', label); b.type = 'button'; b.onclick = async () => { b.disabled = true; const r = await jarvis.jobDo(verb, id); msg(r.error || ''); refresh(); }; return b; };
  function card(j) {
    const d = el('div', '', 'job'), last = j.log[0], b = el('div', '', 'jbtns');
    d.append(el('h3', j.name), el('p', `${j.when}, ${j.state}`, 'dim'), el('p', j.brief), el('p', 'Allowed without asking you: ' + (j.may.length ? j.may.map(k => MAY[k] || k).join(', ') : 'only research and drafts'), 'dim'));
    if (last) d.append(el('p', `${at(last.at)}: ${last.report}`)); if (last?.needs) d.append(el('p', 'Needs you: ' + last.needs, 'needs'));
    if (j.log.length) {
      const h = el('details'), ul = el('ul'); h.append(el('summary', 'Everything I did'), ul); h.open = open.has(j.id); h.ontoggle = () => h.open ? open.add(j.id) : open.delete(j.id);
      for (const x of j.log) { const li = el('li', `${at(x.at)}: ${x.report}`); if (x.did?.length) { const s = el('ul'); x.did.forEach(t => s.append(el('li', t))); li.append(s); } ul.append(li); }
      d.append(h);
    }
    const rm = el('button', 'Remove'); rm.type = 'button';   // two presses, not a pop-up
    rm.onclick = async () => { if (rm.dataset.sure) { const r = await jarvis.jobDo('remove', j.id); msg(r.error || r.msg); refresh(); } else { rm.dataset.sure = 1; rm.textContent = 'Really remove?'; } };
    b.append(act('Run now', 'run', j.id), act(j.paused ? 'Resume' : 'Pause', j.paused ? 'resume' : 'pause', j.id), ...(window.PHONE ? [] : [act('Open folder', 'open', j.id)]), rm);
    d.append(b); return d;
  }
  const open = new Set(), MAY = { edit: 'edit your website files', commands: 'use this PC', publish: 'publish things', message: 'message people', delete: 'delete files', spend: 'spend money' };
  async function refresh() {
    const v = await jarvis.jobs?.().catch(() => null); if (!v?.jobs) return;   // phone talking to an older app
    const needs = v.jobs.some(j => j.log[0]?.needs), busy = v.jobs.some(j => /^working/.test(j.state));
    $('jobDot').className = 'dot ' + (needs ? 'warn' : v.jobs.length && !v.paused ? 'on' : '');
    $('jobLbl').textContent = !v.jobs.length ? 'Jobs' : v.paused ? 'Jobs paused' : needs ? 'A job needs you' : busy ? 'On a job' : `${v.jobs.length} job${v.jobs.length > 1 ? 's' : ''}`;
    if (m.hidden) return;
    $('jobSum').textContent = v.jobs.length ? `${v.today} of ${v.limit} runs used today` : '';
    $('jobList').replaceChildren(...(v.jobs.length ? v.jobs.map(card) : [el('p', 'Nothing yet. Ask me to look after something, like "look after my business, check on it every weekday morning", and I\'ll keep working on it by myself and report back here.')]));
    $('jobAll').hidden = !v.jobs.length; $('jobAll').textContent = v.paused ? 'Resume all jobs' : 'Pause all jobs'; $('jobAll').onclick = async () => { await jarvis.jobDo(v.paused ? 'resume' : 'pause', ''); refresh(); };
  }
  $('jobChip').onclick = () => { m.hidden = false; msg(''); refresh(); $('jobClose').focus(); };
  $('jobClose').onclick = () => { m.hidden = true; }; m.onclick = e => { if (e.target === m) m.hidden = true; };
  addEventListener('keydown', e => { if (e.key === 'Escape') m.hidden = true; });
  jarvis.onJobs?.(refresh); refresh();
  return { refresh };
})();

// ---------- conversation mode: the mic stays open and you just talk (who talks when is in convo.js) ----------
let jumpIn = true; try { jumpIn = localStorage.getItem('jarvis.jump') !== 'off'; } catch {}
const Convo = (() => {
  let ctx, stream, node, line = Promise.resolve(), mute = false;
  const say = t => { if (voiceOn) jarvis.say(t); };
  const turns = new Turns({
    transcribe: async pcm => (await jarvis.transcribe(pcm)).text,
    busy: () => S.mode === 'thinking' || S.mode === 'speaking', spoken: Voice.text, jump: () => jumpIn, duck: Voice.duck,
    cut() { Voice.cut(); setMode('listening', 'Listening'); },
    async turn(text, { butt }) {
      const h = HUSH.exec(His.swap(text));
      if (h) { if (h[1]) jarvis.cancel(); setMode('idle'); return; }
      if (END.test(His.swap(text))) { stop(); say('Right you are, sir.'); return; }
      if (butt) await jarvis.convo('butt');
      q.value = text; send();
    },
    nudge() { jarvis.convo('nudge'); },
    gone() { stop(); add('err', 'It went quiet, so I ended the conversation. The microphone is off.'); },
  });
  function show() {
    document.body.classList.toggle('convo', !!S.convo); $('cvChip').setAttribute('aria-pressed', !!S.convo);
    $('cvDot').className = 'dot' + (S.convo ? ' warn' : ''); $('cvLbl').textContent = S.convo ? 'Microphone on' : 'Conversation';
  }
  async function start() {
    if (S.convo) return;
    if (window.PHONE) return void add('err', 'Conversation mode only works on the PC for now.');
    S.convo = true;
    try { stream = await openMic(); }
    catch { S.convo = false; add('err', 'Microphone unavailable.'); return; }
    if (!S.convo) return stream.getTracks().forEach(t => t.stop());   // changed his mind while it was opening
    stream.getTracks()[0].onended = () => { stop(); add('err', 'The microphone was disconnected, so the conversation ended.'); };
    ctx = new AudioContext();   // native rate, downsampled below (see Mic)
    const src = ctx.createMediaStreamSource(stream); node = ctx.createScriptProcessor(2048, 1, 1); src.connect(node); node.connect(ctx.destination);
    await jarvis.convo('start'); turns.reset(); line = Promise.resolve();
    node.onaudioprocess = e => {
      if (!S.convo) return;
      const d = to16k(e.inputBuffer.getChannelData(0), ctx.sampleRate); let sum = 0; for (const v of d) sum += v * v;
      const rms = Math.sqrt(sum / d.length); if (S.mode === 'listening') S.energy = Math.max(S.energy, Math.min(1.3, rms * 12));
      line = line.then(async () => { const p = await jarvis.vad(d); if (S.convo && p > 0.5) Voice.hear(); if (S.convo) turns.feed(d, p ?? (rms > 0.02 ? 1 : 0)); }).catch(() => {});
    };
    if (!voiceOn) { mute = true; $('voiceChip').click(); }   // a conversation needs his voice; put back afterwards
    show(); setMode('idle'); say("Go on then, sir, I'm listening.");
  }
  function stop() {
    if (!S.convo) return; S.convo = false; turns.reset(); Voice.duck(false); jarvis.convo('stop');
    try { node.disconnect(); stream.getTracks().forEach(t => t.stop()); ctx.close(); } catch {}
    if (mute) { mute = false; if (voiceOn) $('voiceChip').click(); }
    show(); if (S.mode === 'listening') setMode('idle', 'Standing by');
  }
  return { start, stop, active: () => !!S.convo };
})();
$('cvChip').hidden = !!window.PHONE;
$('cvChip').onclick = () => Convo.active() ? Convo.stop() : Convo.start();

// ---------- hands-free: always-on mic, VAD-segmented phrases; wake.js decides which ones are meant for Jarvis ----------
const HandsFree = (() => {
  let on = false, ctx, stream, node, seg = [], pre = [], inSpeech = false, silent = 0, armed = 0, busy = false, peeked = false, ducked = false, loud = 0, before = { text: '', at: 0 };
  const ear = new Ear();
  const SR = 16000, THR = 0.02;
  async function start() {
    try { stream = await openMic(); }
    catch { add('err', 'Microphone unavailable for hands-free.'); return false; }
    if (!on) { stream.getTracks().forEach(t => t.stop()); return false; }   // switched off while it was opening
    // Lost (unplugged, or the sound it cancels against changed): open it again, once.
    stream.getAudioTracks()[0].onended = async () => { if (!on) return; micSure = false; stop(); await new Promise(r => setTimeout(r, 1000)); if (on && !(await start())) set(false); };
    ctx = new AudioContext();   // native rate, downsampled to 16 kHz below
    const src = ctx.createMediaStreamSource(stream); node = ctx.createScriptProcessor(4096, 1, 1);
    src.connect(node); node.connect(ctx.destination);
    node.onaudioprocess = e => {
      if (!on || Mic.active() || Calibrate.reading()) return;
      if (Convo.active()) { seg = []; pre = []; inSpeech = false; return; }   // it has its own ear
      const d = to16k(e.inputBuffer.getChannelData(0), ctx.sampleRate);
      let sum = 0; for (let i = 0; i < d.length; i++) sum += d[i] * d[i];
      const rms = Math.sqrt(sum / d.length);
      WakeUp.feed(d);   // listening for two claps
      if (rms > THR) { inSpeech = true; silent = 0; peeked = false; if (++loud > 1 && !ducked && Voice.text()) { ducked = true; Voice.duck(true); } }   // quieter while somebody talks over him: they are understood better
      else { loud = 0; if (inSpeech) silent += d.length / 16; }
      // What came just before counts too: the p of "pair" is too quiet to notice, and without it he heard "air".
      if (inSpeech && !window.PHONE) { const from = seg.length ? [d] : [...pre, d];   // a voice, not just noise: other apps go quieter until he has finished, and a song that was in here before it is dropped
        for (const x of from) jarvis.vad(x, true).then(p => { if (on && ear.feed(p, Date.now(), Date.now() - armed < 8000, rms) && Voice.hear() && seg.length > 15) seg = seg.slice(-10); }).catch(() => {}); }
      if (inSpeech) { seg.push(...pre, d); pre = []; } else { pre.push(d); while (pre.length * d.length / SR > 0.4) pre.shift(); }
      const len = seg.reduce((n, c) => n + c.length, 0) / SR;
      if (inSpeech && silent > 350 && !peeked && !busy && len > 0.5 && !cutOff(leadIn(len))) {   // same early start as the mic button
        peeked = true; const mine = seg, his = Voice.since(len * 1000);
        jarvis.peek(join(seg), true).then(r => { if (r?.text && !isEcho(r.text, his) && seg === mine && silent > 350) { seg = []; inSpeech = false; silent = 0; ear.phrase(true); Voice.stop(); q.value = r.text; send(); } });
      }
      if (ducked && (!inSpeech || silent > 800)) { ducked = false; Voice.duck(false); }
      if (inSpeech && (silent > 800 || len > 15)) { const s = seg; seg = []; inSpeech = false; silent = 0; if (len > 0.5) handle(s, leadIn(len), Voice.since(len * 1000)); }
    };
    return true;
  }
  // What he was saying just before this phrase, if he only paused for breath: "I was telling my mate about ... Jarvis".
  const leadIn = len => Date.now() - len * 1000 - before.at < 2500 ? before.text : '';
  async function handle(chunks, lead, his) {   // his: what he was saying himself meanwhile
    if (busy) return; busy = true; const at = Date.now();
    try {
      const pcm = new Float32Array(chunks.reduce((n, c) => n + c.length, 0)); let o = 0; for (const c of chunks) { pcm.set(c, o); o += c.length; }
      const text = notHim((await jarvis.transcribe(pcm)).text || '', his);
      if (!text) return his ? null : ear.phrase(false, Date.now());   // singing, most likely
      if (his && pipeDown(text)) { jarvis.cancel(); Voice.stop(); return setMode('idle', 'Standing by'); }
      if (WakeUp.hear(text)) return;   // two claps and "wake up, daddy's home"
      const w = forMe(text, lead), waiting = Date.now() - armed < 8000; before = { text: w ? '' : text, at }; ear.phrase(!!w || waiting, Date.now());
      if (w) {
        Voice.stop();                                   // talking to him always interrupts him
        if (w.rest && !/^(stop(?: talking)?|shut up|quiet|cancel)[.!]?$/i.test(w.rest)) { q.value = w.rest; send(); }
        else if (!w.rest) { armed = Date.now(); setMode('listening', 'Listening'); S.energy = 1; }
        else jarvis.cancel();
      } else if (waiting) {           // "Jarvis." ... then the command
        armed = 0; if (stillAbout(text)) return setMode('idle', 'Standing by');
        q.value = text; send();
      }
    } finally { busy = false; }
  }
  function stop() { try { node.disconnect(); stream.getTracks().forEach(t => t.stop()); ctx.close().catch(() => {}); } catch {} seg = []; pre = []; inSpeech = ducked = false; Voice.duck(false); }
  async function set(v) {
    if (v === on) return; on = v;
    if (on && !(await start())) on = false;
    if (!on) stop();
    $('hfDot').className = 'dot ' + (on ? 'on' : ''); $('hfLbl').textContent = on ? `Say "${His.name}"` : 'Hands-free off';
    try { localStorage.setItem('jarvis.handsfree', on ? 'on' : 'off'); } catch {}
  }
  return { set, toggle: () => set(!on), active: () => on };
})();
$('hfChip').onclick = () => HandsFree.toggle();
try { if (localStorage.getItem('jarvis.handsfree') === 'on') HandsFree.set(true); } catch {}

// ---------- learning your voice: he shows a line, you read it (main/calibrate.js does the learning) ----------
const Calibrate = (() => {
  const m = $('calModal'), msg = (t, bad) => { $('calMsg').textContent = t || ''; $('calMsg').style.color = bad ? 'var(--amber)' : ''; };
  const say = (t, on) => { $('calHint').textContent = t; $('calHint').classList.toggle('on', !!on); };
  let turn = 0, skip = false, reading = false;   // turn: goes up when he stops, so a line still being listened to is dropped
  const screen = on => { reading = on; $('calRead').hidden = !on; $('calIntro').hidden = on; $('calFoot').hidden = on; };
  async function refresh() {
    const s = await jarvis.calibrate('state'); $('calForget').hidden = !s.at && !s.words.length; $('calGo').textContent = s.at ? 'Read them again' : 'Start';
    $('calWords').replaceChildren(...s.words.map(w => { const b = document.createElement('button'); b.type = 'button'; b.textContent = w + ' ×'; b.setAttribute('aria-label', 'Remove ' + w); b.onclick = async () => { await jarvis.calibrate('forget', w); refresh(); }; return b; }));
  }
  async function open() { if (window.PHONE) return; Convo.stop(); $('setModal').hidden = true; m.hidden = false; screen(false); msg(''); await refresh(); $('calGo').focus(); }
  function halt() { turn++; Mic.drop(); if (reading) screen(false); }
  function close() { halt(); m.hidden = true; }
  // One line: listen, and ask again if it was no good. Twice at most, then it's left out.
  async function line(text, send, my) {
    // The line only shows once he can hear it: read any sooner, its first sound would be lost.
    $('calLine').textContent = '\u00a0'; let why = 'Say it now';
    for (let go = 0; go < 3 && my === turn && !skip; go++) {
      const pcm = await Mic.take(() => { if (my === turn && !skip) { $('calLine').textContent = text; say(why, true); } }); if (my !== turn || skip) return null;
      if (!pcm) return { error: 'Microphone unavailable.' };
      say('Got it'); const r = await send(pcm); if (my !== turn) return null; if (!r?.again) return r; why = r.again;
    }
    return null;
  }
  async function start() {
    if (reading) return;
    const s = await jarvis.calibrate('start'); if (s.error) return msg(s.error, true);
    const my = ++turn; msg(''); screen(true); $('calSkip').hidden = false;
    for (let i = 0; i < s.lines.length; i++) {
      skip = false; $('calAt').textContent = `${i + 1} of ${s.lines.length}`; $('calBar').firstElementChild.style.width = `${i / s.lines.length * 100}%`;
      const r = await line(s.lines[i].text, pcm => jarvis.calibrate('say', i, pcm), my); if (my !== turn) break;
      if (r?.error) { halt(); $('calAt').textContent = 'Esc closes'; return msg(r.error, true); }
    }
    $('calAt').textContent = 'Esc closes'; if (my !== turn) return msg('Stopped, so nothing changed.');
    screen(false); const r = await jarvis.calibrate('done'); if (r.error) return msg(r.error, true);
    msg(`Done. I heard ${r.right} of ${r.of} right.` + (r.fixed.length ? ` Now I know how you say ${r.fixed.map(t => `"${t.replace(/[.?]$/, '')}"`).join(', ')}.` : '') + ' If I still get a word wrong, teach it to me above.');
    refresh();
  }
  async function teach() {
    const w = $('calNew').value.trim(); if (reading) return; if (!w) return msg('Type the word first.', true);
    const my = ++turn; msg(''); skip = false; screen(true); $('calSkip').hidden = true; $('calBar').firstElementChild.style.width = '0';
    const r = await line(w, pcm => jarvis.calibrate('teach', w, pcm), my); if (my !== turn) return msg('Stopped, so nothing changed.');
    screen(false); if (r?.error) return msg(r.error, true); $('calNew').value = ''; msg(!r ? `I couldn't make that out, so nothing changed.` : r.inside ? `Got it. I'll listen out for "${r.word}".` : r.alone ? `Got it. I'll know "${r.word}" when you say it on its own, but not inside a sentence.` : 'That was too long to learn by its sound. Try one short word.', r && !r.inside && !r.alone); refresh();
  }
  $('calGo').onclick = start; $('calTeach').onclick = teach; $('calClose').onclick = close; $('calStop').onclick = halt;
  $('calSkip').onclick = () => { skip = true; Mic.drop(); };
  $('calNew').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); teach(); } };
  $('calForget').onclick = async e => {   // two presses, not a pop-up
    const b = e.currentTarget; if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Really forget?'; return; }
    delete b.dataset.sure; b.textContent = 'Forget my voice'; await jarvis.calibrate('forget'); msg('Forgotten. The recordings are deleted.'); refresh();
  };
  m.onclick = e => { if (e.target === m && !reading) close(); };
  addEventListener('keydown', e => { if (e.key === 'Escape' && !m.hidden) close(); });
  jarvis.onUi(a => { if (a === 'calibrate') open(); });
  return { open, reading: () => reading };
})();

// tray actions
jarvis.onUi(a => { if (a === 'voice') $('voiceChip').click(); if (a === 'handsfree') $('hfChip').click(); if (a === 'stop') { Voice.stop(); WakeUp.stop(); }
  if (!window.PHONE && /^convo/.test(a)) (a === 'convo-on' || (a === 'convo' && !Convo.active()) ? Convo.start : Convo.stop)(); });
// spoken welcome once the boot sequence has finished
setTimeout(() => { if (!back && voiceOn && !location.search.includes('demo')) jarvis.say(S.status?.brain.ok ? 'Welcome back, sir. All systems online.' : 'Sir, I need a brain before I can think. Pick one on the screen and I\'ll sort it out.'); }, 3600);

// now playing (Windows media session)
jarvis.onNowPlaying(n => {
  const has = !!(n && n.title);
  $('npTitle').textContent = has ? n.title : 'Nothing playing';
  $('npArtist').textContent = has ? n.artist || '' : '';
  $('npPanel').title = has ? [n.title, n.artist, String(n.app || '').replace(/\.exe$/i, '').split(/[!.\\]/).pop(), n.status].filter(Boolean).join(', ') : '';
  $('npEq').className = 'eq' + (has && n.status === 'Playing' ? ' on' : '');
});

// ---------- settings ----------
const Settings = (() => {
  const m = $('setModal');
  const typed = new Set(), SAVED = ['sCity', 'sWakeSong', 'sOwn', 'sHisName', 'sCallMe', 'sVoiceId', 'sKey', 'sNlIp', 'sSpId', 'sTwId', 'sTwSecret', 'sDcMute', 'sDcDeaf', 'sDcLeave'];   // fields that wait for Save
  const put = (id, v) => { if (!typed.has(id)) $(id).value = v || ''; };   // flipping a switch must not wipe what he's halfway through typing
  const sw = (id, on) => $(id).setAttribute('aria-checked', !!on), isOn = id => $(id).getAttribute('aria-checked') === 'true';
  const linked = (id, on) => { $(id).classList.toggle('linked', !!on); $(id).querySelector('em').textContent = on ? 'Connected' : 'Not connected'; };
  const edited = () => { $('sSave').hidden = !typed.size; };
  for (const id of SAVED) $(id).oninput = () => { typed.add(id); edited(); msg(''); };
  $('setNav').onclick = e => {
    const s = e.target.dataset.s; if (!s) return;
    for (const b of $('setNav').children) b.dataset.s === s ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current');
    for (const p of $('setBody').children) p.hidden = p.dataset.s !== s;
    e.target.scrollIntoView({ inline: 'center', block: 'nearest' }); $('setBody').scrollTop = 0; msg('');
  };
  $('sClose').onclick = () => { m.hidden = true; };
  async function refresh() {
    const s = await jarvis.getSettings();
    $('sStyle').replaceChildren(...s.personalities.map(p => opt(p.id, p.name))); $('sStyle').value = s.personality; styles = s.personalities; showStyle(); put('sOwn', s.ownStyle); put('sHisName', s.hisName); put('sCallMe', s.callMe);
    put('sCity', s.city); put('sWakeSong', s.wakeSong); put('sVoiceId', s.voiceId); put('sKey', '');
    $('sKeyState').textContent = s.hasKey ? 'Saved, encrypted' : 'No key saved'; $('sClearKey').hidden = !s.hasKey;
    put('sSpId', s.spotifyClientId); put('sTwId', s.twitchClientId); put('sTwSecret', '');
    linked('cSp', s.spotifyConnected); linked('cTw', s.twitchConnected); linked('cNl', s.nanoleafPaired); linked('cCal', s.calendarConnected); linked('cMail', s.mail);
    $('sTwState').textContent = 'Paste your client ID and secret from dev.twitch.tv/console, then connect.' + (s.twitchHasSecret ? ' Your secret is saved; leave it empty to keep it.' : '');
    put('sNlIp', s.nanoleafIp); $('sNlState').textContent = s.nanoleafPaired ? 'Paired. Press Pair to do it again.' : 'Press Pair, then hold the power button on your panels until it flashes.'; $('sCalPw').value = '';
    $('sMailState').textContent = s.mail ? `Connected as ${s.mail}. He can read and write drafts, never send.` : 'Needs an app password, not your normal one. Gmail: myaccount.google.com/apppasswords. iCloud: account.apple.com. Outlook and Hotmail don\'t work.'; $('sMailPw').value = ''; $('sMailConn').textContent = s.mail ? 'Disconnect' : 'Connect';
    put('sDcMute', s.discord.mute); put('sDcDeaf', s.discord.deafen); put('sDcLeave', s.discord.leave);
    $('sEngine').textContent = s.engine === 'elevenlabs' ? 'Using ElevenLabs' : s.engine === 'piper' ? 'Using the voice on this PC' : 'No voice available';
    sw('sJump', jumpIn);
    sw('sHands', s.hands); sw('sEmotion', s.emotion);
    $('sSpeak').value = s.speakUp; $('sPriority').value = s.priority;
    if (jarvis.buzz) { $('buzzRow').hidden = false; sw('sBuzz', (await jarvis.buzz().catch(() => ({}))).on); }
    sw('sPtt', s.ptt); $('sPttKey').value = s.pttKey;
    $('sStt').value = s.stt; $('sSttState').textContent = s.sttEngine === 'loading' ? 'Loading (the first time downloads the model)…' : (s.sttEngine || '').replace(/^./, c => c.toUpperCase());
    $('calRow').hidden = !!window.PHONE;
    if (!window.PHONE) { const c = await jarvis.calibrate('state'); $('sCalState').textContent = c.renamed ? `Learned, but not his new name yet. Open it and read the lines again` : c.at ? 'Learned on ' + new Date(c.at).toLocaleDateString([], { day: 'numeric', month: 'long' }) : 'Does he mishear you? Read a few lines out loud and he learns your accent'; }
    sw('sVoice', voiceOn); sw('sHf', HandsFree.active());
    $('sTheme').value = document.documentElement.classList.contains('vice') ? 'vice' : 'default';
    $('sFace').value = faceMode;
    $('sMemDir').textContent = s.memoryDir || '';
    $('sBrain').value = s.brain; $('sLocalUrl').value = s.localUrl; brain = s; scan();
  }
  // Local brain: list every model the local AI apps on this PC report; picking one saves it straight away.
  let brain = {}, styles = [];
  const showStyle = () => { const id = $('sStyle').value; $('sStyleWhat').textContent = styles.find(p => p.id === id)?.blurb || ''; $('ownRow').hidden = id !== 'own'; };
  const opt = (value, text) => Object.assign(document.createElement('option'), { value, textContent: text });
  async function scan() {
    $('sBrainState').textContent = 'Looking for local models…';
    const found = await jarvis.localModels($('sLocalUrl').value), sel = $('sModel');
    sel.replaceChildren(opt('', 'Automatic (best one installed)'), ...found.map(f => opt(JSON.stringify(f), `${f.model}  ·  ${f.tools ? (f.vision ? 'does things, sees pictures' : 'does things') : 'chat only, cannot do things'}  ·  ${f.url}`)));
    const cur = found.find(f => f.model === brain.localModel && f.url === brain.localUrl);
    if (brain.localModel && !cur) sel.append(opt(JSON.stringify({ url: brain.localUrl, model: brain.localModel }), `${brain.localModel} (not running)`));
    sel.value = brain.localModel ? JSON.stringify(cur || { url: brain.localUrl, model: brain.localModel }) : '';
    $('sBrainState').textContent = found.length ? `${found.length} found on this PC` : 'None running. Press Set up below';
  }
  $('sScan').onclick = scan; $('sSetup').onclick = () => { m.hidden = true; Brain.open(); };
  $('sTheme').onchange = () => {
    try { localStorage.setItem('jarvis.theme', $('sTheme').value); } catch {}
    applyTheme(C, $('sTheme').value); // the floor redraws itself: its cache key includes the colour
  };
  $('sFace').onchange = () => { try { localStorage.setItem('jarvis.face', $('sFace').value); } catch {} setFace($('sFace').value); };
  $('sCal').onclick = () => Calibrate.open();
  $('sStt').onchange = async () => { await jarvis.setSettings({ stt: $('sStt').value }); msg('Switching speech recognition, ready in a few seconds.'); refresh(); };
  $('sBrain').onchange = async () => { await jarvis.setSettings({ brain: $('sBrain').value }); Brain.again(); msg($('sBrain').value === 'local' ? 'Using the local model for everything.' : 'Using Claude, local model as backup.'); };
  $('sModel').onchange = async () => {
    const f = $('sModel').value ? JSON.parse($('sModel').value) : { url: '', model: '' };
    const r = await jarvis.setSettings({ localUrl: f.url, localModel: f.model });
    if (r.error) return msg(r.error, true);
    brain = { ...brain, localUrl: f.url, localModel: f.model }; $('sLocalUrl').value = f.url; Brain.again(); msg('Local model: ' + (f.model || 'automatic'));
  };
  const msg = (t, bad) => { $('sMsg').textContent = t; $('sMsg').style.color = bad ? 'var(--amber)' : 'var(--cyan)'; };
  $('setChip').onclick = () => { m.hidden = false; typed.clear(); edited(); msg(''); refresh(); };
  m.onclick = e => { if (e.target === m) m.hidden = true; };
  addEventListener('keydown', e => { if (e.key === 'Escape') m.hidden = true; });
  $('sVoice').onclick = async () => { $('voiceChip').click(); setTimeout(refresh, 200); };
  $('sHf').onclick = async () => { await HandsFree.toggle(); refresh(); };
  $('sJump').onclick = () => { jumpIn = !jumpIn; try { localStorage.setItem('jarvis.jump', jumpIn ? 'on' : 'off'); } catch {} sw('sJump', jumpIn); };
  $('sStyle').onchange = async () => {
    showStyle(); await jarvis.setSettings({ personality: $('sStyle').value });
    if ($('sStyle').value === 'own' && !$('sOwn').value.trim()) { $('sOwn').focus(); msg('Describe him, then press Save.'); } else msg('He talks like that from his next reply.');
  };
  $('sPriority').onchange = () => jarvis.setSettings({ priority: $('sPriority').value });
  $('sSpeak').onchange = () => jarvis.setSettings({ speakUp: $('sSpeak').value });
  $('sBuzz').onclick = async () => {
    $('sBuzzMsg').textContent = 'One second...'; const r = await jarvis.buzz(!isOn('sBuzz')).catch(e => ({ on: false, msg: 'That didn\'t work: ' + e.message }));
    sw('sBuzz', r.on); $('sBuzzMsg').textContent = r.msg;
  };
  $('sEmotion').onclick = async () => { await jarvis.setSettings({ emotion: !isOn('sEmotion') }); refresh(); };
  $('sHands').onclick = async () => { await jarvis.setSettings({ hands: !isOn('sHands') }); refresh(); };
  $('sPtt').onclick = async () => { await jarvis.setSettings({ ptt: !isOn('sPtt'), pttKey: $('sPttKey').value || 'Home' }); refresh(); };
  $('sPttKey').onkeydown = async e => {   // capture a key as an Electron accelerator
    e.preventDefault(); if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
    const k = e.code.replace(/^Key|^Digit|^Arrow/, ''), mods = [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter(Boolean);
    $('sPttKey').value = [...mods, k].join('+'); await jarvis.setSettings({ pttKey: $('sPttKey').value }); msg('Push-to-talk key: ' + $('sPttKey').value);
  };
  $('sSave').onclick = async () => {
    const r = await jarvis.setSettings({ city: $('sCity').value, ...(typed.has('sWakeSong') && { wakeSong: $('sWakeSong').value }), ownStyle: $('sOwn').value, ...(typed.has('sHisName') && { hisName: $('sHisName').value }), callMe: $('sCallMe').value, voiceId: $('sVoiceId').value, key: $('sKey').value,
      nanoleafIp: $('sNlIp').value, spotifyClientId: $('sSpId').value, twitchClientId: $('sTwId').value, twitchSecret: $('sTwSecret').value,
      discord: { mute: $('sDcMute').value, deafen: $('sDcDeaf').value, leave: $('sDcLeave').value } });
    if (r.error) return msg(r.error, true);
    typed.clear(); edited(); msg('Saved.'); showEngine(r.engine); refresh();
  };
  $('sClearKey').onclick = async () => { const r = await jarvis.setSettings({ clearKey: true }); msg('Key removed.'); showEngine(r.engine); refresh(); };
  for (const [btn, which] of [['sSpConn', 'spotify'], ['sTwConn', 'twitch'], ['sKlPair', 'keylight']]) $(btn).onclick = async () => {
    await $('sSave').onclick(); msg(which === 'keylight' ? 'Searching the network for Key Lights…' : 'Opening ' + which + ' login…');
    const r = await jarvis.connect(which); r.error ? msg(r.error, true) : msg(r.msg); refresh();
  };
  $('sNlPair').onclick = async () => {
    const b = $('sNlPair'), say = t => { $('sNlState').textContent = t; }; b.disabled = true;
    try {
      await jarvis.setSettings({ nanoleafIp: $('sNlIp').value }); typed.delete('sNlIp'); edited(); say('Looking for your Nanoleaf. Now hold its power button for 5 to 7 seconds, until the light flashes...');
      const r = await jarvis.connect('nanoleaf'); await refresh(); say(r.error || r.msg);
    } catch { say(`Lost touch with ${His.name}. Press Pair again.`); } finally { b.disabled = false; }
  };
  $('sWakePick').onclick = async () => {
    if (!jarvis.wakePick) return msg('Pick the song on the PC, not the phone.', true);
    const r = await jarvis.wakePick(); if (r.file) { $('sWakeSong').value = r.file; $('sWakeSong').oninput(); await $('sSave').onclick(); }
  };
  $('sMemPick').onclick = async () => {
    if (!jarvis.chooseMemory) return msg('Change the memory folder from the PC, not the phone.', true);
    msg('Pick a folder…'); const r = await jarvis.chooseMemory();
    r.error ? msg(r.error, true) : msg(r.msg || ''); refresh();
  };
  $('sMailConn').onclick = async () => {
    if (!jarvis.mailConnect) return msg('Connect your email on the PC, not from the phone.', true);
    const off = $('sMailConn').textContent === 'Disconnect'; msg(off ? 'Disconnecting...' : 'Signing in to your email...');
    const r = await (off ? jarvis.mailConnect(false) : jarvis.mailConnect($('sMail').value, $('sMailPw').value)); msg(r.error || r.msg, !!r.error); if (!r.error) refresh();
  };
  $('sCalConn').onclick = async () => {
    if (!jarvis.calendarConnect) return msg('Connect the calendar from the PC, not the phone.', true);
    msg('Signing in to iCloud…'); const r = await jarvis.calendarConnect($('sCalMail').value, $('sCalPw').value);
    r.error ? msg(r.error, true) : msg(r.msg); refresh(); agenda();
  };
  return { refresh };
})();

if (location.search.includes('demo')) setTimeout(() => $('setChip').click(), 17000);

if (location.search.includes('private')) document.body.classList.add('private');   // stream/screenshot mode: blur personal panels

jarvis.onNotice(m => add('err', m));

// ---------- quick controls, Twitch live chip, morning briefing ----------
document.querySelectorAll('.qrow button').forEach(b => b.onclick = async () => {
  const [a, v] = b.dataset.q.split(' '); b.disabled = true;
  const r = await jarvis.quick(a, v); b.disabled = false;
  if (r.error) add('err', r.error); else if (a === 'lights') add('err', r.result);
});
jarvis.onTwitch(s => { $('liveChip').hidden = !s.live; $('liveChip').title = s.text; $('liveChip').querySelector('span').textContent = s.live ? 'Live, ' + (/(\d+) viewers/.exec(s.text)?.[1] || 0) + ' viewers' : 'Live'; });
// First launch of the day before noon: Jarvis gives the briefing himself (not in demo/private screenshot modes).
setTimeout(() => {
  if (/demo|private/.test(location.search)) return;
  const today = new Date().toDateString(), h = new Date().getHours();
  let last = ''; try { last = localStorage.getItem('jarvis.briefed') || ''; } catch {}
  if (last === today || h < 5 || h >= 12 || !S.status?.brain.ok) return;
  try { localStorage.setItem('jarvis.briefed', today); } catch {}
  add('user', 'Morning briefing'); jarvis.send('Give me my morning briefing: run the briefing command and summarise it in a few punchy sentences.'); setMode('thinking', 'Briefing');
}, 7000);
