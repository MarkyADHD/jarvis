// Jarvis main process: single instance, tray, one window, chat routed to Claude.
const { app, BrowserWindow, Tray, Menu, ipcMain, nativeImage, globalShortcut, session, Notification, safeStorage, dialog, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { Claude } = require('./claude');
const store = require('./store');
const vault = require('./vault');
const { Speech, Sentencer } = require('./voice');
const stt = require('./stt');
const { longTimeout } = require('./timer');
const rem = require('./reminders');
const clips = require('./clips');
const bridge = require('./bridge');
const { Spotify } = require('./spotify');
const { Twitch } = require('./twitch');
const { Nanoleaf } = require('./nanoleaf');
const { Calendar } = require('./calendar');
const { Hands } = require('./hands');
const instant = require('./instant');

// Dev: JARVIS_USER_DATA=<dir> runs a second, separate copy (own settings and lock) beside the live one, e.g. to measure the HUD.
if (process.env.JARVIS_USER_DATA) app.setPath('userData', process.env.JARVIS_USER_DATA);
// exit(), not quit(): quit() is queued, so a duplicate launch still ran whenReady, lost its window to the quit, and then
// sat for hours throwing "Object has been destroyed" every 8s (4,700 lines in hud-recovery.log, 6 Dec 2026).
if (!app.requestSingleInstanceLock()) app.exit(0);
// Windows' native occlusion check sometimes marks the window 'hidden' while it's on screen (e.g. after a display
// change), and Chromium then stops painting: a black HUD. Turn it off and never throttle the HUD.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
if (process.platform === 'win32') app.setAppUserModelId('Jarvis');   // notifications say Jarvis, not electron.app.Electron

const root = path.join(__dirname, '..', '..');
// Installed build: code lives in a read-only app.asar, voice files ship in resources/.
const res = app.isPackaged ? process.resourcesPath : root;
let win, tray, db;
const recoverLog = why => { try { fs.appendFileSync(path.join(app.getPath('userData'), 'data', 'hud-recovery.log'), new Date().toISOString() + ' ' + why + '\n'); } catch {} };
// Every message to the HUD goes through here. At quit the window is destroyed before Claude's process exits, and its last
// 'tasks' event then threw "Object has been destroyed" (five times in hud-recovery.log, Nov 2026).
const send = (ch, a) => { if (win && !win.isDestroyed()) win.webContents.send(ch, a); };
const claude = new Claude();
// Phone access (src/main/phone.js) calls the same handlers the HUD uses, so remember them as they're registered.
const handlers = {}; const ipcHandle = ipcMain.handle.bind(ipcMain);
// Counted too, so a self-update never restarts him in the middle of a clip export or a chat.
let inFlight = 0, lastTalk = 0;
ipcMain.handle = (ch, f) => {
  handlers[ch] = async (...a) => { if (ch === 'send') lastTalk = Date.now(); inFlight++; try { return await f(...a); } finally { inFlight--; } };
  return ipcHandle(ch, handlers[ch]);
};
let phone;

// After sitting occluded a while (e.g. behind an exclusive-fullscreen game), Chromium's paint
// cache can be stale, and the renderer's own 'anim' throttle flag (set by the hide/show/focus/blur
// listeners below) can get stuck 'off' if those events fire oddly around a fullscreen app -- stuck
// 'off' means the reactor's draw loop skips itself forever, showing as a permanent black circle.
// Force both a repaint and an explicit 'on' on every show() so it always recovers.
function show() { if (!win || win.isDestroyed()) createWindow(); win.show(); win.focus(); win.webContents.invalidate(); send('anim', 'on'); }

let startHidden = false;   // back from a self-update that began with the window hidden: don't pop up over his game
function createWindow() {
  win = new BrowserWindow({
    show: !startHidden,
    width: 1280, height: 800, minWidth: 900, minHeight: 600, backgroundColor: '#03060b', title: 'Jarvis', autoHideMenuBar: true,
    icon: path.join(res, 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  const wcSend = win.webContents.send.bind(win.webContents);
  win.webContents.send = (ch, a) => { wcSend(ch, a); phone?.broadcast(ch, a); };   // mirror HUD events to phones
  win.loadFile(path.join(root, 'src', 'renderer', 'hud.html'), { search: [process.argv.includes('--demo') && 'demo', process.argv.includes('--private') && 'private', process.argv.includes('--clipdemo') && 'clipdemo'].filter(Boolean).join('&') });
  win.webContents.on('console-message', (e) => { if (e.level === 'error' || e.level === 3) console.error('[renderer]', e.message, e.sourceId ? `(${path.basename(e.sourceId)}:${e.lineNumber})` : ''); });
  win.webContents.on('render-process-gone', (_e, d) => console.error('[renderer] gone:', d.reason, d.exitCode));
  if (process.env.JARVIS_DEBUG_SNAP) setTimeout(async () => {
    const img = await win.webContents.capturePage(); fs.writeFileSync(process.env.JARVIS_DEBUG_SNAP, img.toPNG());
    console.log('[debug]', await win.webContents.executeJavaScript('JSON.stringify({on:document.body.className, boot:document.getElementById(\"boot\").className, modal:document.getElementById(\"setModal\").hidden, w:innerWidth, h:innerHeight, top:(e=>e&&(e.id||e.tagName)+\".\"+e.className)(document.elementFromPoint(innerWidth/2,innerHeight/2)), topOp:getComputedStyle(document.getElementById(\"top\")).opacity, bodyDisp:getComputedStyle(document.body).display, vis:document.visibilityState, modalDisp:getComputedStyle(document.getElementById(\"setModal\")).display})'));
  }, +process.env.JARVIS_DEBUG_SNAP_MS || 9000);
  win.on('close', e => { if (!app.isQuitting) { e.preventDefault(); win.hide(); } });
  // Gaming: tell the HUD to stop animating when hidden/minimised; full speed whenever visible, focused or not (throttling itself stays off, see black-HUD note).
  for (const [ev, s] of [['hide', 'off'], ['minimize', 'off'], ['show', 'on'], ['restore', 'on'], ['focus', 'on']]) win.on(ev, () => send('anim', s));   // the event itself says visible/hidden; isVisible() lags inside 'show', which left the HUD stuck 'off' (frozen black reactor)
  win.on('focus', () => showOverlay(null));
  if (startHidden) { startHidden = false; win.webContents.once('did-finish-load', () => { if (!win.isVisible()) send('anim', 'off'); }); }
  // Black-HUD safety net: log why, then reload. Covers renderer/GPU crashes, sleep/display changes, and a silently stalled render loop.
  let lastRecover = 0;   // display changes fire in bursts (4 in 1s seen in the log): one reload per burst, not four
  const recover = why => { if (Date.now() - lastRecover < 10000) return; lastRecover = Date.now(); recoverLog(why); if (!win.isDestroyed()) win.webContents.reload(); };
  win.webContents.on('render-process-gone', (_e, d) => recover('renderer gone: ' + d.reason));
  app.on('child-process-gone', (_e, d) => { if (d.type === 'GPU') recover('gpu gone: ' + d.reason); });
  require('electron').powerMonitor.on('resume', () => setTimeout(() => recover('resume from sleep'), 3000));
  require('electron').screen.on('display-metrics-changed', () => setTimeout(() => recover('display changed'), 1500));
  // Off-screen fix: after monitor changes/restarts the window can sit half off a display, so the centred reactor is out of view (looks black). Pull it fully onto a display.
  const onScreen = () => {
    if (win.isDestroyed() || win.isMaximized() || win.isMinimized()) return;
    const b = win.getBounds(), a = require('electron').screen.getDisplayMatching(b).workArea;
    const w = Math.min(b.width, a.width), h = Math.min(b.height, a.height);
    const x = Math.min(Math.max(b.x, a.x), a.x + a.width - w), y = Math.min(Math.max(b.y, a.y), a.y + a.height - h);
    if (x !== b.x || y !== b.y || w !== b.width || h !== b.height) win.setBounds({ x, y, width: w, height: h });
  };
  win.once('ready-to-show', onScreen); win.on('show', onScreen); setTimeout(onScreen, 3000);
  require('electron').screen.on('display-metrics-changed', () => setTimeout(onScreen, 500));
  // Autostart at login: the window paints before the GPU/display stack is settled and stays black, so repaint it twice once things calm down.
  if (os.uptime() < 600) for (const ms of [15000, 45000]) setTimeout(() => recover('boot repaint'), ms);
  let lastF = -1, blankN = 0;   // watchdog: hud.js stamps window.__f every frame; a visible window whose stamp stops moving is black
  setInterval(async () => {
    if (win.isDestroyed() || !win.isVisible() || win.isMinimized()) return;
    win.webContents.send('anim', 'on');   // resync, in case an event was missed
    const f = await win.webContents.executeJavaScript('window.__f').catch(() => null);
    if (f != null && f === lastF) recover('render loop stalled'); lastF = f;
    // Black-but-looping case: frames tick but the reactor canvas is empty once the HUD says it has booted.
    const blank = await win.webContents.executeJavaScript("(()=>{const c=document.getElementById('reactor');if(!window.__booted||!c||!c.width)return false;const d=c.getContext('2d').getImageData(c.width>>1,c.height>>1,1,1).data;return !d[3]})()").catch(() => false);
    if (blank && ++blankN >= 2) { blankN = 0; recover('reactor blank'); } else if (!blank) blankN = 0;
  }, 8000);
}

// Voice overlay: the reactor, bottom-centre, while he talks / Jarvis speaks and the HUD is in the background.
// Click-through, never focusable, no taskbar entry; only renders while shown.
let overlay, overlayHide;
function showOverlay(c) {
  const bg = !win || win.isDestroyed() || !win.isVisible() || win.isMinimized() || !win.isFocused();
  clearTimeout(overlayHide);
  const hide = () => { if (overlay?.isVisible()) { overlay.webContents.send('core', null); overlay.hide(); } };
  if (!bg) return hide();
  if (!c) { overlayHide = setTimeout(hide, 2500); return; }   // grace period: gaps between sentences / transcribe -> reply

  if (!overlay) {
    const { screen } = require('electron'), a = screen.getPrimaryDisplay().workArea, S = 220;
    overlay = new BrowserWindow({ width: S, height: S, x: Math.round(a.x + (a.width - S) / 2), y: a.y + a.height - S - 8,
      transparent: true, frame: false, resizable: false, movable: false, focusable: false, skipTaskbar: true, hasShadow: false, show: false,
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true } });
    overlay.setAlwaysOnTop(true, 'screen-saver'); overlay.setIgnoreMouseEvents(true);
    overlay.loadFile(path.join(root, 'src', 'renderer', 'overlay.html'));
  }
  if (!overlay.isVisible()) overlay.showInactive();
  overlay.webContents.send('core', c);
}
ipcMain.on('core', (_e, c) => showOverlay(c && ['listening', 'thinking', 'speaking'].includes(c.mode) ? { mode: c.mode, energy: +c.energy || 0 } : null));

app.on('second-instance', show);
// A throw inside this setup used to vanish as an unhandled rejection, leaving a half-wired app (no bridge, no voice, no
// tray) with nothing in any log. Everything lands in hud-recovery.log now.
process.on('unhandledRejection', e => recoverLog('unhandled rejection: ' + (e?.stack || e)));
process.on('uncaughtException', e => recoverLog('uncaught exception: ' + (e?.stack || e)));
app.whenReady().then(() => {
  db = store.create(path.join(app.getPath('userData'), 'data'));
  // Claude runs in a real folder: the repo in dev, a workspace in AppData when installed (tool script copied out of the asar).
  if (app.isPackaged) {
    const ws = path.join(app.getPath('userData'), 'workspace');
    // Every tool and main module: pc.js also needs vault, pcdoctor, claude etc., not just the clip engine.
    for (const d of ['tools', 'main']) {
      const from = path.join(root, 'src', d), to = path.join(ws, 'src', d); fs.mkdirSync(to, { recursive: true });
      for (const f of fs.readdirSync(from)) if (/\.(js|ps1)$/.test(f)) fs.copyFileSync(path.join(from, f), path.join(to, f));
    }
    // Skills (.claude/skills, shipped as resources/skills) so the installed brain has them too.
    const skills = path.join(process.resourcesPath, 'skills');
    if (fs.existsSync(skills)) fs.cpSync(skills, path.join(ws, '.claude', 'skills'), { recursive: true });
    claude.cwd = ws;
  }
  // Long-term memory is only ever read off the main thread (the folder can be on a dying drive), see vault.snapshot. Start from the last good copy.
  const vaultDir = path.join(app.getPath('userData'), 'data');
  let mem = vault.cached(vaultDir), memJob = null, memErr = '';
  const refreshMem = () => memJob ||= vault.snapshot(vaultDir).then(m => {
    memJob = null; mem = m; claude.context = m.boot; claude.site = m.website;
    if ((m.error || '') !== memErr) { memErr = m.error || ''; recoverLog(memErr ? 'memory drive unavailable, using last copy: ' + memErr : 'memory drive back'); }
    return m;
  });

  // Voice: each finished sentence is synthesised immediately (in parallel) and sent to the
  // renderer strictly in order, so first audio starts while Claude is still writing.
  const speech = new Speech(res, path.join(app.getPath('userData'), 'data'));
  let voiceOn = true, chain = Promise.resolve(), seq = 0;
  const say = s => {
    if (!voiceOn) return;
    const job = speech.speak(s), n = ++seq, gen = speech.gen;
    chain = chain.then(() => job).then(r => { if (r && gen === speech.gen) send('audio', { n, engine: r.engine, buf: r.buf }); }).catch(() => {});
  };
  const sentences = new Sentencer(say);
  let lastErr = '';
  speech.onError = msg => { if (msg !== lastErr) { lastErr = msg; send('notice', `Voice: ${msg}. Using the local voice instead.`); } };

  // Reminders: written by `pc.js remind`, fired here (notification + spoken + shown in Comms).
  const remFile = path.join(app.getPath('userData'), 'data', 'reminders.jsonl');
  const firedFile = remFile.replace('.jsonl', '-fired.txt');
  const fired = new Set((() => { try { return fs.readFileSync(firedFile, 'utf8').split('\n').filter(Boolean); } catch { return []; } })()), timers = new Map();
  const readRems = () => { try { return fs.readFileSync(remFile, 'utf8').split('\n').filter(Boolean).flatMap(l => { try { return [JSON.parse(l)]; } catch { return []; } }); } catch { return []; } };
  const writeRems = rs => fs.writeFileSync(remFile, rs.map(x => JSON.stringify(x) + '\n').join(''));
  // Marks a reminder done. A weekly repeat is swapped for its next occurrence under a fresh id, so the permanent 'fired'
  // mark (meant for one-shots) doesn't silence it forever; counted from today, so a repeat missed for days doesn't replay each day.
  const settle = r => {
    fired.add(r.id); timers.delete(r.id); fs.appendFile(firedFile, r.id + '\n', () => {});
    const next = r.repeatDays && rem.nextRepeat(r), all = readRems();
    // Done one-shots leave the file too (they used to pile up in it for ever).
    if (all.some(x => x.id === r.id)) writeRems(all.filter(x => x.id !== r.id).concat(next ? [{ ...r, id: rem.newId(), at: next.toISOString() }] : []));
  };
  const loadReminders = () => {
    const all = readRems(), rs = rem.dedupe(all), missed = [];
    if (rs.length < all.length) writeRems(rs);   // duplicates go for good, not just skipped this run
    for (const r of rs) {
      if (!r.id || !r.text || isNaN(new Date(r.at)) || fired.has(r.id) || timers.has(r.id)) continue;
      const ms = new Date(r.at) - Date.now();
      if (ms < -60000) { missed.push(r); continue; }   // came due while Jarvis was off
      timers.set(r.id, true); longTimeout(() => {
        if (!readRems().some(x => x.id === r.id)) return timers.delete(r.id);   // cancelled meanwhile (pc.js remind cancel)
        settle(r); const text = rem.fill(r.text);
        new Notification({ title: 'Jarvis reminder', body: text }).show(); say('Reminder, sir: ' + text); send('reminder', { ...r, text });
      }, ms);
    }
    if (!missed.length) return;
    missed.forEach(settle);
    const line = rem.missedLine(missed);   // one notification and one sentence, however many there were
    new Notification({ title: 'Jarvis missed reminder' + (missed.length > 1 ? 's' : ''), body: line.replace(/^.*?, sir: /, '') }).show(); say(line);
    for (const r of missed) send('reminder', { ...r, text: rem.fill(r.text) });
  };
  // Wait for the HUD to load first: a missed reminder spoken at launch used to be sent to a window that wasn't listening yet.
  setTimeout(() => { loadReminders(); fs.watchFile(remFile, { interval: 2000 }, loadReminders); }, 8000);
  setTimeout(() => speech.piper.start(), 1500);
  setTimeout(() => { const e = speech.eleven; console.log('[jarvis] voice:', speech.engine(), '| elevenlabs enabled:', e.enabled, '| voice id set:', !!e.voiceId, '| key found:', e.enabled ? !!e.key() : 'not checked'); }, 500);   // warm the local voice so the first fallback is quick
  app.on('will-quit', () => speech.stop());

  // Long-term memory goes into the system prompt, most important first.
  claude.context = mem.boot; claude.site = mem.website;
  // Pick the conversation back up across restarts (like backtalk's resume_last_session).
  const sessFile = path.join(app.getPath('userData'), 'data', 'claude-session.txt');
  // ...but only the same day's. A conversation left for 12 hours starts clean: the old one was a single thread running
  // since October, re-read on every launch and dragging stale chatter into every answer. Long-term memory is the vault's job.
  try { if (Date.now() - fs.statSync(sessFile).mtimeMs < 12 * 3600e3) claude.sessionId = fs.readFileSync(sessFile, 'utf8').trim() || null; } catch {}
  claude.on('done', () => { if (claude.sessionId) fs.writeFile(sessFile, claude.sessionId, () => {}); });
  // Warm the Claude CLI at launch (like piper.start() above) so the first message of a session
  // doesn't pay its cold-start cost -- proc is already up by the time send() is first called.
  refreshMem().then(() => { if (!claude.proc && !app.isQuitting) { claude.resumed = !!claude.sessionId; claude.start(); } });
  // Now playing (Windows media session), polled only while the HUD is focused: a PowerShell every 8s behind a game is wasted CPU.
  // Refreshed the moment he tabs back in.
  const npScript = path.join(root, 'src', 'tools', 'nowplaying.ps1').replace('app.asar', 'app.asar.unpacked');
  let npBusy = false;
  const nowPlaying = () => {
    if (npBusy || !win || win.isDestroyed() || !win.isFocused()) return; npBusy = true;
    require('child_process').execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', npScript], { windowsHide: true, timeout: 8000 }, (err, out) => {
      npBusy = false; let np = {}; try { np = JSON.parse(String(out).trim() || '{}'); } catch {}
      send('nowplaying', np);
    });
  };
  setInterval(nowPlaying, 8000); app.on('browser-window-focus', (_e, w) => { if (w === win) nowPlaying(); });
  // barehands ring mirrors Jarvis (thinking while working, idle when done); harmless if the board isn't running.
  const ring = s => fs.writeFile(path.join(root, 'barehands', 'state', 'state'), s, () => {});
  claude.on('tool', t => { ring('thinking'); send('tool', t); });
  // Work still running after the reply (Claude's background jobs + the app's own clip jobs) -> HUD "WORKING" light.
  let claudeWork = [];
  const appWork = [], workNow = () => [...claudeWork, ...appWork], work = () => send('work', workNow());
  const job = (label, p) => { appWork.push(label); work(); return p.finally(() => { appWork.splice(appWork.indexOf(label), 1); work(); }); };
  claude.on('tasks', t => { claudeWork = t; work(); });
  let reply = '';
  claude.on('delta', t => { reply += t; sentences.push(t); send('delta', t); });
  claude.on('done', r => {
    ring('idle');
    if (r.error) sentences.reset(); else sentences.flush();
    const text = reply || r.text; reply = '';
    if (text) db.addChat('jarvis', text);
    send('done', { ...r, text });
  });

  // Phone access: the full HUD over Tailscale (see phone.js for the gate).
  phone = require('./phone').start({ log: console.log, call: (ch, args) => {
    if (!handlers[ch]) throw new Error('unknown: ' + ch);
    return handlers[ch]({ sender: null }, ...args);
  } });

  ipcMain.handle('status', async () => ({ claude: await claude.statusAsync(), memories: (await (memJob || mem)).all.length, work: workNow() }));
  // Stall detector (seen 2026-11-04: window fine, IPC fine, but every timer dead for hours: no reminders, no bridge, no
  // Spotify/Twitch commands). Timers run on Node's loop, IPC on Chromium's, so the HUD's stats poll can spot the loop dying.
  // A single late beat is not a stall: after sleep, or one long blocking job (36 s seen 2026-11-06), the HUD's poll can land
  // before the timer catches up, and the alarm used to stick for good. Only a beat still missing 10 s later counts, and it clears if the beat returns.
  let beat = Date.now(), stalled = false, suspect = 0;
  setInterval(() => { beat = Date.now(); suspect = 0; if (stalled) { stalled = false; recoverLog('main loop recovered'); } }, 1000);
  const stallCheck = () => {
    if (stalled || Date.now() - beat < 30000) return;
    if (!suspect) suspect = Date.now();
    if (Date.now() - suspect < 10000) return;
    stalled = true; recoverLog('main loop stalled: timers silent ' + Math.round((Date.now() - beat) / 1000) + 's');
    send('notice', 'My background clock has stalled, sir: reminders, Spotify and Twitch commands are dead until you quit me from the tray and launch me again.');
  };
  let prev = cpuTimes();
  ipcMain.handle('stats', () => {
    stallCheck();
    const now = cpuTimes(), busy = now.busy - prev.busy, total = now.total - prev.total;
    const cores = now.cores.map((c, i) => { const p = prev.cores[i], t = c.total - p.total; return t ? Math.round(100 * (c.busy - p.busy) / t) : 0; });
    prev = now;
    return { cpu: total ? Math.round(100 * busy / total) : 0, cores, mem: Math.round(100 * (1 - os.freemem() / os.totalmem())),
      memGB: +(os.totalmem() / 2 ** 30).toFixed(1), uptime: os.uptime(), host: os.hostname(), disks: disks(),
      model: os.cpus()[0]?.model.trim(), os: `${os.type()} ${os.release()}`,
      net: Object.entries(os.networkInterfaces()).flatMap(([n, a]) => a.filter(x => x.family === 'IPv4' && !x.internal).map(x => ({ name: n, ip: x.address }))) };
  });
  ipcMain.handle('memories', async () => (await refreshMem()).all.slice(-50).reverse().map(m => ({ text: m.text, kind: m.kind, importance: m.importance })));
  ipcMain.handle('history', () => db.chat().slice(-100));
  // The instant lane (instant.js): plain commands are done by his hands straight away; anything else, or anything that
  // fails, goes to Claude as before. Claude is told what was done, so "now close it again" still makes sense to him.
  const did = [];
  const toClaude = (text, imgs, extra = '') => {
    const notes = [...did.splice(0).map(d => 'You already did this for him: ' + d), ...(extra ? [extra] : [])];
    ring('thinking'); claude.send(notes.length ? `[${notes.join('. ')}]\n${text}` : text, imgs);
  };
  const instantly = async (text, steps) => {
    const t0 = Date.now();
    try {
      const out = await hands.steps(steps), r = instant.reply(steps);
      console.log(`[jarvis] instant: ${steps.map(s => s.split(' ')[0]).join(', ')} in ${Date.now() - t0} ms`);
      did.push(out.replace(/\n/g, '; ')); if (did.length > 5) did.shift();
      db.addChat('jarvis', r.text); if (r.speak) say(r.text); send('done', { text: r.text, error: null });
    } catch (e) {
      if (/stopped by him/.test(e.message)) return send('done', { text: '', error: 'cancelled' });
      console.log('[jarvis] instant failed, asking Claude:', e.message);
      toClaude(text, [], 'Your instant hands just tried this and ' + e.message + '. Finish it another way, and do not repeat the parts already done');
    }
  };
  const handsOn = () => readSet().hands !== false;   // Settings > Computer control
  const plan = text => handsOn() && instant.match(text, { apps: hands.apps, spotify: spotify.connected() });
  ipcMain.handle('send', (_e, text, imgs) => {
    if (typeof text !== 'string' || !text.trim()) return;
    imgs = Array.isArray(imgs) ? imgs.filter(i => typeof i === 'string').slice(0, 5) : [];
    db.addChat('user', imgs.length ? `${text}  [${imgs.length} image(s) attached]` : text);
    const steps = !imgs.length && !claude.busy && !claude.localBusy && plan(text);
    if (steps) return void instantly(text, steps);
    toClaude(text, imgs);
  });
  ipcMain.handle('cancel', () => { hands.cancel(); claude.cancel(); speech.cancel(); sentences.reset(); });
  // Settings (non-secret, settings.json) + ElevenLabs key encrypted with Windows DPAPI via safeStorage (elevenlabs.key).
  const dataDir = path.join(app.getPath('userData'), 'data');
  const setFile = path.join(dataDir, 'settings.json'), keyFile = path.join(dataDir, 'elevenlabs.key');
  const readSet = () => { try { return JSON.parse(fs.readFileSync(setFile, 'utf8')); } catch { return {}; } };
  const applySet = s => {
    if (s.city) process.env.JARVIS_CITY = s.city;
    if (s.voiceId) { speech.eleven.voiceId = s.voiceId; speech.eleven.enabled = !process.env.JARVIS_NO_ELEVENLABS; }
    require('./local').configure({ url: s.localUrl, model: s.localModel }); claude.localOnly = s.brain === 'local';
    stt.setMode(s.stt);
  };
  speech.eleven.keyStore = () => { try { return safeStorage.decryptString(fs.readFileSync(keyFile)); } catch { return ''; } };
  applySet(readSet());
  // Spotify + Twitch: tokens encrypted in dataDir; pc.js reaches them through the file bridge.
  const { loadSecret, saveSecret } = require('./oauth');
  const twSecretFile = path.join(dataDir, 'twitch.secret');
  const spotify = new Spotify(dataDir, () => readSet().spotifyClientId || process.env.JARVIS_SPOTIFY_CLIENT_ID || '');
  const twitch = new Twitch(dataDir, () => ({ id: readSet().twitchClientId || '', secret: loadSecret(twSecretFile)?.secret || '' }));
  const nanoleaf = new Nanoleaf(dataDir, () => (readSet().nanoleafIp || '').trim());
  // His hands: one helper kept open for keys, typing and pressing buttons by name (hands.js). Lights and Spotify are answered here.
  const hands = new Hands((a, b) => a === 'spotify' ? (([, k, q]) => spotify.play(q, k))(/^play (\S+) (.+)$/.exec(b)) : require('../tools/pc').run(a, b));
  setTimeout(() => hands.start(), 2500); app.on('will-quit', () => hands.stop());
  // iCloud calendar (calendar.js): login encrypted in dataDir like the others; pc.js calendar reaches it through the bridge.
  const calendar = new Calendar(dataDir);
  ipcMain.handle('connect:calendar', async (_e, email, pw) => {
    if (typeof email !== 'string' || typeof pw !== 'string' || !/^\S+@\S+$/.test(email.trim()) || !pw.trim()) return { error: 'Enter your Apple ID email and an app-specific password.' };
    try { const msg = await calendar.connect(email.trim(), pw.trim()); calAt = 0; return { msg }; }
    catch { return { error: 'Apple refused that login. It needs an app-specific password from account.apple.com, not your normal one.' }; }
  });
  // NEXT UP on the HUD: pending reminders plus the next day of calendar. The calendar is asked at most every 15 min
  // (6 h after a failure, so a dead login isn't retried all day) and never holds up the answer.
  let calCache = [], calAt = 0;
  ipcMain.handle('agenda', () => {
    if (Date.now() > calAt && calendar.connected()) {
      calAt = Date.now() + 15 * 60000;
      calendar.events(new Date(), new Date(Date.now() + 86400000)).then(ev => { calCache = ev.filter(e => !e.allDay).map(e => ({ at: e.start, text: e.title, kind: 'calendar' })); },
        e => { calAt = Date.now() + 6 * 3600e3; console.error('[jarvis] calendar:', e.message); });
    }
    return [...rem.dedupe(readRems()).filter(r => !fired.has(r.id)).map(r => ({ at: r.at, text: rem.fill(r.text), kind: 'reminder' })), ...calCache]
      .filter(x => new Date(x.at) > Date.now()).sort((a, b) => new Date(a.at) - new Date(b.at)).slice(0, 5);
  });
  ipcMain.handle('connect:nanoleaf', async () => { try { return { msg: await nanoleaf.pair() }; } catch (e) { return { error: e.message }; } });
  // Pair Key Light: scan the LAN for Elgato lights (pc.js light find) and save them where pc.js reads them.
  // pc.js as its own process: run inside the app, its PowerShell calls (media keys, volume) froze everything for a second or more.
  const runPc = (...argv) => new Promise((ok, fail) => require('child_process').execFile(process.execPath, [path.join(claude.cwd || root, 'src', 'tools', 'pc.js'), ...argv],
    { cwd: claude.cwd || root, timeout: 60000, windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } },
    (err, out, se) => err ? fail(new Error(String(se || err.message).trim())) : ok(String(out).trim())));
  ipcMain.handle('connect:keylight', async () => { try { return { msg: await runPc('light', 'find') }; } catch (e) { return { error: e.message }; } });
  // Whole-VOD autopilot runs in the background; the result arrives as a notification.
  let vodBusy = false;
  // Custom layouts (Clip Studio's layout editor): { default: name|null, layouts: [{ name, bg, captionY, panels }] }.
  const layoutFile = path.join(dataDir, 'layouts.json');
  const readLayouts = () => { try { return JSON.parse(fs.readFileSync(layoutFile, 'utf8')); } catch { return { default: null, layouts: [] }; } };
  ipcMain.handle('layouts:get', () => readLayouts());
  ipcMain.handle('layouts:save', (_e, l) => { fs.writeFileSync(layoutFile, JSON.stringify({ default: l?.default || null, layouts: Array.isArray(l?.layouts) ? l.layouts : [] }, null, 1)); return readLayouts(); });
  // Named layout, else his default one; null = the built-in auto facecam split.
  const pickLayout = name => { const l = readLayouts(), want = String(name || l.default || '').toLowerCase().trim();
    const c = want && l.layouts.find(x => x.name.toLowerCase() === want); return c ? { layout: 'custom', custom: c } : null; };
  const clipVod = (url, count, style, layoutName) => {
    const lay = pickLayout(layoutName);
    if (layoutName && !lay) return `No saved layout called "${layoutName}", sir. Saved: ${readLayouts().layouts.map(x => x.name).join(', ') || 'none yet'}.`;
    if (vodBusy) return 'Already clipping a VOD, sir.';
    vodBusy = true;
    job('Clipping a VOD', stt.load().catch(() => null)            // no Whisper model = clips without subtitles
      .then(asr => clips.autoVod(url, asr, { count: Math.min(25, +count || 25), facecam: readSet().facecam, captionStyle: style || 'bold', ...lay,
        onProgress: (p, s) => send('clips:status', { p, s }) }))
      .then(r => { const ok = r.clips.filter(c => !c.startsWith('FAILED')).length;
        new Notification({ title: 'Jarvis VOD clips', body: `${ok} of ${r.clips.length} clips ranked by virality, with titles and hashtags in clips.txt (picked by ${r.how}).` }).show(); shell.openPath(r.dir); },
        e => new Notification({ title: 'Jarvis VOD clips', body: 'VOD clipping failed: ' + e.message }).show()))
      .finally(() => { vodBusy = false; });
    return 'Clipping the VOD in the background, up to 25 clips into Desktop\\Jarvis Clips. A notification lands when done.';
  };
  // "Clip that" while live: Twitch clip of the last ~30s -> vertical, word-synced captions, into Jarvis Clips.
  const clipThat = async () => {
    const made = await twitch.clip();                                       // throws if Twitch isn't connected / offline
    const link = /(https:\/\/clips\.twitch\.tv\/\S+)/.exec(made)[1];
    job('Making the clip', (async () => {
      let file;
      for (let i = 0; i < 8 && !file; i++) {                                // Twitch needs ~15-30s to process a new clip
        await new Promise(r => setTimeout(r, 8000));
        file = await clips.download(link).catch(() => null);
      }
      if (!file) throw new Error('Twitch never finished processing the clip: ' + link);
      const { duration } = await clips.probe(file);
      const captions = await clips.caption(file, 0, duration, await stt.load().catch(() => null)).catch(() => []);
      const out = await clips.exportClip({ input: file, start: 0, end: duration, ...(pickLayout() || await clips.autoLayout(file, 0, duration, readSet().facecam)), captions, captionStyle: 'bold' });
      fs.unlink(file, () => {});
      new Notification({ title: 'Jarvis clip', body: 'Clipped and made vertical: ' + path.basename(out) }).show();
      shell.showItemInFolder(out);
    })()).catch(e => new Notification({ title: 'Jarvis clip', body: 'Clip that failed: ' + e.message }).show());
    return `Clipped it on Twitch (${link}). The vertical, captioned version lands in Jarvis Clips in about a minute.`;
  };
  // releaseSingleInstanceLock() first: relaunch() spawns the new process immediately, and without this
  // it loses the single-instance-lock race against the still-alive old one and quits itself silently.
  const restart = () => { app.isQuitting = true; app.releaseSingleInstanceLock(); app.relaunch(); app.exit(0); };
  // Self-update (update.js): look every 10 minutes, then restart into it once he's been away from the PC for 2 minutes and
  // nothing is running. "Update yourself" / the tray item skip the waiting. Off switch: tray > Update automatically.
  const update = require('./update'), updFile = path.join(dataDir, 'update.json');
  let pending = null, updForce = false, updBusy = false, updTold = '', updSkip = '';
  const upd = (() => { try { return JSON.parse(fs.readFileSync(updFile, 'utf8')); } catch { return {}; } })();
  if (upd.restarting) {
    fs.writeFileSync(updFile, JSON.stringify({ tried: upd.tried }));
    startHidden = !!upd.hidden;
    const line = 'Updated to version ' + app.getVersion() + ', sir.';
    // An installer that didn't take is not tried again (it would restart him for ever); the next release is.
    if (!upd.installer || app.getVersion() === upd.tried) { recoverLog('self-update: ' + line); setTimeout(() => { new Notification({ title: 'Jarvis', body: line }).show(); send('notice', line); }, 8000); }
    else recoverLog('self-update: installing ' + upd.tried + ' did not work');
  }
  const checkUpdate = async () => {
    try {
      const u = app.isPackaged ? await update.checkRelease(app.getVersion(), path.join(app.getPath('userData'), 'updates'), process.execPath) : await update.checkSource(root);
      pending = u && u.id !== updSkip && !(u.installer && u.id === upd.tried) ? u : null;
      return pending ? '' : 'Already on the latest version, sir.';
    } catch (e) {
      pending = null;
      const why = e.blocked ? `There's an update for me, sir, but ${e.message}.` : 'Could not check for updates: ' + e.message;
      if (updTold !== (e.blocked || why)) { updTold = e.blocked || why; recoverLog('self-update: ' + why); if (e.blocked) send('notice', why); }   // said once, not every 10 minutes
      return why;
    }
  };
  const applyUpdate = async () => {
    const away = require('electron').powerMonitor.getSystemIdleTime() >= 120 && Date.now() - lastTalk > 120000;
    if (!pending || updBusy || inFlight || workNow().length || claude.busy || claude.localBusy || hands.pending.size || handsWin || !(updForce || away)) return;
    updBusy = true; const u = pending;
    try {
      await u.apply();
      fs.writeFileSync(updFile, JSON.stringify({ restarting: true, tried: u.id, installer: !!u.installer, hidden: !win || win.isDestroyed() || !win.isVisible() || win.isMinimized() }));
      if (!u.installer) return restart();
      app.isQuitting = true; app.exit(0);   // the installer starts him again
    } catch (e) { updSkip = u.id; pending = null; updForce = false; recoverLog('self-update failed: ' + e.message); send('notice', 'My update failed, sir, so I stayed on the old version: ' + e.message); }
    finally { updBusy = false; }
  };
  const updateNow = async () => { const no = await checkUpdate(); if (no) return no; updForce = true; return `Found version ${pending.label}. Installing it and restarting as soon as I've finished talking, sir.`; };
  const autoUpdate = () => !process.env.JARVIS_USER_DATA && readSet().autoUpdate !== false;   // test copies stay put
  setTimeout(() => { if (autoUpdate()) checkUpdate(); }, 60000);
  setInterval(() => { if (autoUpdate() && !updBusy) checkUpdate(); }, 600000);
  setInterval(() => { if (updForce || autoUpdate()) applyUpdate(); }, 5000);
  // barehands (Jared Rhodenizer, AGPL-3.0, in barehands/): its own window, only when asked for.
  // The Python board server runs only while that window is open.
  let handsWin = null, handsSrv = null;
  const openHands = async () => {
    if (handsWin) { handsWin.show(); handsWin.focus(); return 'the board is already open'; }
    const up = () => fetch('http://127.0.0.1:8794/config', { signal: AbortSignal.timeout(1000) }).then(r => r.ok, () => false);
    if (!(await up())) {
      handsSrv = require('child_process').spawn('python', ['server.py'], { cwd: path.join(root, 'barehands'), windowsHide: true, stdio: 'ignore' });
      handsSrv.on('error', () => { handsSrv = null; });
      for (let i = 0; i < 24 && !(await up()); i++) await new Promise(r => setTimeout(r, 250));
      if (!(await up())) { handsSrv?.kill(); handsSrv = null; throw new Error('the board server did not start (needs Python 3)'); }
    }
    handsWin = new BrowserWindow({ width: 1280, height: 800, title: 'Jarvis Hands', backgroundColor: '#010509', autoHideMenuBar: true, icon: path.join(res, 'jarvis_icon.ico') });
    handsWin.loadURL('http://127.0.0.1:8794/stage.html');
    handsWin.on('closed', () => { handsWin = null; handsSrv?.kill(); handsSrv = null; });
    return 'board open, sir: wave at the camera';
  };
  app.on('will-quit', () => handsSrv?.kill());
  ipcMain.handle('hands', async () => { try { return { msg: await openHands() }; } catch (e) { return { error: e.message }; } });
  bridge.serve(dataDir, {
    'hands.open': () => openHands(), 'hands.close': () => { handsWin?.close(); return 'board closed'; },
    'nanoleaf': a => nanoleaf.run(a), 'ui': s => { if (!handsOn()) throw new Error('computer control is switched off in Settings; tell him that'); return hands.steps(s); },
    'spotify.play': (q, kind) => spotify.play(q, kind), 'spotify.queue': q => spotify.queue(q), 'spotify.now': () => spotify.now(),
    'spotify.like': () => spotify.like(), 'spotify.shuffle': on => spotify.shuffle(on),
    'twitch.status': () => twitch.status(), 'twitch.clip': () => twitch.clip(), 'twitch.ad': s => twitch.ad(s),
    'twitch.title': t => twitch.title(t), 'twitch.category': c => twitch.category(c), 'twitch.vod': () => twitch.lastVod(),
    'clips.vod': (url, n, style, lay) => clipVod(url, n, style, lay), 'clips.live': () => clipThat(),
    'calendar.events': (from, to) => calendar.events(new Date(from), new Date(to)),
    'calendar.add': o => calendar.addEvent({ ...o, start: new Date(o.start) }).then(m => { calAt = 0; return m; }),
    'app.restart': () => { setTimeout(restart, 200); return 'restarting'; },
    'app.update': () => updateNow(),
    'health': () => ({ spotify: spotify.connected(), twitch: twitch.connected(), nanoleaf: nanoleaf.connected(), calendar: calendar.connected(), voice: speech.engine() }),
  });
  // HUD quick controls: only these tool actions can be triggered from the UI.
  const QUICK = { media: /^(play|pause|next|previous)$/, volume: /^(up|down|mute)$/, lights: /^(on|off|status)$/ };
  ipcMain.handle('pc:quick', async (_e, action, arg) => {
    if (!QUICK[action]?.test(String(arg))) return { error: 'not allowed' };
    try { return { result: await (action === 'lights' ? runPc(action, String(arg)) : hands.step(`${action} ${arg}`)) }; } catch (e) { return { error: e.message }; }
  });
  // Twitch live indicator, polled while connected.
  setInterval(async () => {
    if (!twitch.connected() || !win || win.isDestroyed() || !win.isVisible()) return;
    try { const s = await twitch.status(); send('twitch', { live: s.startsWith('LIVE'), text: s }); } catch {}
  }, 120000);
  ipcMain.handle('connect:spotify', async () => { try { return { msg: await spotify.connect(win) }; } catch (e) { return { error: e.message }; } });
  ipcMain.handle('connect:twitch', async () => { try { return { msg: await twitch.connect(win) }; } catch (e) { return { error: e.message }; } });
  ipcMain.handle('settings:get', () => { const s = readSet(); return { city: s.city || '', voiceId: speech.eleven.voiceId || '', hasKey: fs.existsSync(keyFile), engine: speech.engine(),
    spotifyClientId: s.spotifyClientId || '', spotifyConnected: spotify.connected(), twitchClientId: s.twitchClientId || '', twitchHasSecret: fs.existsSync(twSecretFile), twitchConnected: twitch.connected(),
    hands: handsOn(), discord: s.discord || {}, nanoleafIp: s.nanoleafIp || '', nanoleafPaired: nanoleaf.connected(), ptt: !!s.ptt, pttKey: s.pttKey || 'Home',
    calendarConnected: calendar.connected(), memoryDir: vault.root(), brain: s.brain || 'claude', localUrl: s.localUrl || '', localModel: s.localModel || '', stt: s.stt || 'cpu', sttEngine: stt.engine() }; });
  // Settings > Memory folder: pick a place, copy everything there, check it, and only then switch. The old folder is left alone.
  ipcMain.handle('memory:choose', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Where should Jarvis keep his memory?', properties: ['openDirectory', 'createDirectory'], defaultPath: os.homedir() });
    if (r.canceled || !r.filePaths[0]) return {};
    const pick = r.filePaths[0], to = path.basename(pick).toLowerCase() === 'jarvismemory' ? pick : path.join(pick, 'JarvisMemory');
    try {
      const m = await vault.moveTo(dataDir, to);
      if (m.same) return { msg: 'Already there.' };
      fs.writeFileSync(setFile, JSON.stringify({ ...readSet(), memoryDir: to }, null, 2));
      await memJob; await refreshMem();
      return { msg: m.error ? `Moved to ${to}, but the old folder couldn't be read, so I used my last copy (${m.seeded} memories).` : `Memory now lives in ${to}. The old folder is still there.` };
    } catch (e) { return { error: 'Could not use that folder, so nothing changed: ' + e.message }; }
  });
  ipcMain.handle('local:models', (_e, extra) => require('./local').models(typeof extra === 'string' ? extra.trim() : ''));
  ipcMain.handle('settings:set', (_e, s = {}) => {
    const next = readSet();
    if (typeof s.city === 'string') next.city = s.city.trim().slice(0, 80);
    if (typeof s.voiceId === 'string') {
      if (!/^[A-Za-z0-9]{0,40}$/.test(s.voiceId.trim())) return { error: 'That voice ID looks wrong.' };
      next.voiceId = s.voiceId.trim();
    }
    if (['claude', 'local'].includes(s.brain)) next.brain = s.brain;
    if (typeof s.hands === 'boolean') next.hands = s.hands;
    if (['gpu', 'cpu'].includes(s.stt)) next.stt = s.stt;
    if (typeof s.localUrl === 'string') {   // '' = back to the default (Ollama, qwen3:8b)
      if (s.localUrl && !/^https?:\/\/\S{1,200}$/.test(s.localUrl.trim())) return { error: 'That server address should start with http://' };
      next.localUrl = s.localUrl.trim(); next.localModel = String(s.localModel || '').replace(/[\x00-\x1f]/g, '').slice(0, 200);
    }
    fs.mkdirSync(dataDir, { recursive: true }); fs.writeFileSync(setFile, JSON.stringify(next, null, 2)); applySet(next);
    if (typeof s.key === 'string' && s.key.trim()) {
      if (!safeStorage.isEncryptionAvailable()) return { error: 'Windows encryption is unavailable.' };
      fs.writeFileSync(keyFile, safeStorage.encryptString(s.key.trim()));
      speech.eleven._key = undefined; speech.eleven.failed = false;
    }
    if (typeof s.nanoleafIp === 'string') next.nanoleafIp = s.nanoleafIp.trim().replace(/[^\d.]/g, '').slice(0, 15);
    if (typeof s.ptt === 'boolean') next.ptt = s.ptt;
    if (typeof s.pttKey === 'string' && /^[\w+]{1,40}$/.test(s.pttKey)) next.pttKey = s.pttKey;
    for (const k of ['spotifyClientId', 'twitchClientId']) if (typeof s[k] === 'string') next[k] = s[k].trim().replace(/[^\w-]/g, '').slice(0, 64);
    if (s.discord && typeof s.discord === 'object') next.discord = Object.fromEntries(['mute', 'deafen', 'leave'].map(k => [k, String(s.discord[k] || '').toLowerCase().replace(/[^a-z0-9+]/g, '').slice(0, 40)]));
    fs.writeFileSync(setFile, JSON.stringify(next, null, 2)); applyPtt(next);
    if (typeof s.twitchSecret === 'string' && s.twitchSecret.trim()) {
      if (!safeStorage.isEncryptionAvailable()) return { error: 'Windows encryption is unavailable.' };
      saveSecret(twSecretFile, { secret: s.twitchSecret.trim() });
    }
    if (s.clearKey) { try { fs.unlinkSync(keyFile); } catch {} speech.eleven._key = undefined; }
    return { ok: true, engine: speech.engine() };
  });
  // Clip Studio: file picker, probe, local Whisper captions, FFmpeg export with progress.
  ipcMain.handle('clips:pick', async () => {
    if (process.env.JARVIS_CLIP_TEST) { const file = process.env.JARVIS_CLIP_TEST; return { file, url: require('url').pathToFileURL(file).href, ...(await clips.probe(file)) }; }   // dev/test only
    const r = await dialog.showOpenDialog(win, { title: 'Choose a recording', properties: ['openFile'], defaultPath: path.join(os.homedir(), 'Videos'),
      filters: [{ name: 'Video', extensions: ['mp4', 'mkv', 'mov', 'webm', 'avi', 'flv'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    const file = r.filePaths[0];
    return { file, url: require('url').pathToFileURL(file).href, ...(await clips.probe(file)) };
  });
  ipcMain.handle('clips:caption', async (_e, { file, start, end }) => {
    try { return { captions: await clips.caption(file, start, end, await stt.load()) }; } catch (e) { return { error: e.message }; }
  });
  ipcMain.handle('clips:facecam', async (_e, { file, start, end }) => { try { return { cam: await clips.findFacecam(file, start, end) }; } catch (e) { return { error: e.message }; } });
  ipcMain.handle('clips:export', async (_e, opts) => {
    try { return { output: await clips.exportClip(opts, p => send('clips:progress', p)) }; } catch (e) { return { error: e.message }; }
  });
  ipcMain.handle('clips:moments', async (_e, file) => {
    try { return { moments: await clips.findMoments(file, await stt.load(), { onProgress: (p, s) => send('clips:status', { p, s }) }) }; }
    catch (e) { return { error: e.message }; }
  });
  ipcMain.handle('clips:download', async (_e, { url, section }) => {
    if (!section && /twitch\.tv\/videos\//i.test(url)) return { error: clipVod(String(url).trim()) };   // whole VOD: never download it all
    try {
      const file = await clips.download(String(url || '').trim(), { section, onProgress: p => send('clips:status', { p, s: 'downloading' }) });
      return { file, url: require('url').pathToFileURL(file).href, ...(await clips.probe(file)) };
    } catch (e) { return { error: e.message }; }
  });
  ipcMain.handle('clips:thumb', async (_e, { file, at, title }) => {
    try { return { output: await require('./thumbs').make({ title, video: file, at }) }; } catch (e) { return { error: e.message }; }
  });
  ipcMain.handle('clips:reveal', (_e, f) => { if (typeof f === 'string' && f.startsWith(clips.outDir())) shell.showItemInFolder(f); });
  ipcMain.handle('voice', (_e, on) => { if (typeof on === 'boolean') { voiceOn = on; if (!on) speech.cancel(); } return { on: voiceOn, engine: speech.engine() }; });
  // Hearing: renderer captures the mic (16 kHz mono float PCM), main transcribes locally.
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => cb(perm === 'media'));
  // He has paused: transcribe what there is so far. A plain, harmless command (instant.early) is acted on now instead of
  // waiting to be sure he has finished; otherwise the HUD keeps listening. wake: hands-free phrases must start with "Jarvis".
  ipcMain.handle('peek', async (_e, pcm, wake) => {
    try {
      const text = await stt.transcribe(pcm instanceof Float32Array ? pcm : new Float32Array(pcm));
      if (wake && !/^\s*(?:hey|ok|okay|yo)?[\s,]*jarvis\b/i.test(text)) return {};
      return !claude.busy && instant.early(plan(text)) ? { text: text.replace(/^\s*(?:hey|ok|okay|yo)?[\s,]*jarvis\b[\s,.!?:-]*/i, '') } : {};
    } catch { return {}; }
  });
  ipcMain.handle('transcribe', async (_e, pcm) => {
    try { return { text: await stt.transcribe(pcm instanceof Float32Array ? pcm : new Float32Array(pcm)) }; }
    catch (e) { return { error: String(e.message || e) }; }
  });
  setTimeout(() => stt.voice().then(v => console.log('[jarvis] hearing ready:', v.name), e => console.error('[jarvis] hearing failed:', e.message)), 4000);   // warm the model in the background
  globalShortcut.register('Control+Shift+Space', () => { show(); send('ptt'); });
  // Push-to-talk: globalShortcut has no key-up, so the renderer treats the key's auto-repeat as "still held".
  // ponytail: repeat-based hold detection; swap for a native key hook (uiohook-napi) if release lag bugs him.
  let pttKey = '';
  const applyPtt = s => {
    if (pttKey) globalShortcut.unregister(pttKey); pttKey = '';
    if (!s.ptt) return;
    try { if (globalShortcut.register(s.pttKey || 'Home', () => send('ptt-hold'))) pttKey = s.pttKey || 'Home'; } catch {}
  };
  applyPtt(readSet());
  app.on('will-quit', () => globalShortcut.unregisterAll());
  ipcMain.handle('say', (_e, text) => { if (typeof text === 'string') { say(text); } });

  tray = new Tray(nativeImage.createFromPath(path.join(res, 'jarvis_icon.ico')));
  tray.setToolTip('Jarvis');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Jarvis', click: show },
    { label: 'Stop', click: () => { claude.cancel(); send('ui', 'stop'); } },
    { type: 'separator' },
    { label: 'Talk (Ctrl+Shift+Space)', click: () => { show(); send('ptt'); } },
    { label: 'Hands board', click: () => openHands().catch(e => send('notice', e.message)) },
    { label: 'Toggle voice', click: () => send('ui', 'voice') },
    // The chat is resumed across restarts for ever; this starts a clean one (the memory vault is not touched).
    { label: 'New conversation', click: () => { claude.cancel(true); claude.sessionId = null; claude.localHistory = []; fs.rm(sessFile, { force: true }, () => {}); send('notice', 'Fresh conversation started, sir. Everything in my memory core is still there.'); } },
    { label: 'Toggle hands-free', click: () => send('ui', 'handsfree') },
    { type: 'separator' },
    { label: 'Update now', click: async () => send('notice', await updateNow()) },
    { label: 'Update automatically', type: 'checkbox', checked: autoUpdate(), click: i => fs.writeFileSync(setFile, JSON.stringify({ ...readSet(), autoUpdate: i.checked }, null, 2)) },
    { type: 'separator' },
    { label: 'Quit', click: () => { app.isQuitting = true; app.quit(); } },
  ]));
  tray.on('click', show);
  createWindow();
  recoverLog('started ' + require('../../package.json').version + (process.argv.slice(1).join(' ') ? ' ' + process.argv.slice(1).join(' ') : ''));
}).catch(e => recoverLog('startup failed: ' + (e?.stack || e)));
function cpuTimes() {
  let busy = 0, total = 0; const cores = [];
  for (const c of os.cpus()) {
    const t = c.times, sum = t.user + t.nice + t.sys + t.idle + t.irq;
    total += sum; busy += sum - t.idle; cores.push({ busy: sum - t.idle, total: sum });
  }
  return { busy, total, cores };
}
// Asked in the background, one question at a time per drive: a sync call here froze the whole app when a drive was failing.
// C: plus the drive his memory is on, nothing else.
const diskC = {};
function disks() {
  for (const d of new Set(['C:\\', path.parse(vault.root()).root.toUpperCase()])) {
    const c = diskC[d] ||= { at: 0 };
    if (c.busy || Date.now() - c.at < 30000) continue;   // disk space barely moves: every 30 s, not on every 1.5 s stats poll
    c.busy = true;
    fs.statfs(d, (e, s) => { c.busy = false; c.at = Date.now(); const tot = e ? 0 : s.blocks * s.bsize;
      c.v = e ? null : { name: d[0], used: Math.round(100 * (1 - s.bavail / s.blocks)), totalGB: Math.round(tot / 2 ** 30) }; });
  }
  return Object.values(diskC).map(c => c.v).filter(Boolean);
}
app.on('before-quit', () => { app.isQuitting = true; claude.cancel(true); });
