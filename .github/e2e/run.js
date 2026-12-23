// TEMPORARY: drives the real app on a throwaway Windows machine.
const { execFileSync, spawn } = require('child_process'); const fs = require('fs'), path = require('path'), http = require('http');
const [exe, ...args] = process.argv.slice(2), out = 'C:\\out'; fs.mkdirSync(out, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms)); const res = []; const D = path.join(process.env.APPDATA, 'jarvis', 'data');
const pc = (...a) => { try { return execFileSync('node', ['src/tools/pc.js', ...a], { encoding: 'utf8', timeout: 70000, stdio: 'pipe' }).trim(); } catch (e) { return 'ERR ' + String(e.stderr || e.message).trim(); } };
const shot = n => { try { execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -A System.Windows.Forms,System.Drawing;$b=[Windows.Forms.Screen]::PrimaryScreen.Bounds;$i=New-Object Drawing.Bitmap $b.Width,$b.Height;[Drawing.Graphics]::FromImage($i).CopyFromScreen(0,0,0,0,$b.Size);$i.Save('${out}\\${n}.png')`]); } catch (e) { console.log('shot', e.message); } };
const t = async (name, f) => { const t0 = Date.now(); let ok, why = ''; try { const r = await f(); ok = r === true; why = ok ? '' : String(r).slice(0, 500); } catch (e) { ok = false; why = e.message.slice(0, 500); } res.push([ok ? 'PASS' : 'FAIL', name, Date.now() - t0 + 'ms', why].join(' | ')); console.log(res.at(-1)); if (!ok) shot('fail-' + name.replace(/\W+/g, '-')); };
let ws, n = 0; const wait = new Map();
const ev = (x) => new Promise(ok => { const id = ++n; wait.set(id, ok); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: x, awaitPromise: true, returnByValue: true } })); });
const cap = async (name) => { const id = ++n; const p = new Promise(ok => wait.set(id, ok)); ws.send(JSON.stringify({ id, method: 'Page.captureScreenshot', params: { format: 'png' } })); const r = await p; fs.writeFileSync(path.join(out, name + '.png'), Buffer.from(r.result.data, 'base64')); };
(async () => {
  spawn(exe, [...args, '--remote-debugging-port=9222'], { detached: true, stdio: 'ignore' }).unref();
  let page; for (let i = 0; i < 60 && !page; i++) { await sleep(1000); try { page = (await (await fetch('http://127.0.0.1:9222/json')).json()).find(p => /hud\.html/.test(p.url)); } catch {} }
  ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  ws.onmessage = m => { const d = JSON.parse(m.data); if (wait.has(d.id)) { wait.get(d.id)(d); wait.delete(d.id); } };
  await sleep(20000); await cap('hud');
  await t('hud booted', async () => { const r = await ev('JSON.stringify({b:!!window.__booted,f:window.__f})'); return /"b":true/.test(r.result.result.value) || JSON.stringify(r); });
  await t('settings has memory folder', async () => { const r = await ev("jarvis.getSettings().then(s=>s.memoryDir||'none')"); console.log('memory:', r.result.result.value); return /JarvisMemory/.test(r.result.result.value) || JSON.stringify(r); });
  const say = async x => { await ev(`jarvis.send(${JSON.stringify(x)})`); };
  await t('windows', () => { const r = pc('ui', 'windows'); console.log(r); return !r.startsWith('ERR') || r; });
  const file = 'C:\\out\\saved.txt';
  await t('notepad type', () => { const r = pc('ui', 'open notepad ;; type Hello from Jarvis ;; windows'); return /typed into/.test(r) || r; });
  await t('save file', async () => { const r = pc('ui', `key ctrl+s ;; wait 1500 ;; type ${file} ;; key enter ;; wait 1500`); return fs.existsSync(file) && /Hello from Jarvis/.test(fs.readFileSync(file, 'utf8').replace(/\0/g, '')) || r; });
  await t('close notepad', async () => { const r = pc('ui', 'close notepad'); await sleep(1500); return !/notepad/i.test(pc('ui', 'windows')) || r; });
  fs.mkdirSync('C:\\work\\Alpha', { recursive: true }); fs.writeFileSync('C:\\work\\Alpha\\inside.txt', 'x'); spawn('explorer.exe', ['C:\\work']); await sleep(5000);
  await t('click a folder', async () => { const r = pc('ui', 'focus work ;; click Alpha ;; wait 300 ;; key enter ;; wait 2500 ;; read'); return /inside/.test(r) || r; });
  pc('ui', 'close explorer');
  const srv = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(q.url === '/two' ? '<title>Page Two</title><h1>two</h1>' : '<title>Page One</title><a href="/two">Go to two</a><button>Nope</button><div style="height:4000px">x</div>'); }).listen(8099);
  await t('website link', async () => { spawn('cmd', ['/c', 'start', '', 'msedge', '--no-first-run', 'http://127.0.0.1:8099/']); await sleep(9000); const r = pc('ui', 'focus Page One ;; click Go to two ;; wait Page Two ;; windows'); return /Page Two/.test(r) && !r.startsWith('ERR') || r; });
  await t('scroll and keys', () => { const r = pc('ui', 'scroll down 5 ;; key ctrl+t ;; wait 500 ;; key ctrl+w'); return !r.startsWith('ERR') || r; });
  await t('unknown button says so', () => { const r = pc('ui', 'click Flibbertigibbet'); return /nothing called/.test(r) || r; });
  await t('instant lane: open notepad and type', async () => { await say('open notepad and type instant works'); await sleep(6000); const r = pc('ui', 'focus notepad ;; read'); return /instant works/.test(r) || /notepad/i.test(r) && 'opened: ' + r; });
  await t('instant lane: 10x switch', async () => { for (let i = 0; i < 10; i++) { const r = pc('ui', i % 2 ? 'focus notepad' : 'focus edge'); if (r.startsWith('ERR')) return i + r; } return true; });
  await t('update command', () => { const r = pc('update'); console.log(r); return /latest version|Found version|update for me/i.test(r) || r; });
  await cap('hud-after'); shot('desktop');
  console.log('\n' + res.join('\n')); console.log(fs.readFileSync(path.join(D, 'hud-recovery.log'), 'utf8')); fs.writeFileSync(out + '\\results.txt', res.join('\n')); process.exit(0);
})().catch(e => { shot('crash'); console.log('CRASH', e); process.exit(1); });
