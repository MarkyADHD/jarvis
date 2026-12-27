// A pretend wall, projector and camera. camera(light, scene, w, h) = what the camera sees (RGBA) while the projector shows
// light(u, v) -> [r, g, b] 0-1. Things on the wall: where they are (0-1 of the picture), their colour, how far they stick out.
// Used by tests/wall.test.js in Node and by tests/wall-page.js in a real browser window.
const SCENE = {
  wall: [0.78, 0.75, 0.7], ambient: 0.12, noise: 5, bend: 0.05,
  corners: [[0.12, 0.17], [0.9, 0.1], [0.86, 0.88], [0.15, 0.84]],   // where the picture's corners land on the camera
  things: [
    { name: 'shelf', x: 0.06, y: 0.3, w: 0.24, h: 0.05, rgb: [0.76, 0.73, 0.69], out: 0.05 },   // nearly the colour of the wall
    { name: 'tv', x: 0.55, y: 0.52, w: 0.32, h: 0.33, rgb: [0.03, 0.03, 0.035], out: 0.01 },
    { name: 'poster', x: 0.72, y: 0.08, w: 0.13, h: 0.3, rgb: [0.7, 0.2, 0.16], out: 0 },
    { name: 'clock', x: 0.42, y: 0.1, w: 0.08, h: 0.14, rgb: [0.25, 0.3, 0.4], out: 0.01, round: true },
  ],
};
let seed = +(typeof process !== 'undefined' && process.env.WALL_SEED) || 1; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;   // the same grain every run
function quad(c) {   // unit square -> four corners
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = c, sx = x0 - x1 + x2 - x3, sy = y0 - y1 + y2 - y3, a = x1 - x2, b = x3 - x2, d = y1 - y2, e = y3 - y2, z = a * e - b * d, g = (sx * e - b * sy) / z, h = (a * sy - sx * d) / z;
  return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h, 1];
}
const inv = m => { const [a, b, c, d, e, f, g, h, i] = m, A = e * i - f * h, B = f * g - d * i, C = d * h - e * g; return [A, c * h - b * i, b * f - c * e, B, a * i - c * g, c * d - a * f, C, b * g - a * h, a * e - b * d]; };
const views = new WeakMap();   // where every camera pixel looks never changes, so it is worked out once per scene
function view(s, w, h) {
  const had = views.get(s); if (had && had.w === w && had.h === h) return had;
  const m = inv(quad(s.corners)), n = w * h, g = { w, h, u: new Float32Array(n), v: new Float32Array(n), base: new Float32Array(n * 3), gain: new Float32Array(n) };
  for (let py = 0, i = 0; py < h; py++) for (let px = 0; px < w; px++, i++) {
    let X = (px + 0.5) / w - 0.5, Y = (py + 0.5) / h - 0.5; const r2 = X * X + Y * Y; X = X * (1 + s.bend * r2) + 0.5; Y = Y * (1 + s.bend * r2) + 0.5;
    const z = m[6] * X + m[7] * Y + m[8], u = (m[0] * X + m[1] * Y + m[2]) / z, v = (m[3] * X + m[4] * Y + m[5]) / z;
    let c = s.wall, lu = u, dark = 1;
    for (const t of s.things) {
      const hit = t.round ? Math.hypot((u - t.x - t.w / 2) / t.w, (v - t.y - t.h / 2) / t.h) < 0.5 : u > t.x && u < t.x + t.w && v > t.y && v < t.y + t.h;
      if (hit) { c = t.rgb; lu = u + t.out; dark = 1; break; }
      if (t.out > 0.02 && u > t.x && u < t.x + t.w && v >= t.y + t.h && v < t.y + t.h + t.out * 0.6) dark = 0.45;   // its shadow
    }
    const on = lu >= 0 && lu < 1 && v >= 0 && v < 1; g.u[i] = lu; g.v[i] = v; g.base.set(c, i * 3);
    g.gain[i] = on ? (1 - 0.5 * ((u - 0.4) ** 2 + (v - 0.5) ** 2)) * dark : 0;
  }
  views.set(s, g); return g;
}
function camera(light, s, w, h, out = new Uint8ClampedArray(w * h * 4)) {
  const g = view(s, w, h), dark = [0, 0, 0], expo = Math.min(1.15, 1.25 / (s.ambient + 0.83));   // the camera's automatic exposure
  for (let i = 0; i < w * h; i++) {
    const L = g.gain[i] ? light(g.u[i], g.v[i]) : dark, grain = s.noise ? (rnd() + rnd() - 1) * s.noise * 2 : 0;
    for (let k = 0; k < 3; k++) out[i * 4 + k] = 255 * Math.min(1, expo * g.base[i * 3 + k] * (s.ambient + (0.03 + 0.8 * L[k]) * g.gain[i])) ** 0.8 + grain;
    out[i * 4 + 3] = 255;
  }
  return out;
}
if (typeof module !== 'undefined') module.exports = { SCENE, camera };
