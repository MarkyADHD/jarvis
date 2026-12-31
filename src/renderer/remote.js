// Phone shim: gives the real HUD a window.jarvis that talks to the PC over HTTP (see src/main/phone.js).
// Loaded only when phone.js serves hud.html; the desktop app uses preload.js instead.
(() => {
  window.PHONE = true;
  const revive = (_k, v) => v && v.type === 'Buffer' && Array.isArray(v.data) ? new Uint8Array(v.data) : v;
  const call = ch => async (...args) => {
    args = args.map(a => a instanceof Float32Array ? Array.from(a) : a);
    const r = await fetch('/api', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ch, args }) });
    return JSON.parse(await r.text() || 'null', revive);
  };
  const subs = {};
  const on = ch => f => (subs[ch] = subs[ch] || []).push(f);
  (async function listen() {
    try {
      const r = await fetch('/events');
      const rd = r.body.getReader(), dec = new TextDecoder(); let buf = '';
      for (;;) {
        const { value, done } = await rd.read(); if (done) break;
        buf += dec.decode(value, { stream: true });
        let i; while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i); buf = buf.slice(i + 1); if (!line) continue;
          const { ch, a } = JSON.parse(line, revive); (subs[ch] || []).forEach(f => f(a));
        }
      }
    } catch {}
    setTimeout(listen, 2000);   // reconnect after sleep / network change
  })();
  // Buzz this phone (sw.js shows it, src/main/push.js sends it). buzz() = is it on; buzz(true/false) = switch; answers { on, msg }.
  const key = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  const buzz = async want => {
    if (!isSecureContext) return { on: false, msg: 'Open ' + His.name + ' by its https address first (the one ending in ts.net).' };
    if (!('PushManager' in window)) return { on: false, msg: /iPhone|iPad|Mac/.test(navigator.userAgent) ? 'On an iPhone: tap Share, then Add to Home Screen, open ' + His.name + ' from there and try again.' : 'This browser can\'t do notifications. Try Chrome.' };
    // Asked before anything else is waited for: iPhones only allow it straight from the tap.
    if (want && await Notification.requestPermission() !== 'granted') return { on: false, msg: 'Notifications are blocked for ' + His.name + '. Allow them in your phone\'s settings, then try again.' };
    const reg = await navigator.serviceWorker.register('sw.js'), old = await reg.pushManager.getSubscription();
    if (want === undefined) return { on: !!old && Notification.permission === 'granted' };
    if (old) { await call('push:remove')(old.endpoint); await old.unsubscribe(); }   // also when switching on: the PC may have a new key
    if (!want) return { on: false, msg: 'This phone won\'t buzz any more.' };
    await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key((await call('push:key')()).key) });
    const r = await call('push:add')(sub.toJSON());
    if (r?.error) { await sub.unsubscribe(); return { on: false, msg: r.error }; }
    return { on: true, msg: 'Done. A test buzz is on its way.' };
  };
  window.jarvis = {
    buzz,
    status: call('status'), history: call('history'), send: call('send'), cancel: call('cancel'), stats: call('stats'),
    memories: call('memories'), agenda: call('agenda'), voice: call('voice'), say: call('say'), transcribe: call('transcribe'), peek: call('peek'),
    brainPlan: call('brain:plan'), brainSetup: call('brain:setup'), brainClaude: call('brain:claude'), onBrainSetup: on('brain-setup'), localModels: call('local:models'), getSettings: call('settings:get'), setSettings: call('settings:set'), connect: w => call('connect:' + w)(),
    jobs: call('jobs'), jobDo: call('jobs:do'), onJob: on('job'), onJobs: on('jobs'),
    quick: call('pc:quick'), core: () => {},
    onAudio: on('audio'), onTool: on('tool'), onReminder: on('reminder'), onUi: on('ui'), onNowPlaying: on('nowplaying'),
    onNotice: on('notice'), onTwitch: on('twitch'), onPtt: on('ptt'), onAnim: on('anim'), onPttHold: on('ptt-hold'),
    onDelta: on('delta'), onCore: on('core'), onDone: on('done'), onWork: on('work'), onName: on('name'), onPicture: on('picture'), picture: call('picture'), onCamera: on('camera'), cameraReply: call('camera:reply'),
  };
})();
