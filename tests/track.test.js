// The Barehands hand tracking (barehands/track.js): which hand is which, a steady cursor, and tilted hands.
const test = require('node:test'), assert = require('node:assert'), Track = require('../barehands/track');
const A = 16 / 9, hand = (x, y = 0.5) => Array.from({ length: 21 }, (_, i) => ({ x, y: y + (i === 0 ? 0.1 : i === 9 ? -0.1 : 0), z: 0 }));

test('a hand keeps its id when the tracker lists the two hands the other way round', () => {
  const t = Track.hands();
  assert.deepEqual(t([hand(.25), hand(.75)], 0, A).ids, [0, 1]);
  assert.deepEqual(t([hand(.75)], 33, A), { ids: [1], gone: [] });              // the left one blurs out for a frame
  assert.deepEqual(t([hand(.75), hand(.27)], 66, A), { ids: [1, 0], gone: [] });   // and comes back listed second
});

test('a lost hand is kept for a moment, then let go; one that leaves the picture goes at once', () => {
  let t = Track.hands(); t([hand(.5)], 0, A);
  assert.deepEqual(t([], 200, A).gone, []); assert.deepEqual(t([], 260, A).gone, [{ id: 0, left: false }]); assert.deepEqual(t([], 300, A).gone, []);
  t = Track.hands(); t([hand(.7)], 0, A); t([hand(.8)], 33, A);
  assert.deepEqual(t([], 66, A).gone, [{ id: 0, left: true }]);
  t = Track.hands(); t([hand(.1)], 0, A);
  assert.deepEqual(t([hand(.9)], 33, A).ids, [1]);   // too far to be the same hand
});

test('the cursor starts on the hand, is steadier than before at rest and closer when moving', () => {
  const run = at => { const s = Track.smooth(); let old, a = 0, b = 0, prev, prevOld; for (let i = 0; i < 90; i++) {
    const [v, truth] = at(i), n = s(v, i * 33.3); old = old === undefined ? v : old + (v - old) * .45;
    if (i > 10) { a += truth === null ? Math.abs(n - prev) : Math.abs(n - truth); b += truth === null ? Math.abs(old - prevOld) : Math.abs(old - truth); } prev = n; prevOld = old; } return a / b; };
  assert.equal(Track.smooth()(.8, 5), .8);
  assert.ok(run(i => [.5 + (i % 2 ? .001 : -.001), null]) < .7);
  assert.ok(run(i => [i * .02, i * .02]) < .4);
});

test('a pinch measures the same however the hand is tilted and whatever shape the camera picture is', () => {
  const flat = Array.from({ length: 21 }, (_, i) => [((i * 7) % 5 - 2) * .04, -((i * 3) % 7) * .05]); flat[0] = [0, 0]; flat[9] = [0, -.25];
  const see = (deg, aspect) => { const r = deg * Math.PI / 180, c = Math.cos(r), s = Math.sin(r); return flat.map(([x, y]) => ({ x: .5 + (x * c - y * s) / aspect, y: .5 + x * s + y * c, z: 0 })); };
  const base = see(0, A), gap = l => Math.hypot(l[4].x - l[8].x, l[4].y - l[8].y);
  for (const deg of [0, 30, -60, 90, 180]) for (const aspect of [A, 4 / 3, 9 / 16]) assert.ok(Math.abs(gap(Track.upright(see(deg, aspect), aspect)) - gap(base)) < 1e-9, `${deg} ${aspect}`);
  Track.upright(base, A).forEach((p, i) => assert.ok(Math.abs(p.x - (base[i].x - .5)) + Math.abs(p.y - (base[i].y - .5)) < 1e-9));   // upright in 16:9: unchanged
});
