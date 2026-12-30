// Priority speaker: when other apps are told to go down and come back up (the volumes themselves: tests/windows/duck.js).
const test = require('node:test'), assert = require('node:assert'), { PassThrough } = require('stream'), { EventEmitter } = require('events');
const { Duck } = require('../src/main/duck');
const wait = ms => new Promise(r => setTimeout(r, ms));
const make = level => { const sent = [], procs = []; const d = new Duck('x', () => level, { on: true, quiet: 60, spawn: () => {
  const p = new EventEmitter(); p.stdin = new PassThrough(); p.stdout = new PassThrough(); p.stderr = new PassThrough(); p.stdin.on('data', b => sent.push(...String(b).trim().split('\n'))); procs.push(p); return p; } }); return { d, sent, procs }; };

test('down while he talks, back up after', async () => {
  const { d, sent } = make('little'); d.talking(true); d.talking(true); d.talking(false); d.talking(false); await wait(10);
  assert.deepEqual(sent, ['0.25', '0.25', '1']);
});
test('the HUD dying mid-sentence brings everything back up', async () => {
  const { d, sent } = make('lot'); d.talking(true); await wait(120); assert.deepEqual(sent, ['0.08', '1']);
});
test('off: nothing is started', async () => { const { d, procs } = make('off'); d.talking(true); d.talking(false); assert.equal(procs.length, 0); });
test('the helper dying is replaced, and quitting closes it rather than killing it', async () => {
  const { d, procs } = make('little'); d.talking(true); procs[0].emit('exit', 0); d.talking(true); assert.equal(procs.length, 2);
  d.stop(); assert.ok(procs[1].stdin.writableEnded);
});
