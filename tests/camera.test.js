const test = require('node:test'), assert = require('node:assert');
const { camAsk } = require('../src/renderer/camera.js');

test('camera commands are recognised however he puts them, and what follows is kept', () => {
  for (const [said, turn, rest = ''] of [
    ['Camera on.', 'on'], ['Jarvis, turn on the camera please', 'on'], ['can you turn the camera on', 'on'], ['camera mode', 'on'], ['Open your eyes', 'on'], ['switch on my webcam', 'on'],
    ['turn on the camera and tell me what this is', 'on', 'tell me what this is'], ["Camera on, what's this?", 'on', "what's this?"],
    ['Camera off', 'off'], ['turn the camera off', 'off'], ['close your eyes', 'off'], ['stop the camera and play some music', 'off', 'play some music'],
    ['switch camera', 'flip'], ['turn the camera around', 'flip'], ['use the front camera', 'flip'],
  ]) assert.deepEqual(camAsk(said), { turn, rest }, said);
  for (const said of ['open the camera app', 'what camera should I buy', 'camera settings are wrong in OBS', 'switch camera scenes in OBS']) assert.ok(!camAsk(said).turn, said);
});

test('a picture goes along only when he is showing something', () => {
  for (const said of ["what's this?", 'can you read this label', 'does this look right?', 'what am I holding', 'can you see me', 'how many fingers am I holding up', 'what colour is my shirt', 'what is that', 'how about now?']) assert.ok(camAsk(said).look, said);
  for (const said of ['pause', 'volume 40', "that's funny", 'play some music', "what's on my screen", "what's this song", 'remind me at 7', 'any news this morning', 'how are you']) assert.ok(!camAsk(said).look, said);
});

test('ongoing jobs can never use the camera', () => {
  const r = require('node:child_process').spawnSync(process.execPath, [require.resolve('../src/tools/pc.js'), 'camera', 'on'], { env: { ...process.env, JARVIS_JOB: 'x' }, encoding: 'utf8' });
  assert.equal(r.status, 1); assert.match(r.stderr, /never use the camera/);
});
