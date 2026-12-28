// The Barehands tab in the real app, with a pretend camera: opens by command, the board loads and shows his reactor, follows
// his mood and theme, takes a card, and closing it stops the server. Needs the internet (the hand tracker).
// node tests/windows/board.js [folder for pictures]   (on Linux run it under xvfb-run; JARVIS_APP=<Jarvis.exe> tests an installed copy)
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const br = require('../../src/main/bridge'), root = path.join(__dirname, '..', '..'), pics = process.argv[2], wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'jboard-')), dd = path.join(data, 'data'); fs.mkdirSync(dd);
  fs.writeFileSync(path.join(dd, 'settings.json'), JSON.stringify({ brain: 'local', localUrl: 'http://127.0.0.1:9/v1', localModel: 'none' }));   // no Claude needed
  const [w, h] = (process.env.SIZE || '1600x900').split('x');
  const app = spawn(process.env.JARVIS_APP || require('electron'), [...(process.env.JARVIS_APP ? [] : ['.']), '--remote-debugging-port=9336', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', ...(process.platform === 'linux' ? ['--no-sandbox'] : [])],
    { cwd: root, env: { ...process.env, JARVIS_USER_DATA: data, JARVIS_NO_ELEVENLABS: '1', JARVIS_CLAUDE_BIN: path.join(data, 'no-claude-here') } });
  app.stderr.on('data', d => /\[renderer\]/.test(d) && process.stderr.write(d));
  const pages = () => fetch('http://127.0.0.1:9336/json').then(r => r.json()).catch(() => []);
  const attach = async (re, tries = 60) => {
    let p; for (let i = 0; i < tries && !p; i++) { p = (await pages()).find(x => re.test(x.url)); if (!p) await wait(500); } if (!p) throw new Error('never opened: ' + re);
    const ws = new WebSocket(p.webSocketDebuggerUrl); await new Promise(ok => { ws.onopen = ok; });
    let n = 0; const wants = new Map(); ws.onmessage = m => { const d = JSON.parse(m.data); wants.get(d.id)?.(d.result); };
    const cdp = (method, params = {}) => new Promise(ok => { wants.set(++n, ok); ws.send(JSON.stringify({ id: n, method, params })); });
    return { cdp, js: e => cdp('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }).then(x => x?.result?.value) };
  };
  let bad = 0; const check = (what, ok, got = '') => { if (!ok) bad++; console.log(`${ok ? 'ok    ' : 'FAILED'} ${what}  ${String(got).slice(0, 300)}`); };
  const until = async (f, s = 20) => { for (let i = 0; i < s * 4; i++) { if (await f()) return true; await wait(250); } return false; };
  const up = () => fetch('http://127.0.0.1:8794/config').then(r => r.ok, () => false), mine = !(await up());   // already running = a stand-in, left alone
  const hud = await attach(/hud\.html/); await wait(os.uptime() < 700 ? 50000 : 9000);   // on a fresh PC the HUD reloads itself at 15 and 45 s
  await hud.cdp('Emulation.setDeviceMetricsOverride', { width: +w, height: +h, deviceScaleFactor: 1, mobile: false }); await hud.js(`document.getElementById('brainModal').hidden = true; 1`);
  const shot = async name => { if (pics) fs.writeFileSync(path.join(pics, name + '.png'), Buffer.from((await hud.cdp('Page.captureScreenshot', { format: 'png' })).data, 'base64')); };
  await shot('0-hud');
  check('the top row fits', await hud.js(`document.getElementById('top').scrollWidth <= document.getElementById('top').clientWidth + 1`));
  const r = await br.call(dd, 'hands.open', [], 40000).catch(e => 'ERROR ' + e.message); check('"open the board" opens it', /Barehands tab/.test(r), r);
  check('the tab shows it', await until(() => hud.js(`Board.active() && !document.getElementById('board').hidden`)));
  const board = await attach(/8794\/stage\.html/);
  check('the hand tracker loads and his reactor appears', await until(() => board.js(`!document.getElementById('boot') && !!document.querySelector('.ringcard canvas')`), 90), await board.js(`document.getElementById('boot')?.innerText`));
  check('the camera is running in it', await board.js(`document.getElementById('cam').videoWidth > 0`));
  const px = async () => await board.js(`(() => { const c = document.querySelector('.ringcard canvas'), d = c.getContext('2d').getImageData(c.width / 2, c.height * .5 - c.height * .335, 1, 1).data; return [...d].join(); })()`) || '';
  check('the reactor is drawn', await until(async () => +(await px()).split(',')[3] > 100), await px());   // the tracker's first frame can be slow
  await hud.js(`document.documentElement.classList.add('vice'); 1`);   // no graphics card on the test PC: the page can lag, so these wait for it
  check('it follows the theme', await until(() => board.js(`document.documentElement.classList.contains('vice')`))); await shot('1-vice'); await hud.js(`document.documentElement.classList.remove('vice'); 1`);
  await fetch('http://127.0.0.1:8794/cmd', { method: 'POST', body: JSON.stringify({ a: 'add_card', title: 'Shopping', body: 'Milk, bread, a second arc reactor' }) });
  check('he can put a card up', await until(() => board.js(`[...document.querySelectorAll('.card h3')].some(h => h.textContent === 'Shopping')`)));
  await hud.js(`add('jarvis', 'Board is up, sir. Try not to throw anything at me.'); 1`); await wait(600); await shot('2-card');
  await br.call(dd, 'hands.close', []); check('closing it takes it down', await until(() => hud.js(`!Board.active() && document.getElementById('board').hidden`)));
  check('his reactor is back on the HUD', await until(() => hud.js(`(() => { const c = document.getElementById('reactor'); return c.width > 0 && c.getContext('2d').getImageData(c.width >> 1, c.height >> 1, 1, 1).data[3] > 0; })()`)));
  if (mine) check('and stops its server', await until(async () => !(await up()), 6));
  await hud.js(`document.getElementById('boardChip').click(); 1`); check('the button opens it again', await until(() => hud.js(`Board.active()`), 30));
  if (process.env.STAY) return console.log('staying up');
  await hud.js(`document.getElementById('boardChip').click(); 1`); await wait(500);
  app.kill(); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
