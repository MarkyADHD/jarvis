// Working out a wall from what a camera sees of it. The projector shows stripes that spell out, in light, which part of the
// picture each spot of the wall is getting (Gray code). From that: which squares of the picture land on plain flat wall,
// which land on things (shelves, frames, a TV), and where there is room. All plain arithmetic: no AI, nothing leaves the PC.
// Used by wall.js in the projector window and by the tests.
const COLS = 64, ROWS = 36, BITS = 6;
const LIT = 14;      // how much brighter (0-255) a spot must get when lit to count as seen; lower it for a weak projector in a bright room
const OFF_COLOUR = 0.17, OFF_PLACE = 0.45;   // how far from plain wall counts as a thing: colour (natural log), and position (squares)

// Every picture to show, in pairs: a pattern, then its opposite.
const PATTERNS = ['x', 'y'].flatMap(axis => Array.from({ length: BITS }, (_, bit) => [{ axis, bit, inv: false }, { axis, bit, inv: true }])).flat();
const lit = (p, col, row) => { const k = p.axis === 'x' ? col : row; return ((((k ^ (k >> 1)) >> p.bit) & 1) === 1) !== p.inv; };

// Solves A x = b (small, dense).
function solve(A, b) {
  const n = b.length, M = A.map((r, i) => [...r, b[i]]);
  for (let i = 0; i < n; i++) {
    let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
    if (Math.abs(M[p][i]) < 1e-12) return null; [M[i], M[p]] = [M[p], M[i]];
    for (let r = 0; r < n; r++) if (r !== i) { const f = M[r][i] / M[i][i]; if (f) for (let c = i; c <= n; c++) M[r][c] -= f * M[i][c]; }
  }
  return M.map((r, i) => r[n] / r[i]);
}
const least = (rows, ys) => { const n = rows[0].length, A = Array.from({ length: n }, () => Array(n).fill(0)), b = Array(n).fill(0);
  rows.forEach((r, k) => { for (let i = 0; i < n; i++) { b[i] += r[i] * ys[k]; for (let j = 0; j < n; j++) A[i][j] += r[i] * r[j]; } }); return solve(A, b); };

// Flat wall: one matrix takes a place in the picture (0-1) to a place on the camera's image (0-1).
const through = (h, x, y) => { const w = h[6] * x + h[7] * y + 1; return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w]; };
function flat(pts) {   // pts: [x, y, X, Y]
  const rows = [], ys = [];
  for (const [x, y, X, Y] of pts) { rows.push([x, y, 1, 0, 0, 0, -x * X, -y * X], [0, 0, 0, x, y, 1, -x * Y, -y * Y]); ys.push(X, Y); }
  return least(rows, ys);
}
// The matrix most of the points agree on, so things sticking out of the wall don't bend it.
function fitFlat(pts, near, rnd = Math.random) {
  let best = [];
  for (let k = 0; k < 400; k++) {
    const h = flat([0, 0, 0, 0].map(() => pts[Math.floor(rnd() * pts.length)])); if (!h) continue;
    const ok = pts.filter(([x, y, X, Y]) => { const [a, b] = through(h, x, y); return Math.hypot(a - X, b - Y) < near; });
    if (ok.length > best.length) best = ok;
  }
  return best.length >= 8 ? flat(best) : null;
}

class Scan {
  constructor(w, h) { this.w = w; this.h = h; const n = w * h; this.x = new Uint8Array(n); this.y = new Uint8Array(n); this.rgb = new Float32Array(n * 3); this.least = new Float32Array(n).fill(1e9); this.n = 0; }
  // One pattern and its opposite, as the camera saw them (RGBA).
  add(p, a, b) {
    const { w, h, rgb } = this, code = this[p.axis], bit = 1 << p.bit; if (p.bit > 1) this.n++;
    for (let i = 0, n = w * h; i < n; i++) {
      const r = a[i * 4] - b[i * 4], g = a[i * 4 + 1] - b[i * 4 + 1], bl = a[i * 4 + 2] - b[i * 4 + 2];
      const d = r + g + bl; if (d > 0) code[i] |= bit; if (Math.abs(d) < this.least[i]) this.least[i] = Math.abs(d);
      // The difference is the projector's light alone: lamps and daylight cancel out. Averaged over the wide stripes, so grain does too.
      if (p.bit > 1) { rgb[i * 3] += Math.abs(r); rgb[i * 3 + 1] += Math.abs(g); rgb[i * 3 + 2] += Math.abs(bl); }
    }
  }
  // -> { items: [{ id, x, y, w, h, cells }], clear: [0|1 per square], cam: matrix, seen: share of the picture the camera can see }
  finish(rnd) {
    const { w, h, n: shots } = this, rgb = this.rgb.map(v => v / shots), N = COLS * ROWS, sum = Array.from({ length: N }, () => [0, 0, 0, 0, 0, 0]);
    for (let py = 0, i = 0; py < h; py++) for (let px = 0; px < w; px++, i++) {
      if (Math.max(rgb[i * 3], rgb[i * 3 + 1], rgb[i * 3 + 2]) < LIT) continue;
      if (this.least[i] < (rgb[i * 3] + rgb[i * 3 + 1] + rgb[i * 3 + 2]) * 0.3) continue;   // on the edge of a stripe, or grain: one of its readings was a coin toss
      let c = this.x[i], r = this.y[i]; for (let s = 1; s < BITS; s <<= 1) { c ^= c >> s; r ^= r >> s; }
      if (c >= COLS || r >= ROWS) continue;
      const q = sum[r * COLS + c]; q[0]++; q[1] += px + 0.5; q[2] += py + 0.5; q[3] += rgb[i * 3]; q[4] += rgb[i * 3 + 1]; q[5] += rgb[i * 3 + 2];
    }
    const sizes = sum.map(q => q[0]).filter(Boolean).sort((a, b) => a - b), usual = sizes[sizes.length >> 1] || 0;
    if (sizes.length < N * 0.15 || usual < 6) throw new Error('the camera can hardly see the projector\'s picture. Point it at the whole picture, closer or square on, and turn the lights down');
    const at = i => [(i % COLS + 0.5) / COLS, (Math.floor(i / COLS) + 0.5) / ROWS];
    const known = i => sum[i][0] >= Math.max(3, usual * 0.3), spot = i => [sum[i][1] / sum[i][0] / w, sum[i][2] / sum[i][0] / h];
    const pts = []; for (let i = 0; i < N; i++) if (known(i)) pts.push([...at(i), ...spot(i)]);
    const cell = Math.sqrt(usual / (w * h)), cam = fitFlat(pts, cell * 0.8, rnd);
    if (!cam) throw new Error('that does not look like one flat wall');
    // Five facts per square: its colour, and how far it is from where a flat wall would put it.
    const facts = Array.from({ length: N }, (_, i) => {
      if (!known(i)) return null; const q = sum[i], [X, Y] = spot(i), [a, b] = through(cam, ...at(i));
      return [...[3, 4, 5].map(k => Math.log(q[k] / q[0] + 4)), (X - a) / cell, (Y - b) / cell * (h / w)];
    });
    const seen = i => { const [a, b] = through(cam, ...at(i)); return a > 0.005 && a < 0.995 && b > 0.005 && b < 0.995; };
    // The wall is the biggest patch with no sudden changes in it.
    const group = new Int32Array(N).fill(-1); let wall = [];
    const next = (i, all) => { const x = i % COLS, y = Math.floor(i / COLS), o = []; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && (all || !dx || !dy) && x + dx >= 0 && x + dx < COLS && y + dy >= 0 && y + dy < ROWS) o.push(i + dy * COLS + dx); return o; };
    const alike = (a, b) => a.every((v, k) => Math.abs(v - b[k]) < (k < 3 ? 0.08 : 0.3));
    for (let i = 0; i < N; i++) {
      if (!facts[i] || group[i] >= 0) continue; const patch = [i]; group[i] = i;
      for (let k = 0; k < patch.length; k++) for (const j of next(patch[k])) if (facts[j] && group[j] < 0 && alike(facts[patch[k]], facts[j])) { group[j] = i; patch.push(j); }
      if (patch.length > wall.length) wall = patch;
    }
    if (wall.length < N * 0.08) throw new Error('I can\'t find enough plain wall. A patterned or very busy wall won\'t work');
    // Light falls off smoothly over a wall and lenses bend a little, so what plain wall looks like is a gentle curve, not one number.
    const curve = i => { const [x, y] = at(i); return [1, x, y, x * x, x * y, y * y]; };
    let off, sure; for (let round = 0; round < 3; round++) {
      const rows = wall.map(curve), fits = [0, 1, 2, 3, 4].map(k => least(rows, wall.map(i => facts[i][k])));
      if (fits.some(f => !f)) throw new Error('I can\'t make out the wall from there');
      const far = facts.map((f, i) => { if (!f) return true; const c = curve(i); return f.map((v, k) => Math.abs(v - fits[k].reduce((t, a, j) => t + a * c[j], 0))); });
      // A dim picture or a grainy camera makes plain wall look uneven too, so what counts as different grows with that.
      const limit = [0, 1, 2, 3, 4].map(k => Math.max(k < 3 ? OFF_COLOUR : OFF_PLACE, 7 * wall.map(i => far[i][k]).sort((a, b) => a - b)[wall.length >> 1]));
      off = far.map(f => f === true || f.some((v, k) => v > limit[k])); sure = far.map(f => f === true || f.some((v, k) => v > limit[k] * 1.6)); wall = off.flatMap((o, i) => o ? [] : [i]);
      if (wall.length < N * 0.08) throw new Error('I can\'t find enough plain wall. A patterned or very busy wall won\'t work');
    }
    const thing = off.map((o, i) => o && seen(i)), done = new Uint8Array(N), items = [];
    for (let i = 0; i < N; i++) {
      if (!thing[i] || done[i]) continue; const cells = [i]; done[i] = 1;
      for (let k = 0; k < cells.length; k++) for (const j of next(cells[k], true)) if (thing[j] && !done[j]) { done[j] = 1; cells.push(j); }
      if (cells.length < 4 || cells.filter(c => sure[c]).length < 3) continue;   // a speck, or a patch that is only just odd
      const xs = cells.map(c => c % COLS), ys = cells.map(c => Math.floor(c / COLS)), x = Math.min(...xs), y = Math.min(...ys);
      const it = { x, y, w: Math.max(...xs) - x + 1, h: Math.max(...ys) - y + 1 }; items.push({ ...it, cells: tidy(it, cells) });
    }
    items.sort((a, b) => a.x + a.w / 2 - b.x - b.w / 2).forEach((it, k) => { it.id = k + 1; });
    // Clear = plain wall with one square of breathing space round everything.
    const taken = new Uint8Array(N); for (const it of items) for (const c of it.cells) { taken[c] = 1; for (const j of next(c, true)) taken[j] = 1; }
    let n = 0; const clear = Array.from({ length: N }, (_, i) => { const s = seen(i); n += s; return s && !taken[i] ? 1 : 0; });
    return { items, clear, cam, seen: n / N };
  }
}

// The roomiest places: a square for the reactor, then boxes for words. Sizes in squares of the picture.
function rooms(clear, boxes = 3) {
  const free = Uint8Array.from(clear, (c, i) => i % COLS && i % COLS < COLS - 1 && i >= COLS && i < COLS * (ROWS - 1) ? c : 0), run = new Uint8Array(COLS * ROWS);
  const best = (maxW, maxH, minW, minH, square) => {
    for (let y = 0; y < ROWS; y++) for (let x = COLS - 1; x >= 0; x--) { const i = y * COLS + x; run[i] = free[i] ? (x < COLS - 1 ? run[i + 1] : 0) + 1 : 0; }
    let top = null, score = 0;
    for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) for (let h = 1, w = maxW; h <= maxH && y + h <= ROWS; h++) {
      w = Math.min(w, run[(y + h - 1) * COLS + x]); if (w < minW) break; if (h < minH) continue;
      const W = square ? Math.min(w, h) : w; if (square && W < h) break;
      // Of two the same size, the one nearer the middle.
      const s = W * h - Math.hypot(x + W / 2 - COLS / 2, y + h / 2 - ROWS / 2) / 100; if (s > score) { score = s; top = { x, y, w: W, h }; }
    }
    if (top) for (let y = Math.max(0, top.y - 1); y < Math.min(ROWS, top.y + top.h + 1); y++) for (let x = Math.max(0, top.x - 1); x < Math.min(COLS, top.x + top.w + 1); x++) free[y * COLS + x] = 0;
    return top;
  };
  const core = best(24, 24, 6, 6, true), out = []; for (let k = 0; k < boxes; k++) { const b = best(24, 12, 9, 4); if (b) out.push(b); }
  return { core, boxes: out };
}

// Squares half on a thing come out either way, which leaves ragged edges. Most things on a wall are square-cornered, so one
// that nearly fills its box is the box; for anything else the nicks are filled in.
function tidy({ x, y, w, h }, cells) {
  if (cells.length >= w * h * 0.8) return Array.from({ length: w * h }, (_, k) => (y + Math.floor(k / w)) * COLS + x + k % w);
  const on = new Set(cells), has = (a, b) => on.has(b * COLS + a);
  for (let k = 0; k < w * h; k++) { const a = x + k % w, b = y + Math.floor(k / w); if (!has(a, b) && ((a > x && a < x + w - 1 && has(a - 1, b) && has(a + 1, b)) || (b > y && b < y + h - 1 && has(a, b - 1) && has(a, b + 1)))) cells.push(b * COLS + a); }
  return cells;
}

// The edge of an item as closed lines, in squares, with the corners taken off.
function outline(cells) {
  const on = new Set(cells), has = (x, y) => x >= 0 && x < COLS && y >= 0 && y < ROWS && on.has(y * COLS + x), from = new Map(), add = (a, b, c, d) => { const k = a + ',' + b; from.set(k, [...(from.get(k) || []), [c, d]]); };
  for (const i of on) { const x = i % COLS, y = Math.floor(i / COLS); if (!has(x, y - 1)) add(x, y, x + 1, y); if (!has(x + 1, y)) add(x + 1, y, x + 1, y + 1); if (!has(x, y + 1)) add(x + 1, y + 1, x, y + 1); if (!has(x - 1, y)) add(x, y + 1, x, y); }
  const loops = [];
  while (from.size) {
    let k = from.keys().next().value; const loop = [];
    while (from.has(k)) { const to = from.get(k), p = to.pop(); if (!to.length) from.delete(k); loop.push(p); k = p.join(); }
    // A stepped edge (something round) is evened out first; straight sides stay straight.
    let l = loop; if (loop.length > 8 && cells.length < 0.8 * (Math.max(...loop.map(p => p[0])) - Math.min(...loop.map(p => p[0]))) * (Math.max(...loop.map(p => p[1])) - Math.min(...loop.map(p => p[1])))) for (let r = 0; r < 2; r++) l = l.map((p, i) => [0, 1].map(k => (l.at(i - 1)[k] + p[k] * 2 + l[(i + 1) % l.length][k]) / 4));
    for (let r = 0; r < 2; r++) l = l.flatMap(([x, y], i) => { const [a, b] = l[(i + 1) % l.length]; return [[x * .75 + a * .25, y * .75 + b * .25], [x * .25 + a * .75, y * .25 + b * .75]]; });
    loops.push(l);
  }
  return loops;
}

// After another look at the wall, things keep the names they had if they are still roughly where they were.
function keepNames(items, old = []) {
  const left = old.filter(o => o.name);
  for (const it of items) {
    const share = o => { const w = Math.min(it.x + it.w, o.x + o.w) - Math.max(it.x, o.x), h = Math.min(it.y + it.h, o.y + o.h) - Math.max(it.y, o.y), both = w > 0 && h > 0 ? w * h : 0; return both / (it.w * it.h + o.w * o.h - both); };
    const o = left.sort((a, b) => share(b) - share(a))[0]; if (o && share(o) > 0.4) { it.name = o.name; left.shift(); }
  }
  return items;
}
if (typeof module !== 'undefined') module.exports = { COLS, ROWS, PATTERNS, lit, Scan, rooms, outline, keepNames, through };
