// Jarvis's face on the reactor, the one from the end of 2026 video. Picked in Settings > Reactor and remembered per
// device like the theme (localStorage, which the voice overlay shares): '' = the J.A.R.V.I.S. name, 'face', 'shades'.
let faceMode = '';
function setFace(v) {
  if (v === undefined) try { v = localStorage.getItem('jarvis.face'); } catch {}
  return faceMode = v === 'face' || v === 'shades' ? v : '';
}
setFace();

// Lip sync: the sound playing right now -> { open 0..1, wide -1 round "oo" .. 1 wide "ee", teeth 0..1 for "s" and "f" }.
// wave: getByteTimeDomainData, freq: getByteFrequencyData, hz: width of one freq bin. mem.peak follows how loud this
// voice is, so a quiet voice (Piper) opens his mouth as far as a loud one (ElevenLabs).
function lipSync(wave, freq, hz, mem) {
  let sum = 0; for (const v of wave) sum += (v - 128) ** 2;
  const rms = Math.sqrt(sum / wave.length), cl = (v, a) => Math.max(a, Math.min(1, v)); mem.peak = Math.max(6, rms, (mem.peak || 0) * 0.996);
  const loud = rms < 1.5 ? 0 : cl((rms / mem.peak - 0.08) / 0.72, 0); if (!loud) return { open: 0, wide: 0, teeth: 0 };
  const band = (a, b) => { let p = 1e-12; for (let i = Math.round(a / hz); i < b / hz && i < freq.length; i++) p += 10 ** (freq[i] / 255 * 7 - 10); return p; };   // bytes are -100..-30 dB
  const lo = band(200, 1000), hi = band(1700, 3500), ss = band(4500, 10000);
  const wide = cl((10 * Math.log10(hi / lo) + 16) / 10, -1), teeth = cl((10 * Math.log10(ss / (lo + hi)) + 8) / 8, 0);
  return { open: teeth > 0.5 ? Math.max(0.14, loud * 0.5) : loud ** 0.8, wide, teeth };
}

// Everything that moves is eased towards a target, so he glances, blinks and talks instead of jumping.
const F = { t: 0, x: 0, y: 0, gx: 0, gy: 0, glance: 0, blink: 1, again: false, open: 0, wide: 0, teeth: 0, browL: 0, browR: 0, tilt: 0, nod: 0, eyes: 1 };
// r: radius of the dark disc he sits on; t: seconds; S: the HUD's state (mode, mouth, px/py = smoothed mouse)
function drawFace(g, r, t, C, S) {
  const dt = Math.min(0.1, Math.max(0, t - F.t)); F.t = t;
  const to = (k, v, rate) => { F[k] += (v - F[k]) * (1 - Math.exp(-dt * rate)); };
  const talking = S.mode === 'speaking', thinking = S.mode === 'thinking', listening = S.mode === 'listening';
  // eyes: a new glance every couple of seconds; up and about while thinking, on the boss while listening
  if (t > F.glance || F.glance > t + 10) {
    const rnd = (a, b) => a + Math.random() * (b - a);
    F.glance = t + (thinking ? rnd(0.5, 1.2) : talking ? rnd(0.9, 2.2) : rnd(1.4, 4));
    const home = !thinking && Math.random() < 0.5;
    F.gx = listening || home ? 0 : rnd(-1.3, 1.3) * (thinking ? 1.4 : 1); F.gy = listening || home ? 0 : thinking ? rnd(-2.2, -1.2) : rnd(-0.6, 0.6);
    if (talking) { F.gx *= 0.5; F.gy *= 0.4; }
  }
  to('x', (listening ? 0 : F.gx) + S.px * 1.6, 14); to('y', (listening ? 0 : F.gy) + S.py * 1.6, 14);
  if (t > F.blink + 0.16 || F.blink > t + 10) { F.again = !F.again && Math.random() < 0.2; F.blink = t + (F.again ? 0.08 : 1.8 + Math.random() * 3.6); }
  const lid = t < F.blink ? 1 : Math.abs((t - F.blink) / 0.08 - 1);
  // mouth: opens fast, closes a touch slower. Only while he is the one talking.
  const m = talking ? S.mouth : { open: 0, wide: 0, teeth: 0 };
  to('open', m.open, m.open > F.open ? 45 : 22); to('wide', m.wide, 20); to('teeth', m.teeth, m.teeth > F.teeth ? 33 : 17);
  // body language: brows and head go with the stress in his voice; he breathes when idle and leans in when listening
  to('browL', listening ? 0.07 : thinking ? 0.03 : F.open * 0.07, 12); to('browR', listening ? 0.02 : thinking ? 0.1 : F.open * 0.1, 12);
  to('nod', talking ? -F.open * 0.05 : listening ? 0.03 : Math.sin(t * 1.5) * 0.018, 10);
  to('tilt', talking ? Math.sin(t * 1.9) * 0.05 : listening ? 0.09 : thinking ? -0.06 : Math.sin(t * 0.6) * 0.025, 5);
  to('eyes', listening ? 1.12 : 1, 10);

  const lx = F.x * r * 0.1, ly = F.y * r * 0.1, white = '#f2fdff';
  g.save(); g.translate(0, F.nod * r); g.rotate(F.tilt);
  g.lineCap = g.lineJoin = 'round'; g.shadowBlur = r * 0.16; g.shadowColor = C.cyan; g.fillStyle = g.strokeStyle = white;
  for (const d of [-1, 1]) {
    const x = d * r * 0.34 + lx, y = -r * 0.14 + ly, w = r * 0.21, h = r * 0.36 * F.eyes * Math.max(0.07, lid);
    if (faceMode !== 'shades') { g.beginPath(); g.roundRect(x - w / 2, y - h / 2, w, h, Math.min(w, h) / 2); g.fill(); }
    g.save(); g.translate(x, y - r * (d > 0 ? 0.38 + F.browR : 0.3 + F.browL)); g.rotate(d > 0 ? -0.3 : 0.05);
    g.lineWidth = r * 0.055; g.beginPath(); g.moveTo(-r * 0.14, 0); g.lineTo(r * 0.14, 0); g.stroke(); g.restore();
  }
  // the mouth is one shape: the smirk is both lips on one line, and the jaw drops from there
  const a = F.open, y0 = r * 0.36 + ly, w = r * (0.24 + 0.09 * F.wide * Math.min(1, a * 3) - 0.05 * a), k = w * (0.33 + 0.67 * Math.min(1, a * 2.5));
  const yl = y0 - r * 0.06 * (1 - a), yr = y0 - r * 0.14 * (1 - a), top = y0 + r * (0.073 * (1 - a) - 0.13 * a), bot = y0 + r * (0.073 * (1 - a) + 0.38 * a);
  g.lineWidth = r * 0.06; g.beginPath(); g.moveTo(lx - w, yl); g.bezierCurveTo(lx - k, top, lx + k, top, lx + w, yr);
  if (a > 0.02) {
    g.bezierCurveTo(lx + k, bot, lx - k, bot, lx - w, yl); g.closePath();
    g.save(); g.shadowBlur = 0; g.fillStyle = '#ff6b8a'; g.fill(); g.clip();
    g.globalAlpha *= F.teeth; g.fillStyle = white; g.fillRect(lx - w, top, w * 2, (bot - top) * 0.42); g.restore();
  }
  g.stroke(); g.shadowBlur = 0;
  if (faceMode === 'shades') {   // pixel sunglasses, on a 24-wide grid
    const u = r * 0.065, px = (x, y, w, h) => g.fillRect(x * u, y * u, w * u + 0.6, h * u + 0.6);
    g.translate(lx - u * 12, ly - r * 0.2 - u * 2); g.fillStyle = '#0b0b12';
    for (const b of [[0, 0, 24, 2], [2, 2, 9, 2], [13, 2, 9, 2], [3, 4, 7, 1.5], [14, 4, 7, 1.5], [4, 5.5, 5, 1], [15, 5.5, 5, 1]]) px(...b);
    g.fillStyle = '#fff';
    for (const k of [3.5, 14.5]) for (let i = 0; i < 4; i++) px(k + i * 1.5, i % 2 ? 2.8 : 1.6, 1.5, 1.2);
  }
  g.restore();
}
if (typeof module !== 'undefined') module.exports = { lipSync, setFace };
