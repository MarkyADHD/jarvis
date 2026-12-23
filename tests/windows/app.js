// The whole app on a real Windows desktop: starts Electron, talks to it as the HUD does (jarvis.send), checks the PC really did it.
// node tests/windows/app.js   (needs npm install; Claude is not signed in on CI, so only instant commands are checked)
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const { Hands } = require('../../src/main/hands');
const wait = ms => new Promise(r => setTimeout(r, ms)), root = path.join(__dirname, '..', '..');
(async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'japp-'));
  const app = spawn(require('electron'), ['.', '--remote-debugging-port=9333'], { cwd: root, env: { ...process.env, JARVIS_USER_DATA: data, JARVIS_NO_ELEVENLABS: '1' } });
  app.stdout.on('data', d => process.stdout.write(d)); app.stderr.on('data', d => process.stderr.write(d));
  let page; for (let i = 0; i < 60 && !page; i++) { await wait(1000); page = await fetch('http://127.0.0.1:9333/json').then(r => r.json()).then(l => l.find(p => /hud\.html/.test(p.url))).catch(() => null); }
  assert.ok(page, 'the HUD never opened');
  const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, x) => { ws.onopen = r; ws.onerror = x; });
  let n = 0; const wants = new Map(); ws.onmessage = m => { const d = JSON.parse(m.data); wants.get(d.id)?.(d.result); };
  const js = expression => new Promise(r => { wants.set(++n, x => r(x?.result?.value)); ws.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } })); });
  await wait(os.uptime() < 700 ? 50000 : 12000);   // boot sequence, helper and Start menu list; on a freshly started PC the HUD also reloads itself at 15 and 45 s ("boot repaint"), which would lose a reply
  const say = async t => { const t0 = Date.now(), r = await js(`new Promise(r => { let on = true; jarvis.onDone(d => { if (on) { on = false; r(JSON.stringify(d)); } }); jarvis.send(${JSON.stringify(t)}); setTimeout(() => r('"timeout"'), 45000); })`); return { ...JSON.parse(r), ms: Date.now() - t0 }; };
  const eyes = new Hands(); let bad = 0;
  const check = async (t, ok) => { const r = await say(t); await wait(1500); let pass; try { pass = await ok(r); } catch (e) { pass = false; r.why = e.message; } if (!pass) bad++; console.log(`${pass ? 'ok    ' : 'FAILED'} "${t}" done in ${r.ms} ms ${JSON.stringify(r)}`); };
  const wins = () => eyes.ask('windows', '', 30000);
  const acked = r => /sir|boss/.test(r.text) && !r.error;
  await check('Open Notepad and type hello from Jarvis', async r => acked(r) && /notepad/i.test(await wins()));
  await check('Jarvis, scroll down a bit please.', acked);
  await check('Close Notepad', async r => acked(r));
  await check('minimise everything', acked);
  await check('Open Notepad', async r => acked(r) && /notepad/i.test(await wins()));
  eyes.stop(); app.kill(); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
