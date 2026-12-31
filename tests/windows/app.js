// The whole app on a real Windows desktop: starts Electron, talks to it as the HUD does (jarvis.send), checks the PC really did it.
// node tests/windows/app.js   (JARVIS_APP=<Jarvis.exe> tests an installed copy instead; needs npm install; Claude is not signed in on CI, so only instant commands are checked)
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const { Hands } = require('../../src/main/hands');
const night = new Date().getHours() < 8 || new Date().getHours() >= 20;   // then the app is told it is on the other side of the world, so what waits for daytime can still be checked
const wait = ms => new Promise(r => setTimeout(r, ms)), root = path.join(__dirname, '..', '..');
(async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'japp-'));
  // An ongoing job waiting in the list, and a stand-in Claude that answers it (the real one is not signed in here).
  const stub = path.join(data, 'claude.cmd'); fs.mkdirSync(path.join(data, 'data'));
  fs.writeFileSync(path.join(data, 'out.json'), JSON.stringify({ type: 'result', result: 'Checked the shop.\nNEEDS YOU: a price' }) + '\n'); fs.writeFileSync(stub, '@type "%~dp0out.json"\r\n');
  fs.writeFileSync(path.join(data, 'data', 'jobs.json'), JSON.stringify({ jobs: [{ id: 'j1', name: 'CI shop', when: 'daily 9am', brief: 'Look after "my" shop', may: [], nextAt: '2099-01-01T00:00:00Z' }] }));
  const app = spawn(process.env.JARVIS_APP || require('electron'), [...(process.env.JARVIS_APP ? [] : ['.']), '--remote-debugging-port=9333'], { cwd: root, env: { ...process.env, JARVIS_USER_DATA: data, JARVIS_NO_ELEVENLABS: '1', JARVIS_CLAUDE_BIN: stub, ...(night && { TZ: 'Etc/GMT-12' }) } });
  app.stdout.on('data', d => process.stdout.write(d)); app.stderr.on('data', d => process.stderr.write(d));
  let page; for (let i = 0; i < 60 && !page; i++) { await wait(1000); page = await fetch('http://127.0.0.1:9333/json').then(r => r.json()).then(l => l.find(p => /hud\.html/.test(p.url))).catch(() => null); }
  assert.ok(page, 'the HUD never opened');
  const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, x) => { ws.onopen = r; ws.onerror = x; });
  let n = 0; const wants = new Map(); ws.onmessage = m => { const d = JSON.parse(m.data); wants.get(d.id)?.(d.result); };
  const js = expression => new Promise(r => { wants.set(++n, x => r(x?.result?.value)); ws.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } })); });
  await wait(os.uptime() < 700 ? 50000 : 12000);   // boot sequence, helper and Start menu list; on a freshly started PC the HUD also reloads itself at 15 and 45 s ("boot repaint"), which would lose a reply
  const say = async t => { const t0 = Date.now(), r = await js(`new Promise(r => { let on = true; jarvis.onDone(d => { if (on) { on = false; r(JSON.stringify(d)); } }); jarvis.send(${JSON.stringify(t)}); setTimeout(() => r('"timeout"'), 45000); })`); return { ...JSON.parse(r), ms: Date.now() - t0 }; };
  const eyes = new Hands(); let bad = 0;
  // Nobody has used this copy before: he asks which brain first, though there is a Claude here, and uses it only once told to.
  const set = () => JSON.parse(fs.readFileSync(path.join(data, 'data', 'settings.json'), 'utf8')), modal = () => js(`document.getElementById('brainModal').hidden`);
  const asked = await modal() === false && await js(`document.getElementById('bClaude').textContent`) === 'Use Claude', told = (await say('what do you reckon about cheese')).text, before = set().brain;
  await js(`document.getElementById('bClaude').click()`); await wait(4000);
  const pickOk = asked && /Pick Claude or the free one/.test(told) && !before && set().brain === 'claude' && await modal() === true && await js(`jarvis.status().then(s => s.brain.kind)`) === 'claude';
  if (!pickOk) bad++; console.log(`${pickOk ? 'ok    ' : 'FAILED'} someone new picks his brain first ${JSON.stringify({ asked, told, before, after: set().brain })}`);
  const check = async (t, ok) => { const r = await say(t); await wait(1500); let pass; try { pass = await ok(r); } catch (e) { pass = false; r.why = e.message; } if (!pass) bad++; console.log(`${pass ? 'ok    ' : 'FAILED'} "${t}" done in ${r.ms} ms ${JSON.stringify(r)}`); };
  const wins = () => eyes.ask('windows', '', 30000);
  const acked = r => /sir|boss/.test(r.text) && !r.error;
  await check('Open Notepad and type hello from Jarvis', async r => acked(r) && /notepad/i.test(await wins()));
  await check('Jarvis, scroll down a bit please.', acked);
  await check('Close Notepad', async r => acked(r));
  await check('minimise everything', acked);
  await check('Open Notepad', async r => acked(r) && /notepad/i.test(await wins()));
  await js(`window.told = []; jarvis.onJob(r => told.push(r.text)); 1`);
  await js(`jarvis.jobDo('run', 'j1')`); await wait(6000);
  const job = JSON.parse(await js(`jarvis.jobs().then(v => JSON.stringify(v.jobs[0]))`)), jobOk = job.log[0]?.report === 'Checked the shop.' && job.log[0].needs === 'a price';
  if (!jobOk) bad++; console.log(`${jobOk ? 'ok    ' : 'FAILED'} an ongoing job runs and reports ${JSON.stringify(job)}`);
  // He speaks up about it by himself once he is free (speakup.js looks once a minute; job news waits between 11pm and 8am).
  let up; for (let i = 0; i < 50 && !up; i++) { await wait(2000); if (i % 15 === 0) await eyes.ask('keys', [0x10]).catch(() => {}); up = await js(`told.find(t => /stuck on you, sir: a price/.test(t))`); }
  if (!up) bad++; console.log(`${up ? 'ok    ' : 'FAILED'} he speaks up about a job that is stuck on him ${up || ''}`);
  // A tool he built needs a key: a box opens, he pastes it, and it is kept locked and handed only to that tool.
  const br = require('../../src/main/bridge'), dd = path.join(data, 'data'); let key = '', box;
  try {
    await br.call(dd, 'tool.askkey', ['trello']);
    for (let i = 0; i < 20 && !box; i++) { await wait(500); box = (await (await fetch('http://127.0.0.1:9333/json')).json()).find(p => p.url.startsWith('data:text/html')); }
    const b = new WebSocket(box.webSocketDebuggerUrl); await new Promise(r => { b.onopen = r; }); await wait(500);
    b.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: `document.getElementById('k').value = ' s3cret '; document.querySelector('button').click()` } })); await wait(1500);
    key = await br.call(dd, 'tool.key', ['trello']);
  } catch (e) { key = e.message; }
  const locked = !fs.readFileSync(path.join(dd, 'tools', 'trello.key')).includes('s3cret'), gone = !(await (await fetch('http://127.0.0.1:9333/json')).json()).some(p => p.url.startsWith('data:text/html'));
  const keyOk = key === 's3cret' && locked && gone; if (!keyOk) bad++; console.log(`${keyOk ? 'ok    ' : 'FAILED'} a key pasted into the box is kept locked for that tool ${JSON.stringify({ key, locked, gone })}`);
  // (Windows makes no window bigger than the screen, so on this 1024x768 one the photo is a little smaller than 1280x800.)
  // A preview of a web page he made: he takes a photo of it and it is in the chat, and still there after the reload below.
  const site = path.join(data, 'my site'); fs.mkdirSync(site); fs.writeFileSync(path.join(site, 'index.html'), '<body style="background:#e52e71"><h1>Mugs</h1>');
  const t1 = Date.now(), sent = await br.call(dd, 'show', [site + ' ;; The mug shop'], 60000).catch(e => e.message); await wait(2000);
  const pic = `(async () => { const i = document.querySelector('.pic img'); if (!i) return 'none'; const c = document.createElement('canvas'); c.width = i.naturalWidth; c.height = i.naturalHeight; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return c.width + 'x' + c.height + ' ' + [...g.getImageData(640, 700, 1, 1).data.slice(0, 3)]; })()`;
  const seen = await js(pic), [, r1, g1, b1] = /^1\d{3}x[78]\d\d (\d+),(\d+),(\d+)$/.exec(seen) || [], picOk = Math.abs(r1 - 229) < 12 && Math.abs(g1 - 46) < 12 && Math.abs(b1 - 113) < 12;
  if (!picOk) bad++; console.log(`${picOk ? 'ok    ' : 'FAILED'} a photo of a web page is in the chat (${Date.now() - t1 - 2000} ms) ${sent}: ${seen}`);
  // Ongoing jobs wait for full-screen games: an ordinary desktop must not look like one, a borderless full-screen window must.
  const game = () => eyes.ask('gaming', '', 20000);
  await eyes.ask('focus', 'notepad'); const calm = await game();
  if (calm !== false) bad++; console.log(`${calm === false ? 'ok    ' : 'FAILED'} an ordinary window is not taken for a game`);
  const full = spawn('powershell.exe', ['-NoProfile', '-Command', "Add-Type -AssemblyName System.Windows.Forms; $f = New-Object Windows.Forms.Form; $f.Text = 'FakeGame'; $f.FormBorderStyle = 'None'; $f.StartPosition = 'Manual'; $f.Bounds = [Windows.Forms.Screen]::PrimaryScreen.Bounds; $f.TopMost = $true; $f.ShowDialog()"]);
  for (let i = 0; i < 40 && !/FakeGame/.test(await wins()); i++) await wait(500);
  await eyes.ask('focus', 'FakeGame').catch(() => {}); let on; for (let i = 0; i < 10 && !(on = await game()); i++) await wait(500);
  full.kill(); if (on !== true) bad++; console.log(`${on === true ? 'ok    ' : 'FAILED'} a full-screen window is taken for a game`);
  // The black-screen safety net reloads the HUD: that must not look or sound like Jarvis restarting.
  // Looked at once it has started up again, however slow the PC is; it prints when the start-up screen was gone and what he said.
  await js(`window.old = 1; location.reload(); 1`); const t0 = Date.now(); let ran = false, clear = 0;
  while (!ran && Date.now() - t0 < 15000) { await wait(50); if (!clear && await js(`!window.old && !!document.getElementById('boot')?.classList.contains('gone')`) === true) clear = Date.now() - t0; ran = await js(`!window.old && typeof jarvis === 'object' && window.__booted === true`) === true; }
  const took = Date.now() - t0, show = await js(`window.heard = []; jarvis.onAudio(a => heard.push(a.text)); JSON.stringify({ skipped: back, gone: document.getElementById('boot').classList.contains('gone') })`); await wait(8000);
  const heard = await js('JSON.stringify(heard)'), quiet = ran && show === '{"skipped":true,"gone":true}' && !/welcome back|need a brain/i.test(heard);   // the end of what he was already saying may still come in, on a PC with a voice
  if (!quiet) bad++; console.log(`${quiet ? 'ok    ' : 'FAILED'} a reloaded HUD comes back without the start-up screen or the welcome (gone after ${clear} ms, started after ${took} ms) ${show} said: ${heard}`);
  const kept = await js(`document.querySelectorAll('.pic').length`); if (kept !== 1) bad++; console.log(`${kept === 1 ? 'ok    ' : 'FAILED'} the picture is still in the chat after a reload`);
  eyes.stop(); app.kill(); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
