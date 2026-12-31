// Camera mode: a live picture in the middle of the HUD that Jarvis can look at. Works on the PC (webcam) and the phone (its
// own cameras), each device using its own. One still goes to Claude when his words are about something he's showing, never a
// constant feed: every picture costs some of his Claude plan. Nothing is saved by the app.

if (typeof module !== 'undefined') require('../main/name');   // His: what he is called
// What he said about the camera, if anything. -> { turn: 'on'|'off'|'flip', rest } | { look: true } | {}
const CAM = '(?:the |your |my )?(?:camera|webcam)(?: mode)?', CAM_END = '(?=$|[\\s,.!?]*(?:$|(?:and|then|so|please|sir|mate|now|for me)\\b|[,.!?]))';
const CAM_TURNS = [
  ['off', new RegExp(`^(?:(?:turn|switch|shut) (?:off ${CAM}|${CAM} off)|(?:stop|close|end|exit|leave|kill|disable) ${CAM}|${CAM} off|close your eyes|stop (?:looking|watching)(?: at me)?)${CAM_END}`, 'i')],
  ['on', new RegExp(`^(?:(?:turn|switch|put) (?:on ${CAM}|${CAM} on)|(?:start|open|enable|enter|activate|go (?:in)?to) ${CAM}|${CAM}(?: on)?|open your eyes)${CAM_END}`, 'i')],
  ['flip', new RegExp(`^(?:(?:flip|switch|swap|change) (?:the |your |my )?(?:camera|webcam)s?(?: (?:a|)round| over)?|turn (?:the |your |my )?camera (?:a|)round|(?:use )?(?:the )?(?:other|next|front|back) camera)${CAM_END}`, 'i')],
];
// "that" on its own is mostly chat ("that's funny"), so it only counts in a question about a thing.
const CAM_LOOK = /\b(?:look(?:s|ing)?|see|watch|show(?:ing)? you|hold(?:ing)?|wearing|camera|picture|photo|in front of|behind me|label|colou?rs?|this|these|(?:what(?:'s| is| are|s)?|is|are|does|do|read) (?:that|those|it say)|how many|my (?:face|hair|hands?|outfit|shirt|top|jacket|shoes|room|desk|setup))\b|^(?:and |how about |what about )?now\b.{0,12}$/i;
const CAM_NOT = /\b(?:screen|monitor|window|tab|website|song|track|album|playing|volume|this (?:morning|afternoon|evening|week|weekend|month|year|time)|let's see|see you|i see)\b/i;   // about something else
function camAsk(text) {
  let t = His.strip(text).trim();
  for (let p; p !== t;) { p = t; t = t.replace(/^(?:hey|ok|okay|yo|jarvis|please|(?:can|could|would|will) you|just)\b[\s,.!]*/i, ''); }
  for (const [turn, r] of CAM_TURNS) {
    const m = r.exec(t); if (!m) continue;
    const rest = t.slice(m[0].length).replace(/^[\s,.!?]*(?:(?:and|then|so|please|sir|mate|for me|now)\b[\s,.!?]*)*/i, '').trim();
    return { turn, rest };
  }
  return CAM_LOOK.test(t) && !CAM_NOT.test(t) ? { look: true } : {};
}

const Cam = typeof document === 'undefined' ? null : (() => {
  const v = $('camV'), box = $('cam'), IDLE = 5 * 60000, sleep = ms => new Promise(r => setTimeout(r, ms));
  const DARK = 900;   // ms a webcam needs after switching on before the picture is bright and sharp; raise it if first looks come out dark
  let stream = null, opening = null, since = 0, idle, front = false, deviceId = '';
  try { deviceId = localStorage.getItem('jarvis.camera') || ''; } catch {}
  const WHY = {
    NotAllowedError: () => window.PHONE ? 'Your phone is blocking the camera. Allow it for this page, then try again.' : 'Windows is blocking the camera. Turn on camera access for desktop apps in Windows Settings, Privacy, Camera.',
    NotFoundError: () => "I can't find a camera. Plug one in and try again.",
    NotReadableError: () => 'Something else is using that camera, probably OBS or your streaming software. Close it there, or say "switch camera" to use another one.',
  };
  const list = async () => (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
  const touch = () => { clearTimeout(idle); idle = setTimeout(() => { off(); add('err', 'Camera switched off: nothing to look at for 5 minutes.'); }, IDLE); };
  function shown(yes) {
    document.body.classList.toggle('cam', yes); box.hidden = !yes;
    $('camDot').className = 'dot' + (yes ? ' rec' : ''); $('camLbl').textContent = yes ? 'Camera on' : 'Camera'; $('camChip').setAttribute('aria-pressed', yes);
  }
  function off() {
    opening = null; clearTimeout(idle); stream?.getTracks().forEach(t => { t.onended = null; t.stop(); }); stream = null; v.srcObject = null; shown(false);
  }
  // Resolves once there is a picture; throws with a sentence he can act on.
  function on(flip) {
    if (!flip && (stream || opening)) return opening || Promise.resolve();
    const mine = opening = (async () => {
      let s;
      try {
        if (!navigator.mediaDevices) throw new Error('The camera needs the secure phone address: run "tailscale serve --bg 8792" on the PC and open the link it gives you.');
        if (flip && window.PHONE) front = !front;
        else if (flip) { const ds = await list(); if (ds.length < 2) throw new Error("That's the only camera I can find."); deviceId = ds[(ds.findIndex(d => d.deviceId === deviceId) + 1) % ds.length].deviceId; }
        stream?.getTracks().forEach(t => { t.onended = null; t.stop(); }); stream = null;   // phones can't have both cameras open
        s = await navigator.mediaDevices.getUserMedia({ video: { ...(window.PHONE ? { facingMode: front ? 'user' : 'environment' } : deviceId ? { deviceId } : {}), width: { ideal: 1920 }, height: { ideal: window.PHONE ? 1440 : 1080 } } });
        if (opening !== mine) throw 0;
        stream = s; v.srcObject = s; v.play().catch(() => {});
        for (let i = 0; i < 100 && v.readyState < 2; i++) await sleep(50);
        if (opening !== mine) throw 0;
        if (v.readyState < 2) throw new Error('The camera switched on but sent no picture. If it has a cover or a power button, check that.');
      } catch (e) {
        s?.getTracks().forEach(t => t.stop());
        if (opening !== mine) throw Object.assign(new Error('cancelled'), { quiet: true });   // switched off or changed meanwhile
        const only = /only camera/.test(e.message) && stream; if (only) opening = null; else off();
        throw new Error(WHY[e.name]?.() || (e.name === 'Error' ? e.message : 'The camera would not start: ' + e.message));
      }
      const t = s.getVideoTracks()[0]; since = performance.now(); opening = null;
      if (!window.PHONE) { deviceId = t.getSettings().deviceId || deviceId; try { localStorage.setItem('jarvis.camera', deviceId); } catch {} }
      t.onended = () => { off(); add('err', 'The camera was unplugged or taken by something else.'); };
      $('camFrame').title = t.label; shown(true); touch();
    })();
    return mine;
  }
  v.onresize = () => $('camFrame').style.setProperty('--ar', v.videoWidth / v.videoHeight || 1.78);   // also when a phone is turned
  // One still, as JPEG base64.
  async function frame() {
    await opening; if (!stream) throw new Error('the camera is off');
    await sleep(Math.max(0, since + DARK - performance.now()));
    if (!stream || !v.videoWidth) throw new Error('the camera is off');
    touch(); box.classList.remove('snap'); void box.offsetWidth; box.classList.add('snap');
    return toJpeg(v, v.videoWidth, v.videoHeight).split(',')[1];
  }
  const tell = async t => { add('jarvis', await jarvis.say(t) || t); setMode('idle', 'Standing by'); };
  // Called with everything he says or types. -> { done } handled here | { text, img, mode } to pass on to Claude.
  async function hear(text, hasFiles) {
    const a = camAsk(text);
    if (a.turn) {
      if (a.turn === 'off') { const was = stream || opening; off(); if (a.rest) return { text: a.rest }; tell(was ? "Camera's off, sir." : 'It was already off, sir.'); return { done: true }; }
      try { await on(a.turn === 'flip'); } catch (e) { if (e.quiet) setMode('idle', 'Standing by'); else tell(e.message); return { done: true }; }
      if (!a.rest) { tell(a.turn === 'flip' ? 'Switched, sir.' : 'Eyes open, sir. Show me something.'); return { done: true }; }
    }
    if (!stream && !opening) return {};
    const said = a.rest || text; touch();
    if (hasFiles || !(a.look || a.turn)) return { text: said, mode: 'on' };
    try { return { text: said, img: await frame(), mode: 'look' }; } catch { return { text: said }; }
  }
  const click = async flip => { try { await on(flip); } catch (e) { if (!e.quiet) add('err', e.message); } };
  $('camChip').onclick = () => (stream || opening ? off() : click()); $('camOff').onclick = off; $('camFlip').onclick = () => click(true);
  // Never left on where he can't see that it is on.
  jarvis.onAnim(a => { if (a === 'off') off(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && window.PHONE) off(); });
  // Claude asking (pc.js camera on|off|look): only the device he last spoke from answers.
  jarvis.onCamera?.(async r => {
    if (!!r.phone !== !!window.PHONE) return;
    let out = {};
    try { if (r.do === 'on') await on(); if (r.do === 'off') off(); else out.img = await frame(); } catch (e) { out = { error: e.message }; }
    jarvis.cameraReply(r.id, out);
  });
  return { on, off, frame, hear, active: () => !!stream };
})();
if (typeof module !== 'undefined') module.exports = { camAsk };
