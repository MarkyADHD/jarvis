// The projector window: looks at the wall through a camera (stripes, about fifteen seconds, only when asked), then draws Jarvis
// in the clear space. Black is no light, so everything he should keep off is painted black last. See wallmap.js for the sums.
S.booted = true; S.bootAt = -1e4;
const SETTLE = 220;   // ms before believing the camera has caught up with the projector; raise it if scans fail on a slow projector
const video = $('cam'), stripes = $('stripes'), back = $('back'), mask = $('mask'), nap = ms => new Promise(r => setTimeout(r, ms));
let map = null, place = null, lines = new Map(), pointing = null, numbersUntil = 0, busy = false;

// ---------- looking ----------
const shot = document.createElement('canvas'), sg = shot.getContext('2d', { willReadFrequently: true });
function grab(w = Math.min(960, video.videoWidth)) {
  shot.width = w; shot.height = Math.round(w * video.videoHeight / video.videoWidth); sg.drawImage(video, 0, 0, shot.width, shot.height);
  return sg.getImageData(0, 0, shot.width, shot.height).data;
}
const apart = (a, b, step = 388) => { let t = 0, n = 0; for (let i = 0; i < a.length; i += step) { t += Math.abs(a[i + 1] - b[i + 1]); n++; } return t / n; };   // average change in brightness
// Waits for the camera to show the new picture and its automatic exposure to stop moving, then takes it.
async function still() {
  await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); await nap(SETTLE);
  let was = grab(320); for (let i = 0; i < 12; i++) { await nap(60); const now = grab(320); if (apart(was, now, 44) < 1.6) break; was = now; }
  // Three pictures averaged: a third of the grain.
  const sum = Float32Array.from(grab()); for (let i = 0; i < 2; i++) { await nap(35); const f = grab(); for (let k = 0; k < sum.length; k++) sum[k] += f[k]; }
  for (let k = 0; k < sum.length; k++) sum[k] /= 3; return sum;
}
function paint(p) {   // a pattern, or a plain grey level
  const g = stripes.getContext('2d'); stripes.width = COLS; stripes.height = ROWS; stripes.hidden = false;
  if (typeof p === 'number') { g.fillStyle = `rgb(${p},${p},${p})`; return g.fillRect(0, 0, COLS, ROWS); }
  g.fillStyle = '#000'; g.fillRect(0, 0, COLS, ROWS); g.fillStyle = '#fff';
  for (let k = 0; k < (p.axis === 'x' ? COLS : ROWS); k++) if (lit(p, k, k)) p.axis === 'x' ? g.fillRect(k, 0, 1, ROWS) : g.fillRect(0, k, COLS, 1);
}
const shut = () => { video.srcObject?.getTracks().forEach(t => t.stop()); video.srcObject = null; };
async function open(deviceId) {
  shut(); video.srcObject = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } } });
  await video.play(); for (let i = 0; i < 60 && !video.videoWidth; i++) await nap(50);
  if (!video.videoWidth) throw new Error('no picture');
}
// Which camera is looking at the wall? The one whose picture changes when the projector flashes. Nobody has to choose.
async function rightCamera() {
  (await navigator.mediaDevices.getUserMedia({ video: true })).getTracks().forEach(t => t.stop());   // cameras have no ids until one has been allowed
  let ids = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput').map(d => d.deviceId), last = ''; try { last = localStorage.getItem('jarvis.wallcam'); } catch {}
  ids = ids.sort((a, b) => (b === last) - (a === last)); let best = null, most = 6;
  for (const id of ids) {
    try { paint(0); await open(id); await nap(700); const dark = await still(); paint(255); const d = apart(dark, await still()); if (d > most) { most = d; best = id; } if (id === last && d > 15) break; } catch {}   // in use by OBS, or not a real camera
  }
  if (!best) throw new Error(ids.length ? 'no camera here notices the projector. Point one at the wall so it sees the whole picture, turn the lights down, and close anything else using it (OBS)' : 'there is no camera');
  try { localStorage.setItem('jarvis.wallcam', best); } catch {} if (video.srcObject?.getVideoTracks()[0].getSettings().deviceId !== best) { await open(best); await nap(700); }
}
const WHY = { NotFoundError: 'there is no camera. He needs a webcam pointed at the wall', NotAllowedError: 'Windows is blocking the camera: Settings, Privacy, Camera, let desktop apps use it', NotReadableError: 'something else is using the camera, probably OBS' };
async function withCamera(f) {
  if (busy) throw new Error('already looking at the wall'); busy = true;
  try { await rightCamera(); return await f(); } catch (e) { throw new Error(WHY[e.name] || e.message); } finally { shut(); stripes.hidden = true; busy = false; }
}
const scan = old => withCamera(async () => {
  let s; paint(128); await still();   // half light, as all the patterns are, so the exposure has settled
  for (let i = 0; i < PATTERNS.length; i += 2) {
    paint(PATTERNS[i]); const a = await still(); paint(PATTERNS[i + 1]); const b = await still();
    s ||= new Scan(shot.width, shot.height); s.add(PATTERNS[i], a, b);
  }
  const m = s.finish(); keepNames(m.items, old?.items); show(m); numbersUntil = Date.now() + 120000; return { map: m };
});
// The wall as the camera sees it, with the things numbered, so a brain that can see can say what they are.
const look = () => withCamera(async () => {
  if (!map) throw new Error('scan the wall first');
  paint(200); await still(); grab(Math.min(1280, video.videoWidth)); const w = shot.width, h = shot.height;
  sg.font = `bold ${Math.round(h / 22)}px sans-serif`; sg.lineWidth = 3; sg.textBaseline = 'top';
  for (const it of map.items) {
    const c = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([a, b]) => through(map.cam, (it.x + a * it.w) / COLS, (it.y + b * it.h) / ROWS)).map(([x, y]) => [x * w, y * h]);
    sg.strokeStyle = '#f0f'; sg.beginPath(); c.forEach(p => sg.lineTo(...p)); sg.closePath(); sg.stroke();
    const t = ` ${it.id} `, [x, y] = c[0]; sg.fillStyle = '#f0f'; sg.fillRect(x, y, sg.measureText(t).width, h / 20); sg.fillStyle = '#fff'; sg.fillText(t, x, y + 2);
  }
  return { img: shot.toDataURL('image/jpeg', 0.85).split(',')[1] };
});

// ---------- drawing ----------
const px = b => ({ x: b.x * innerWidth / COLS, y: b.y * innerHeight / ROWS, w: b.w * innerWidth / COLS, h: b.h * innerHeight / ROWS });
function show(m) {
  map = m; const r = rooms(m.clear, 3); place = { core: r.core && px(r.core) }; lines = new Map(m.items.map(i => [i.id, outline(i.cells)]));
  const c = $('reactor'); c.hidden = !place.core; if (place.core) Object.assign(c.style, { left: place.core.x + 'px', top: place.core.y + 'px', width: place.core.w + 'px', height: place.core.h + 'px' });
  // His words get the biggest box, then the clock, then what's next.
  ['said', 'clock', 'next'].forEach((id, k) => {
    const el = $(id), b = r.boxes[k] && px(r.boxes[k]); el.hidden = !b; if (!b) return;
    Object.assign(el.style, { left: b.x + 'px', top: b.y + 'px', width: b.w + 'px', height: b.h + 'px', fontSize: Math.min(b.h / (id === 'said' ? 6.5 : 5), b.w / ({ said: 20, clock: 15, next: 12 }[id])) + 'px' });
  });
  const { g, w, h } = fit(mask); g.clearRect(0, 0, w, h); g.fillStyle = '#000';   // nothing lands on things, or where the camera can't see
  const cw = w / COLS, ch = h / ROWS;
  g.lineWidth = cw * 0.4; for (const ls of lines.values()) { g.beginPath(); for (const l of ls) { l.forEach(([x, y], k) => g[k ? 'lineTo' : 'moveTo'](x * cw, y * ch)); g.closePath(); } g.fill('evenodd'); g.stroke(); }
  for (let i = 0; i < m.clear.length; i++) { const x = i % COLS, y = Math.floor(i / COLS), [a, b] = through(m.cam, (x + .5) / COLS, (y + .5) / ROWS); if (a < 0 || a > 1 || b < 0 || b > 1) g.fillRect(x * cw, y * ch, cw + 1, ch + 1); }
}
function drawBack(t) {
  const { g, w, h } = fit(back), cw = w / COLS, ch = h / ROWS, s = t / 1000; g.clearRect(0, 0, w, h); if (!map) return;
  if (pointing && Date.now() > pointing.until) pointing = null;
  for (const it of map.items) {
    const hit = pointing?.id === it.id, beat = 0.5 + 0.5 * Math.sin(s * (hit ? 7 : 1.1) + it.id), col = hit ? C.amber : C.cyan;
    g.strokeStyle = rgba(col, hit ? 0.6 + 0.4 * beat : 0.35 + 0.25 * beat + S.energy * 0.3); g.lineWidth = hit ? cw * 1.5 : cw * 0.9; g.shadowBlur = hit ? 40 : 18; g.shadowColor = col; g.lineJoin = 'round';
    for (const l of lines.get(it.id)) { g.beginPath(); l.forEach(([x, y]) => g.lineTo(x * cw, y * ch)); g.closePath(); g.stroke(); }
    g.shadowBlur = 0;
    const word = hit ? it.name || `Number ${it.id}` : !it.name && Date.now() < numbersUntil ? String(it.id) : '';
    if (word) {   // above it, or below when there's no room
      const f = ch * (hit ? 1.9 : 1.6), cx = clamp((it.x + it.w / 2) * cw, w * .06, w * .94), up = it.y > 2; g.font = `600 ${f}px Kumbh, sans-serif`; g.textAlign = 'center'; g.textBaseline = up ? 'bottom' : 'top'; g.fillStyle = hit ? C.amber : C.white;
      g.fillText(word, cx, up ? (it.y - .8) * ch : (it.y + it.h + .8) * ch);
    }
    if (hit && place.core) {   // a beam from the reactor to it
      const c = place.core, x0 = c.x + c.w / 2, y0 = c.y + c.h / 2, x1 = (it.x + it.w / 2) * cw, y1 = (it.y + it.h / 2) * ch, d = Math.hypot(x1 - x0, y1 - y0) || 1, r = Math.min(c.w, c.h) * .38;
      g.setLineDash([cw, cw * .6]); g.lineDashOffset = -s * cw * 6; g.lineWidth = 4; g.strokeStyle = rgba(C.amber, .9); g.beginPath(); g.moveTo(x0 + (x1 - x0) / d * r, y0 + (y1 - y0) / d * r); g.lineTo(x1, y1); g.stroke(); g.setLineDash([]);
    }
  }
}
function frame(t) { requestAnimationFrame(frame); if (busy || !map) return; drawBack(t); if (place.core) drawReactor(t); }
requestAnimationFrame(frame);

// ---------- what is going on ----------
let words = '', fresh = true;
const say = t => { words = t; $('said').querySelector('span').textContent = t.slice(-600); };
jarvis.onDelta(t => { if (fresh) { words = ''; fresh = false; S.mode = 'speaking'; } say(words + t); });
jarvis.onDone(r => { fresh = true; if (r?.text) say(r.text); S.mode = 'idle'; });
jarvis.onReminder(r => say('Reminder: ' + r.text));
jarvis.onNotice(t => say(t));
jarvis.onCore(c => { S.mode = c?.mode || 'idle'; S.mouth = c?.mouth || { open: 0, wide: 0, teeth: 0 }; S.energy = Math.max(S.energy, c?.energy || 0); });
const theme = () => document.documentElement.style.setProperty('--c', C.cyan); theme(); addEventListener('storage', theme);
const hm = d => new Date(d).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
function clock() { const n = new Date(); $('clock').querySelector('b').textContent = hm(n); $('clock').querySelector('span').textContent = n.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' }); }
async function agenda() {
  const l = await jarvis.agenda().catch(() => []) || [], today = new Date().toDateString();
  $('next').querySelector('div').replaceChildren(...(l.length ? l.slice(0, 3).map(x => `${new Date(x.at).toDateString() === today ? '' : new Date(x.at).toLocaleDateString([], { weekday: 'short' }) + ' '}${hm(x.at)}  ${x.text}`) : ['Nothing coming up']).map(t => Object.assign(document.createElement('div'), { textContent: t })));
}
clock(); agenda(); setInterval(clock, 5000); setInterval(agenda, 60000); say('At your service.');

jarvis.onWall(async r => {
  let out = {};
  try {
    if (r.do === 'show' || r.do === 'names') { show(r.map); if (r.do === 'names') numbersUntil = 0; }
    if (r.do === 'scan') out = await scan(r.old); if (r.do === 'look') out = await look();
    if (r.do === 'point') pointing = { id: r.item, until: Date.now() + 12000 };
  } catch (e) { out = { error: e.message }; }
  jarvis.wallReply(r.id, out);
});
