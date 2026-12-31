// Turns the raw hand tracker into steady hands. Pure maths, no page needed: tests/track.test.js.
// Distances are in camera-picture heights, so nothing here depends on the camera or window size.
const Track = (() => {
  const GRACE = 250;   // ms a hand that vanished mid-picture keeps its cursor and whatever it holds

  // Which hand is which. The tracker drops a hand for a frame when it blurs, and may then list the two hands the other way
  // round, so its own numbering can't be trusted: each hand keeps the id of the nearest one last seen.
  // Returns ids (one per hand seen) and gone ({ id, left }: left = it went out of the picture, so a throw still counts).
  function hands() {
    let known = [];   // { id, x, y, vx, vy, t }
    return (list, now, aspect) => {
      const at = list.map(l => ({ x: (l[0].x + l[9].x) / 2 * aspect, y: (l[0].y + l[9].y) / 2 }));
      const ids = [], pairs = [];
      at.forEach((p, i) => known.forEach(k => {
        const d = Math.hypot(p.x - k.x, p.y - k.y);
        if (d < 0.35 + (now - k.t) / 1000 * 1.5) pairs.push({ d, i, k });   // further than a hand can travel = another hand
      }));
      const taken = new Set();
      for (const { i, k } of pairs.sort((a, b) => a.d - b.d)) if (ids[i] === undefined && !taken.has(k)) {
        const dt = Math.max(1, now - k.t) / 1000, p = at[i];
        taken.add(k); ids[i] = k.id;
        Object.assign(k, { vx: (p.x - k.x) / dt, vy: (p.y - k.y) / dt, x: p.x, y: p.y, t: now });
      }
      at.forEach((p, i) => {
        if (ids[i] !== undefined) return;
        let id = 0; while (known.some(k => k.id === id)) id++;
        ids[i] = id; known.push({ id, ...p, vx: 0, vy: 0, t: now });
      });
      const gone = [];
      known = known.filter(k => {
        if (k.t === now) return true;
        const x = (k.x + k.vx * 0.07) / aspect, y = k.y + k.vy * 0.07;   // where it was heading
        const left = x < 0.05 || x > 0.95 || y < 0.05 || y > 0.95;
        if (!left && now - k.t < GRACE) return true;
        gone.push({ id: k.id, left }); return false;
      });
      return { ids, gone };
    };
  }

  // One Euro filter: heavy smoothing while the hand is still (no shake), hardly any while it moves (no lag).
  // MIN up = less smoothing at rest; BETA up = less lag when moving.
  const MIN = 1.5, BETA = 15;
  function smooth() {
    let out, last, speed = 0, t;
    const mix = (hz, dt) => { const r = 2 * Math.PI * hz * dt; return r / (r + 1); };
    return (v, now) => {
      if (out === undefined) { t = now; return out = last = v; }
      const dt = Math.max(1, now - t) / 1000; t = now;
      speed += ((v - last) / dt - speed) * mix(1, dt); last = v;
      return out += (v - out) * mix(MIN + BETA * Math.abs(speed), dt);
    };
  }

  // The same hand turned so its palm points up. The tracker gives x and y as fractions of width and height, which stretches
  // a tilted hand: one thumb-to-finger gap read 0.29 upright and 0.87 sideways, so sideways pinches were missed or let go.
  // Every gesture number in stage.html was fitted to upright hands in a 16:9 picture, so the result is given in that shape.
  function upright(l, aspect) {
    const W = 16 / 9, w = l[0], dx = (l[9].x - w.x) * aspect, dy = l[9].y - w.y, n = Math.hypot(dx, dy);
    if (!n) return l;
    const c = -dy / n, s = dx / n;
    return l.map(p => {
      const x = (p.x - w.x) * aspect, y = p.y - w.y;
      return { x: (x * c + y * s) / W, y: y * c - x * s, z: (p.z || 0) * aspect / W };
    });
  }

  return { hands, smooth, upright };
})();
if (typeof module !== 'undefined') module.exports = Track;
