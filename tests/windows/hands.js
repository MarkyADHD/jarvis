// Drives real windows on a real Windows desktop (CI runs it on GitHub's Windows machine): node tests/windows/hands.js
// Moves the mouse and types, so don't run it on a PC someone is using. Checks what happened, not just that nothing threw.
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const { Hands } = require('../../src/main/hands');
const wait = ms => new Promise(r => setTimeout(r, ms));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jhands-')), log = path.join(dir, 'log.txt'); fs.writeFileSync(log, '');
const notes = () => fs.readFileSync(log, 'utf8');
const sees = async (s, ms = 2500) => { for (const t = Date.now(); Date.now() - t < ms; await wait(15)) if (notes().includes(s)) return; throw new Error(`never saw "${s.trim()}", last: ${notes().trim().split('\n').slice(-3).join(' | ')}`); };
const rows = []; let failed = 0;
async function run(name, n, f, before = () => {}) {
  const ms = [], bad = [];
  for (let i = 0; i < n; i++) { await before(i); const t = performance.now(); try { await f(i); ms.push(performance.now() - t); } catch (e) { bad.push(e.message); } }
  ms.sort((a, b) => a - b); failed += bad.length;
  const line = `${name.padEnd(52)} ${n - bad.length}/${n}   middle ${Math.round(ms[ms.length >> 1] ?? 0)} ms, worst ${Math.round(ms.at(-1) ?? 0)} ms`; rows.push(line); console.log(line);
  for (const b of new Set(bad)) console.log('    FAILED: ' + b.slice(-300));
}
(async () => {
  const h = new Hands(async (a, b) => `${a} ${b}`), t0 = Date.now(); h.start();
  await h.ask('windows', '', 60000); console.log('helper ready in', Date.now() - t0, 'ms'); await h.refresh(); console.log('apps:', h.apps.length);
  const target = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'target.ps1'), '-Log', log], { windowsHide: false });
  await sees('shown', 30000); const clear = async () => { for (let i = 0; ; i++) try { return fs.writeFileSync(log, ''); } catch (e) { if (i > 50) throw e; await wait(20); } };
  const T = 'JarvisTarget';
  await h.ask('focus', T);

  await run('list windows', 20, async () => assert.match(await h.ask('windows'), /JarvisTarget/));
  await run('click a button by name', 20, async () => { await h.step('click Apply'); await sees('button Apply'); }, clear);
  await run('tick a box', 10, async () => { await h.step('click Loud mode'); await sees('check '); }, clear);
  await run('click a text box, select it all, type over it', 20, async i => { await h.steps(`click Message ;; key end ;; key shift+home ;; type Hello there, Mark £${i} é`); await sees(`text Hello there, Mark £${i} é\n`); }, clear);
  await run('ctrl key combos arrive', 10, async () => { await h.step('key ctrl+shift+k'); await sees('keys K, Shift, Control'); }, clear);
  await run('open a menu and pick from it', 10, async () => { await h.steps('click File ;; wait Export ;; click Export'); await sees('menu Export'); }, clear);
  await run('answer a pop-up question', 10, async () => { await h.steps('click Ask ;; wait Yes ;; click Yes'); await sees('dialog Yes'); }, async () => { await wait(200); await clear(); });
  await run('scroll', 10, async () => { await h.step('scroll down'); }, clear);
  await run('unclear name is refused, not guessed', 5, async () => { await assert.rejects(h.step('click Track'), /several things match/); await wait(100); assert.ok(!notes().includes('Track')); }, clear);
  await run('missing button is reported', 5, () => assert.rejects(h.step('click Teleport'), /nothing called "Teleport"/));
  await run('reading a window hides passwords', 5, async () => { const r = await h.step('read'); assert.match(r, /Button: Apply/); assert.match(r, /password box/); assert.doesNotMatch(r, /hunter2/); });

  // Real programs: Notepad (type, save through the Save As box, close) and File Explorer (open a folder by clicking it).
  await run('Notepad: open, type, save, close', 5, async i => {
    const f = path.join(dir, `note${i}.txt`);
    await h.steps(`open notepad ;; type Saved by Jarvis ${i} ;; key ctrl+s ;; wait Save as ;; wait 400 ;; type ${f} ;; key enter`);
    for (let k = 0; k < 50 && !fs.existsSync(f); k++) await wait(100);
    assert.equal(fs.readFileSync(f, 'utf8').trim(), `Saved by Jarvis ${i}`); await h.step('close notepad'); await wait(400);
  });
  const long = 'Version 3.4.0, not 444.0: 1.1.2 aa bb  11223344 "well..." £5 é\n'.repeat(16);   // about 1,000 characters
  await run('Notepad: 1,000 characters arrive exactly as sent', 3, async i => {
    const f = path.join(dir, `long${i}.txt`); await h.step('open notepad', true); const t = Date.now(); await h.step('type ' + long); console.log(`    ${long.length} characters typed in ${Date.now() - t} ms`);
    await h.steps(`key ctrl+s ;; wait Save as ;; wait 400 ;; type ${f} ;; key enter`);
    for (let k = 0; k < 50 && !fs.existsSync(f); k++) await wait(100); await wait(200);
    assert.equal(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '').replace(/\r/g, ''), long); await h.step('close notepad'); await wait(400);
  });
  const he = new Hands(); he.start(); await he.ask('windows', '', 60000);   // stands in for him switching windows himself
  await run('typing stops when another window comes to the front', 3, async () => {
    const p = h.step('type ' + 'x'.repeat(600)); p.catch(() => {}); await wait(700); await he.ask('focus', path.basename(dir));
    await assert.rejects(p, /another window came to the front/); await h.step('close explorer'); await wait(700);
  }, async () => { spawn('explorer.exe', [dir]); await h.step('wait ' + path.basename(dir)); await wait(700); await h.step('focus ' + T); await h.steps('click Message ;; key ctrl+a'); await clear(); });
  he.stop();
  for (const [key, what] of [[0x77, 'an invisible speck of a window'], [0x78, 'an empty untitled panel']]) await run(`click and read with ${what} in front`, 5, async () => { assert.match(await h.step('read'), /Button: Apply/); await h.step('click Apply'); await sees('button Apply'); },
    async () => { await h.ask('focus', T); await clear(); await h.ask('combo', [key]); await sees('ghost '); await wait(600); });
  await run('switch windows while the Start menu is open', 10, async () => { await h.step('focus ' + T); assert.match((await h.step('read')).split('\n')[0], /JarvisTarget/); await h.step('click Apply'); await sees('button Apply'); },
    async i => { await wait(700); await h.ask('focus', T); await clear(); await wait(700); await h.ask('combo', [0x5B]); await wait(1200); if (i < 2) console.log('    in front with Start open:', await h.ask('infront')); });
  fs.mkdirSync(path.join(dir, 'Holiday pics'));
  await run('File Explorer: open a folder by name, close', 15, async () => {
    spawn('explorer.exe', [dir], { detached: true }).unref();
    await h.steps(`wait ${path.basename(dir)} ;; focus ${path.basename(dir)} ;; click Holiday pics ;; wait 700`);
    assert.match(await h.ask('windows'), /Holiday pics/); await h.step('close'); await wait(500);
  });
  // The browser he'd use: click a link on a page, open and close a tab.
  const page = path.join(dir, 'page.html'); fs.writeFileSync(page, '<title>Start page</title><h1>Hi</h1><a href="next.html">Read the news</a>'); fs.writeFileSync(path.join(dir, 'next.html'), '<title>News page</title>news');
  const edge = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(fs.existsSync);
  if (edge) await run('Edge: click a link, new tab, close tab', 5, async i => {
    spawn(edge, ['--no-first-run', '--no-default-browser-check', '--user-data-dir=' + path.join(dir, 'edge'), '--new-window', 'file:///' + page.replace(/\\/g, '/')], { detached: true, stdio: 'ignore' }).unref();
    await h.steps('wait Start page ;; focus Start page ;; wait Read the news ;; click Read the news ;; wait News page ;; key ctrl+t ;; wait 600 ;; key ctrl+w ;; wait News page');
    await h.step('close edge'); await wait(800);
  });
  // The taskbar in front, as after he clicks it: his app is the one behind. Before the pop-up test: its Explorer windows can still be opening many seconds later, over his app.
  await run('click works with the taskbar in front', 5, async () => { await h.step('click Apply'); await sees('button Apply'); }, async () => { await clear(); await h.ask('focus', T);
    require('child_process').execFileSync('powershell.exe', ['-NoProfile', '-Command', `Add-Type -Name T -Namespace W -MemberDefinition '[DllImport("user32.dll")]public static extern IntPtr FindWindow(string c,string t);[DllImport("user32.dll")]public static extern bool SetForegroundWindow(IntPtr h);[DllImport("user32.dll")]public static extern void keybd_event(byte v,byte s,int f,int e);'; [W.T]::keybd_event(0xE8,0,0,0);[W.T]::keybd_event(0xE8,0,2,0);[void][W.T]::SetForegroundWindow([W.T]::FindWindow('Shell_TrayWnd',$null))`]); });
  await run('switch back while another window pops up', 40, async i => { await h.step('focus ' + T); assert.match((await h.step('read')).split('\n')[0], /JarvisTarget/); }, async i => { spawn('explorer.exe', [dir]); await wait([900, 300, 500, 700][i % 4]); });   // uneven gaps, so the pop-up lands at awkward moments
  // An app that only paints its buttons, like Spotify or a game: by the word on it, by a spot on its picture, and by key position.
  const hidden = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'hidden.ps1'), '-Log', log]); await sees('hidden shown', 30000);
  const H = async () => { await h.step('focus HiddenButtons'); await clear(); }; h.pic = path.join(dir, 'pic', 'look.png');
  await run('app that hides its buttons: click by the word on it', 10, async () => { await h.steps('click Play ;; click Next song'); await sees('hit Play!'); await sees('hit Next song!'); }, H);
  await run('app that hides its buttons: words can be read', 5, async () => assert.match(await h.step('read'), /Words on screen[^]*Your Library/), H);
  await run('a word inside a sentence is not a button', 3, async () => { await assert.rejects(h.step('click music'), /nothing called "music"/); assert.ok(!/hit|missed/.test(notes())); }, H);
  const box = () => h.ask('box'), icon = b => `click at ${Math.round((688 - b[0]) * 1000 / b[2])} ${Math.round((151 - b[1]) * 1000 / b[3])}`;   // the icon with no words, on screen at 688,151
  await run('click a spot on the picture', 10, async () => { await h.steps(`look ;; ${icon(await box())}`); await sees('hit !'); assert.ok(fs.statSync(h.pic).size > 1000); }, H);
  await run('a spot is refused once another window is in front', 5, async () => { await h.step('look'); await h.step('focus ' + T); await assert.rejects(h.step('click at 500 500'), /look again/); }, H);
  hidden.kill();
  await run('close one app', 1, async () => { await h.step('close JarvisTarget'); await sees('closed'); });
  h.stop(); target.kill();
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, '```\n' + rows.join('\n') + '\n```\n');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
