// Jarvis on a pretend wall, in the real app: opens the projector window (on the only screen there is), gives it a pretend
// room with two cameras (tests/wallsim.js), and checks he finds the right camera, scans, draws round things and points.
// node tests/windows/wall.js [folder for pictures]   (needs npm install; on Linux run it under xvfb-run)
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const br = require('../../src/main/bridge'), { SCENE, camera } = require('../wallsim'), { COLS, ROWS, rooms } = require('../../src/renderer/wallmap');
const wait = ms => new Promise(r => setTimeout(r, ms)), root = path.join(__dirname, '..', '..'), pics = process.argv[2];
(async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'jwall-')), dd = path.join(data, 'data'); fs.mkdirSync(dd);
  const app = spawn(require('electron'), ['.', '--remote-debugging-port=9334', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])], { cwd: root, env: { ...process.env, JARVIS_USER_DATA: data, JARVIS_NO_ELEVENLABS: '1', JARVIS_WALL_ANY: '1' } });
  if (process.env.SHOW) { app.stdout.pipe(process.stdout); app.stderr.pipe(process.stderr); }
  const pages = () => fetch('http://127.0.0.1:9334/json').then(r => r.json()).catch(() => []);
  for (let i = 0; i < 60 && !(await pages()).some(p => /hud\.html/.test(p.url)); i++) await wait(500);
  await wait(9000);
  let bad = 0; const ask = (s, ms = 90000) => br.call(dd, 'projector', [s], ms).catch(e => 'ERROR ' + e.message);
  const check = (what, ok, got) => { if (!ok) bad++; console.log(`${ok ? 'ok    ' : 'FAILED'} ${what}  ${String(got).slice(0, 400)}`); };
  let r = await ask('on'); check('with no camera he says so', /ERROR .*camera/.test(r), r);
  const page = (await pages()).find(p => /wall\.html/.test(p.url)); if (!page) throw new Error('the projector window never opened');
  const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise(ok => { ws.onopen = ok; });
  let n = 0; const wants = new Map(); ws.onmessage = m => { const d = JSON.parse(m.data); if (d.method === 'Runtime.exceptionThrown') { bad++; console.log('FAILED page error', d.params.exceptionDetails.exception?.description); } wants.get(d.id)?.(d.result); };
  const cdp = (method, params = {}) => new Promise(ok => { wants.set(++n, ok); ws.send(JSON.stringify({ id: n, method, params })); }), js = e => cdp('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }).then(x => x.result?.value);
  await cdp('Runtime.enable');
  await js(`{ ${fs.readFileSync(path.join(__dirname, '..', 'wallsim.js'), 'utf8')}
    const make = id => { const c = document.createElement('canvas'); c.width = 640; c.height = 360; const g = c.getContext('2d'), im = g.createImageData(640, 360);
      const draw = () => { const q = document.getElementById('stripes'), d = !q.hidden && q.width === ${COLS} ? q.getContext('2d').getImageData(0, 0, ${COLS}, ${ROWS}).data : null;
        if (id === 'desk') { g.fillStyle = '#654'; return g.fillRect(0, 0, 640, 360 - Date.now() % 2); }
        camera((u, v) => { const k = d ? d[(Math.min(${ROWS - 1}, Math.floor(v * ${ROWS})) * ${COLS} + Math.min(${COLS - 1}, Math.floor(u * ${COLS}))) * 4] / 255 : 0; return [k, k, k]; }, SCENE, 640, 360, im.data); g.putImageData(im, 0, 0); };
      draw(); const t = setInterval(draw, 60), s = c.captureStream(), tr = s.getVideoTracks()[0], stop = tr.stop.bind(tr); tr.stop = () => { clearInterval(t); window.off = (window.off || 0) + 1; stop(); }; tr.getSettings = () => ({ deviceId: id }); window.opened = (window.opened || 0) + 1; return s; };
    navigator.mediaDevices.enumerateDevices = async () => ['desk', 'wall'].map(deviceId => ({ kind: 'videoinput', deviceId }));
    navigator.mediaDevices.getUserMedia = async o => make(o.video.deviceId?.exact || 'desk'); } 1`);
  const t0 = Date.now(); r = await ask('scan'); check(`scans the wall and finds 4 things (${Date.now() - t0} ms)`, /round 4 things/.test(r), r);
  check('the camera is switched off afterwards', await js('opened === off'), await js('opened + " opened, " + off + " closed"'));
  r = await ask('look'); check('takes a numbered picture', /jarvis_camera\.jpg/.test(r), r);
  const pic = path.join(root, 'temp_screenshots', 'jarvis_camera.jpg'); if (pics && fs.existsSync(pic)) fs.copyFileSync(pic, path.join(pics, 'numbered.jpg'));
  r = await ask('name 1 shelf ;; 2 the clock ;; 3 TV ;; 4 poster'); check('learns their names', /1 shelf, 2 clock, 3 TV, 4 poster/.test(r), r);
  r = await ask('scan'); check('keeps the names after another scan', /1 shelf, 2 clock, 3 TV, 4 poster/.test(r) && !/unnamed/.test(r.split('. To')[0]), r);
  await js(`say('Evening, sir. The wall suits me.'); 1`); await wait(1500);
  const shoot = async name => {
    const png = Buffer.from((await cdp('Page.captureScreenshot', { format: 'png' })).data, 'base64'), sharp = require('sharp'), { data: d, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    if (pics) { fs.writeFileSync(path.join(pics, name + '-projected.png'), png); const w = 1920, h = 1080, at = (u, v) => { const k = (Math.floor(v * info.height) * info.width + Math.floor(u * info.width)) * 3; return [0, 1, 2].map(c => (d[k + c] / 255) ** 1.3 * 1.25); };
      await sharp(Buffer.from(camera(at, { ...SCENE, ambient: 0.16, noise: 1.5 }, w, h)), { raw: { width: w, height: h, channels: 4 } }).removeAlpha().jpeg({ quality: 88 }).toFile(path.join(pics, name + '.jpg')); }
    return (u, v) => { const k = (Math.floor(v * info.height) * info.width + Math.floor(u * info.width)) * 3; return d[k] + d[k + 1] + d[k + 2]; };
  };
  let at = await shoot('wall'); const dark = SCENE.things.every(t => { for (let a = .15; a < .9; a += .07) for (let b = .2; b < .85; b += .1) if (at(t.x + t.w * a, t.y + t.h * b) > 30 && !(t.round && Math.hypot(a - .5, b - .5) > .35)) return false; return true; });
  check('no light lands on the things', dark, dark);
  const m = JSON.parse(fs.readFileSync(path.join(dd, 'projector.json'), 'utf8')).map, c = rooms(m.clear).core; glowing = f => { let n = 0; for (let k = 0; k < 1600; k++) n += f((c.x + (k % 40 + .5) / 40 * c.w) / COLS, (c.y + (Math.floor(k / 40) + .5) / 40 * c.h) / ROWS) > 60; return Math.round(n / 16); };   // an even grid: random spots gave 98 to 113 of 400 for the same picture
  const glow = glowing(at); check('the reactor is lit where there is room for it', glow > 15, glow + '% of it');
  r = await ask('point the clock'); await wait(600); await shoot('pointing'); check('points at something by name', /pointing at clock/.test(r) && await js('pointing?.id === 2'), r);
  r = await ask('point piano'); check('says so when it is not there', /nothing on the wall called "piano"/.test(r), r);
  r = await ask('off'); await wait(500); check('off closes the window', !(await pages()).some(p => /wall\.html/.test(p.url)), r);
  r = await ask('on'); check('on again goes straight back up without the camera', /laid out as before/.test(r), r);
  app.kill(); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
