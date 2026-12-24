// Jarvis's hands (released, and with this branch's changes) against Opensky's own Windows code, on the same jobs. CI only.
// node bench/compare.js <old jarvis folder> <opensky folder>
// Opensky's code names buttons, links, tabs, boxes and menus by itself; for anything else it needs an AI to look at a picture.
// "Opensky + perfect AI" is told the exact spot for those, and the time an AI would take is NOT counted.
const { spawn, execFileSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path');
const [, , OLD, SKY] = process.argv.map((a, i) => i > 1 ? path.resolve(a) : a), N = +process.env.N || 10;
const wait = ms => new Promise(r => setTimeout(r, ms));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jcmp-')), log = path.join(dir, 'log.txt'); fs.writeFileSync(log, '');
const notes = () => fs.readFileSync(log, 'utf8'), clear = async () => { for (;;) try { return fs.writeFileSync(log, ''); } catch { await wait(20); } };
const until = async (f, ms, what) => { for (const t = Date.now(); Date.now() - t < ms; await wait(15)) if (await f()) return; throw new Error(what); };
const sees = (s, ms = 2500) => until(() => notes().includes(s), ms, `never saw "${s}", last: ${notes().trim().split('\n').slice(-2).join(' | ')}`);
const ps = (file, ...a) => spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', file, ...a], { stdio: ['ignore', 'inherit', 'inherit'] });

const { Hands: OldHands } = require(path.join(OLD, 'src/main/hands')), { Hands } = require('../src/main/hands');
const eyes = new OldHands();   // sets the scene and checks results, never timed
const front = async t => { await until(async () => (await eyes.ask('windows')).includes(t), 15000, `no ${t} window`); await eyes.ask('focus', t); await wait(150); };
const locate = async name => { for (let i = 0; i < 5; i++) { const m = /(-?\d+),(-?\d+)/.exec(execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'locate.ps1'), '-Name', name], { encoding: 'utf8' })); if (m) return { x: +m[1], y: +m[2] }; await wait(300); } throw new Error('even the test could not find ' + name); };

const jarvis = H => { const h = new H(); return { h, ready: async () => { h.start(); await h.ask('windows', '', 60000); await h.refresh(); }, run: steps => h.steps(steps.map(s => s[0] === 'front' ? `wait ${s[1]}` : s[0] === 'spot' ? `look ;; click at ${s[2].slice(0, 2).join(' ')}` : `${s[0]} ${s[1]}`).join(' ;; ')) }; };
function sky(ai) {
  const S = f => require(path.join(SKY, 'app', f)), driver = S('native'), { createAdapter, createKeys } = S('controls/windows'), { controlMap, findLabel, center } = S('controls/map');
  const { createRunner } = S('headless/runner'), { local } = S('commands');
  const metric = require(path.join(SKY, 'node_modules/koffi')).load('user32.dll').func('int GetSystemMetrics(int)'), bounds = { x: 0, y: 0, width: metric(0), height: metric(1) };
  const names = createKeys(), reader = createKeys(), access = createAdapter(undefined, { reader, names }), { act } = createRunner({ driver, screen: { bounds: async () => bounds, cursor: async () => driver.cursorPixels() } });
  const me = { think: 0, ready: async () => { await names.warm(); await reader.warm(); } };
  const thinking = async f => { const t = performance.now(); try { return await f(); } finally { me.think += performance.now() - t; } };
  const find = async label => findLabel(controlMap(await access.snapshot({ named: true, signal: AbortSignal.timeout(4000) }), bounds, true), { label });
  const grid = p => ({ x: (p.x - bounds.x) * 1000 / bounds.width, y: (p.y - bounds.y) * 1000 / bounds.height });
  const typed = t => { const s = local(t); if (!s) throw new Error(`"${t}" needs an AI`); return act([s]); };
  me.run = async steps => { for (const [verb, arg, extra] of steps) switch (verb) {
    case 'open': await typed('open ' + arg); break;
    case 'type': await typed('type ' + arg); break;
    case 'key': await typed('press ' + arg); break;
    case 'front': await until(async () => { const l = (await eyes.ask('windows')).split('\n')[0]; return l.toLowerCase().includes(arg.toLowerCase()); }, 9000, `${arg} never came to the front`); break;
    case 'wait': if (ai) await thinking(() => extra ? wait(400) : locate(arg)); else await until(() => find(arg), 4000, `"${arg}" never appeared`); break;
    case 'spot': if (!ai) throw new Error('needs an AI'); await act([{ action: 'click', ...grid({ x: extra[2], y: extra[3] }) }]); break;
    case 'click': {
      let item; const t = Date.now(); do item = await find(arg); while (!item && !ai && Date.now() - t < 4000 && await wait(150) === undefined);
      if (item) {
        const r = item.target.control.role === 'button' ? await access.press({ window: item.target.window, control: item.target.control, check: async () => true }) : 'pointer';
        if (r === true) break; if (r !== 'pointer') throw new Error('press answered ' + r);
        await act([{ action: 'click', ...center(item) }]); break;
      }
      if (!ai) throw new Error(`can't find "${arg}" without an AI`);
      const p = extra?.at || await thinking(() => locate(arg)); await act([{ action: extra?.double ? 'double_click' : 'click', ...grid(p) }]);
    }
  } };
  return me;
}

(async () => {
  eyes.start(); await eyes.ask('windows', '', 60000);
  const who = { 'Jarvis now': jarvis(OldHands), 'Jarvis new': jarvis(Hands), 'Opensky': sky(false), 'Opensky + perfect AI': sky(true) };
  for (const [k, c] of Object.entries(who)) { const t = Date.now(); await c.ready(); console.log(k, 'ready in', Date.now() - t, 'ms'); }
  const T = path.join(__dirname, '../tests/windows'); ps(path.join(T, 'target.ps1'), '-Log', log); await until(() => /^shown/m.test(notes()), 30000, 'no practice window');
  ps(path.join(T, 'hidden.ps1'), '-Log', log); await sees('hidden shown', 30000);
  const P = async () => { await front('JarvisTarget'); await clear(); }, H = async () => { await front('HiddenButtons'); await clear(); };
  // hidden window: client area starts below its title bar; work out where the painted buttons are on screen from its own rectangle.
  const web = path.join(dir, 'web'); fs.mkdirSync(web); const url = f => 'file:///' + path.join(web, f).replace(/\\/g, '/');
  fs.writeFileSync(path.join(web, 'form.html'), `<title>Booking form</title><h1>Book a table</h1><form onsubmit="document.title='Thanks '+n.value+' '+e.value+' '+a.checked;return false"><p><label>Full name <input id=n></label><p><label>Email address <input id=e></label><p><label><input type=checkbox id=a> I agree</label><p><button>Send booking</button></form>`);
  fs.writeFileSync(path.join(web, 'link.html'), '<title>Start page</title><a href="next.html">Read the news</a>'); fs.writeFileSync(path.join(web, 'next.html'), '<title>News page</title>news');
  fs.writeFileSync(path.join(web, 'keys.html'), '<title>Web game</title><p>Press K<script>onkeydown=e=>document.title="Pressed code "+e.code</script>');
  const edge = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe'].find(fs.existsSync);
  const page = (f, title) => async () => { spawn(edge, ['--no-first-run', '--no-default-browser-check', '--user-data-dir=' + path.join(dir, 'edge'), '--new-window', url(f)], { detached: true, stdio: 'ignore' }).unref(); await front(title); await wait(500); };
  const shut = async () => { await eyes.ask('close', 'edge').catch(() => {}); await wait(700); }, title = t => until(async () => (await eyes.ask('windows')).includes(t), 3000, `the page never said "${t}"`);
  fs.mkdirSync(path.join(dir, 'pics', 'Holiday pics'), { recursive: true });
  let file;
  const at = (x, y) => ({ at: { x: 68 + x, y: 91 + y } });   // Windows 11/Server frame: 8 px border, 31 px title bar
  const jobs = [
    ['Click a button by name', [['click', 'Apply']], P, () => sees('button Apply')],
    ['Tick a box', [['click', 'Loud mode']], P, () => sees('check ')],
    ['Fill in a text box', [['click', 'Message', { at: { x: 258, y: 131 } }], ['type', 'Hello there']], P, () => sees('Hello there')],
    ['Open a menu and pick from it', [['click', 'File'], ['wait', 'Export', 1], ['click', 'Export', { at: { x: 88, y: 107 } }]], P, () => sees('menu Export')],
    ['Answer a pop-up question', [['click', 'Ask'], ['wait', 'Yes'], ['click', 'Yes']], P, () => sees('dialog Yes')],
    ['Open a folder in File Explorer', [['click', 'Holiday pics', { double: true }]], async () => { spawn('explorer.exe', [path.join(dir, 'pics')], { detached: true }).unref(); await front('pics'); await wait(400); }, () => title('Holiday pics'), async () => { await eyes.ask('close', 'explorer').catch(() => {}); await wait(600); }],
    ['Notepad: open, write, save as a file', () => [['open', 'notepad'], ['front', 'Notepad'], ['type', 'Saved by a computer'], ['key', 'ctrl+s'], ['front', 'Save as'], ['type', file], ['key', 'enter']], async () => { file = path.join(dir, `n${Date.now()}.txt`); }, () => until(() => fs.existsSync(file) && fs.readFileSync(file, 'utf8').includes('Saved by a computer'), 5000, 'the file was not saved right'), async () => { spawn('taskkill', ['/f', '/im', 'notepad.exe']); await wait(900); }],
    ['Website: click a link', [['click', 'Read the news']], page('link.html', 'Start page'), () => title('News page'), shut],
    ['Website: fill in a form and send it (6 steps)', [['click', 'Full name'], ['type', 'Mark'], ['click', 'Email address'], ['type', 'a@b.co'], ['click', 'I agree'], ['click', 'Send booking']], page('form.html', 'Booking form'), () => title('Thanks Mark a@b.co true'), shut],
    ['Web game: a key press it recognises', [['key', 'k']], page('keys.html', 'Web game'), () => title('Pressed code KeyK'), shut],
    ['App that hides its buttons: click two by name', [['click', 'Play', at(100, 60)], ['click', 'Next song', at(270, 60)]], H, async () => { await sees('hit Play!'); await sees('hit Next song!'); }],
    ['App that hides its buttons: an icon with no words', () => [['spot', '', spot]], H, () => sees('hit !')],
  ];
  // where the icon is: thousandths of the window for Jarvis, screen pixels for Opensky
  const nh = who['Jarvis new'].h; await front('HiddenButtons'); const [bx] = [await nh.ask('box')]; console.log('hidden window at', bx);
  const cx = 68 + 620, cy = 91 + 60, spot = [Math.round((cx - bx[0]) * 1000 / bx[2]), Math.round((cy - bx[1]) * 1000 / bx[3]), cx, cy];
  const out = []; if (process.env.ONLY) jobs.splice(0, jobs.length, ...jobs.filter(j => new RegExp(process.env.ONLY).test(j[0])));
  for (const [name, steps, before, ok, after = () => {}] of jobs) for (const [k, c] of Object.entries(who)) {
    const ms = [], bad = [];
    for (let i = 0; i < N; i++) {
      try { await before(i); } catch (e) { bad.push('SETUP ' + e.message); await after(); continue; }
      c.think = 0; const t = performance.now();
      try { await c.run(typeof steps === 'function' ? steps() : steps); await ok(); ms.push(performance.now() - t - c.think); } catch (e) { bad.push(String(e.message).slice(0, 220)); if (bad.length === 1) console.log('     front to back:', (await eyes.ask('windows')).replace(/\n/g, ' | ')); if (/pop-up/.test(name)) await eyes.ask('combo', [27]).catch(() => {}); if (/menu/.test(name)) for (let e = 0; e < 3; e++) { await eyes.ask('combo', [27]).catch(() => {}); await wait(100); } }
      await after();
      if (bad.length >= 4 && !ms.length) { while (bad.length < N) bad.push(bad[0]); break; }   // never works: don't sit through the rest
    }
    ms.sort((a, b) => a - b); const row = { job: name, who: k, ok: ms.length, of: N, ms: Math.round(ms[ms.length >> 1] ?? 0), worst: Math.round(ms.at(-1) ?? 0) }; out.push(row);
    console.log(`RESULT ${name.padEnd(50)} ${k.padEnd(21)} ${row.ok}/${N}  middle ${row.ms} ms  worst ${row.worst} ms`); for (const b of new Set(bad)) console.log('     ' + b);
  }
  // Jarvis only: does he read a window that hides its buttons, and refuse what isn't there?
  await front('HiddenButtons'); console.log('READ\n' + await nh.step('read')); for (const q of ['click Teleport', 'click music']) { const t = Date.now(); console.log(q, '->', await nh.step(q).catch(e => e.message), Date.now() - t, 'ms'); }
  console.log('JSON ' + JSON.stringify(out)); process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
