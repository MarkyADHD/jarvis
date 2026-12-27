const test = require('node:test'), assert = require('node:assert');
const { COLS, ROWS, PATTERNS, lit, Scan, rooms, outline, keepNames, through } = require('../src/renderer/wallmap');
const { SCENE, camera } = require('./wallsim');
let seed = 1; const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
const look = (scene, w = 640, h = 360) => {
  const s = new Scan(w, h), see = p => camera((u, v) => lit(p, Math.floor(u * COLS), Math.floor(v * ROWS)) ? [1, 1, 1] : [0, 0, 0], scene, w, h);
  for (let i = 0; i < PATTERNS.length; i += 2) s.add(PATTERNS[i], see(PATTERNS[i]), see(PATTERNS[i + 1]));
  return s.finish(rnd);
};
// Found = marked where it is, give or take a square or two (a shelf's shadow, and the side the projector can't reach, count as part of it).
const found = (it, t) => Math.abs(it.x - t.x * COLS) < 2.5 && Math.abs(it.y - t.y * ROWS) < 2.5 && Math.abs(it.x + it.w - (t.x + t.w + t.out) * COLS) < 2.5 && Math.abs(it.y + it.h - (t.y + t.h) * ROWS) < 3.5;
const inside = (b, t) => b.x / COLS < t.x + t.w && (b.x + b.w) / COLS > t.x && b.y / ROWS < t.y + t.h && (b.y + b.h) / ROWS > t.y;
const good = (map, scene) => {
  for (const t of scene.things) assert.ok(map.items.some(it => found(it, t)), `${t.name} not found: ${JSON.stringify(map.items.map(({ cells, ...i }) => i))}`);
  assert.equal(map.items.length, scene.things.length, 'nothing made up: ' + JSON.stringify(map.items.map(({ cells, ...i }) => i)));
  const r = rooms(map.clear); assert.ok(r.core, 'room for the reactor'); assert.ok(r.boxes.length >= 2, 'room for words');
  for (const b of [r.core, ...r.boxes]) for (const t of scene.things) assert.ok(!inside(b, t), `drew over the ${t.name}`);
};

test('finds everything on a wall seen at an angle, and draws on none of it', () => { const m = look(SCENE, 960, 540); assert.ok(m.seen > 0.99); good(m, SCENE); });
test('still works with the lights on, a grainy camera, and a coloured wall', () => {
  good(look({ ...SCENE, ambient: 0.5, noise: 9 }), SCENE);
  good(look({ ...SCENE, wall: [0.35, 0.45, 0.6] }), SCENE);
});
test('an empty wall has nothing on it', () => { const m = look({ ...SCENE, things: [] }); assert.equal(m.items.length, 0); assert.ok(rooms(m.clear).core.w >= 20); });
test('a camera that sees part of the picture only uses that part', () => {
  const m = look({ ...SCENE, corners: [[-0.35, 0.1], [0.9, 0.12], [0.88, 0.88], [-0.3, 0.9]] });
  assert.ok(m.seen < 0.85); const r = rooms(m.clear); for (const b of [r.core, ...r.boxes]) assert.ok(through(m.cam, b.x / COLS, b.y / ROWS)[0] > -0.02);
});
test('says so when the camera cannot see the picture', () => { assert.throws(() => look({ ...SCENE, corners: [[2, 2], [3, 2], [3, 3], [2, 3]] }), /hardly see/); });
test('names stay with things that have not moved', () => {
  const now = keepNames([{ x: 10, y: 5, w: 8, h: 6 }, { x: 40, y: 20, w: 5, h: 5 }], [{ x: 11, y: 5, w: 8, h: 6, name: 'guitar' }, { x: 1, y: 30, w: 5, h: 5, name: 'plant' }]);
  assert.deepEqual(now.map(i => i.name), ['guitar', undefined]);
});
test('an outline goes all the way round, holes too', () => {
  const ring = []; for (let y = 1; y < 6; y++) for (let x = 1; x < 6; x++) if (x !== 3 || y !== 3) ring.push(y * COLS + x);
  assert.equal(outline(ring).length, 2);
});
test('which screen is the projector', () => {
  const Module = require('module'), load = Module._load; Module._load = (n, ...a) => n === 'electron' ? {} : load(n, ...a);
  const { pick, names } = require('../src/main/projector'); Module._load = load;
  const all = [{ id: 1, label: 'DELL' }, { id: 2, label: 'AOC 27' }, { id: 3, label: 'EPSON PJ' }];
  assert.equal(pick(all, 1).id, 3); assert.equal(pick(all.slice(0, 2), 1), null, 'a second monitor is not taken for one');
  assert.equal(pick(all.slice(0, 2), 1, { fresh: [2] }).id, 2); assert.equal(pick(all, 1, { saved: { id: 2, label: 'AOC 27' } }).id, 2); assert.equal(pick(all, 1, { asked: '1' }).id, 2); assert.equal(pick(all, 1, { asked: 'aoc' }).id, 2);
  assert.deepEqual(names('1 the guitar ;; 2: clock'), [[1, 'guitar'], [2, 'clock']]); assert.throws(() => names('guitar'));
});
