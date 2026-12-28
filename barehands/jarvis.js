// Jarvis's look on the board: his reactor as the ring, his icons, and what his app tells the board while it is open in the
// Barehands tab. With jarvis.css this is Jarvis's own work, not part of barehands. Copyright (c) 2026 MarkyADHD, MIT licence
// like the rest of Jarvis. The reactor is the one in src/renderer/core.js, cut down to a 440 px card.
const Jarvis = (() => {
  const TAU = Math.PI * 2, rad = d => d * Math.PI / 180;
  const LOOK = {   // same colours as src/renderer/theme.js
    default: { cyan: '53,214,255', cyan2: '127,231,255', blue: '42,159,224', hi: '70,190,255', amber: '255,169,40', gold: '255,210,63', white: '234,252,255', glow: '143,227,255', core: ['12,42,59', '1,7,12'] },
    vice: { cyan: '255,62,165', cyan2: '255,154,213', blue: '37,226,230', hi: '95,245,240', amber: '255,138,61', gold: '255,207,92', white: '255,240,249', glow: '255,176,221', core: ['58,13,64', '11,2,18'] },
  };
  const svg = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
  const icons = { dir0: svg('M9 5l7 7-7 7'), dir1: svg('M5 9l7 7 7-7'), note: svg('M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5'), prop: svg('M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.500l8 4.500 8-4.500M12 12v9') };
  const root = document.documentElement;
  let live = null, heat = 0;   // live: { mode, energy } straight from the app, several times a second

  if (parent !== window) {
    root.classList.add('intab');
    addEventListener('message', e => {
      const m = e.data; if (e.source !== parent || !m || typeof m.mode !== 'string') return;
      live = { mode: m.mode, energy: Math.min(1.3, +m.energy || 0) }; root.classList.toggle('vice', !!m.vice);
    });
  }

  // x: a 2D context with 440 x 440 units. state: idle | listening | thinking | speaking, amp: his voice, 0 to 1.
  function reactor(x, state, amp, name) {
    if (live) { state = live.mode; amp = live.energy; }
    const C = LOOK[root.classList.contains('vice') ? 'vice' : 'default'], c = (k, a) => `rgba(${C[k]},${a})`, s = Date.now() / 1000, R = 186;   // the clock, so the OBS copy turns in step
    heat += ((state === 'thinking' ? 1 : state === 'speaking' ? .7 : state === 'listening' ? .4 : 0) - heat) * .05;
    const pulse = .5 + .5 * Math.sin(s * (state === 'idle' ? 1.2 : 5));
    const arc = (r, a, b, w, col, glow = 0) => { x.beginPath(); x.arc(0, 0, r, a, b); x.lineWidth = w; x.strokeStyle = col; x.shadowBlur = glow; x.shadowColor = col; x.stroke(); x.shadowBlur = 0; };
    const turn = (a, f) => { x.save(); x.rotate(a); f(); x.restore(); };
    x.clearRect(0, 0, 440, 440); x.save(); x.translate(220, 220);
    // halo and dark core, thin enough to see the room through
    const halo = x.createRadialGradient(0, 0, R * .5, 0, 0, 218); halo.addColorStop(0, c('blue', .3 + amp * .3)); halo.addColorStop(1, c('blue', 0));
    x.fillStyle = halo; x.beginPath(); x.arc(0, 0, 218, 0, TAU); x.fill();
    const core = x.createRadialGradient(0, 0, 0, 0, 0, R * .6); core.addColorStop(0, `rgba(${C.core[0]},.72)`); core.addColorStop(1, `rgba(${C.core[1]},.82)`);
    x.fillStyle = core; x.beginPath(); x.arc(0, 0, R * .6, 0, TAU); x.fill();
    // broken outer ring with notches, and the fine ticks
    turn(s * .05, () => { for (let i = 0; i < 6; i++) { const a = i * TAU / 6; arc(R, a + rad(4), a + rad(50), 2.5, c('cyan', 1), 10); turn(a + rad(55), () => { x.fillStyle = c('cyan', 1); x.fillRect(R - 6, -2.5, 12, 5); }); } });
    turn(-s * .08, () => { for (let i = 0; i < 120; i++) { const big = i % 5 === 0; x.fillStyle = c('cyan', big ? .95 : .4); turn(i * TAU / 120, () => x.fillRect(R * .9, -.7, big ? 9 : 5, big ? 2 : 1.2)); } });
    // the segmented band with its gold lights
    turn(Math.sin(s * .15) * .08, () => {
      const r0 = R * .71, r1 = R * .86, A = rad(80), B = rad(380), g = x.createRadialGradient(0, 0, r0, 0, 0, r1);
      g.addColorStop(0, c('blue', .6)); g.addColorStop(.5, c('hi', Math.min(1, .82 + amp * .3))); g.addColorStop(1, c('blue', .55));
      x.beginPath(); x.arc(0, 0, r1, A, B); x.arc(0, 0, r0, B, A, true); x.closePath(); x.fillStyle = g; x.shadowBlur = 18 + amp * 34; x.shadowColor = c('blue', 1); x.fill(); x.shadowBlur = 0;
      for (let a = 80; a <= 380; a += 7.5) turn(rad(a), () => { x.fillStyle = `rgba(${C.core[1]},.75)`; x.fillRect(r0, -1, r1 - r0, 2); });
      if (heat > .05) { const at = A + s * .9 % 1 * (B - A); for (let i = 0; i < 6; i++) arc((r0 + r1) / 2, Math.max(A, at - (i + 1) * .07), Math.max(A, at - i * .07), r1 - r0, c('white', .6 * heat * (1 - i / 6))); }
      arc(r1 + 3, A, B, 1.5, c('cyan', 1), 6); arc(r0 - 3, A, B, 1, c('cyan', .6));
      for (let i = 0; i < 5; i++) { const a = rad(-112 + i * 11), on = heat > .1 ? (Math.floor(s * 8) % 5 === i ? 1 : .35) : .65 + .35 * pulse; x.fillStyle = c('gold', on); x.shadowBlur = 9; x.shadowColor = c('gold', 1); x.beginPath(); x.arc(Math.cos(a) * R * .785, Math.sin(a) * R * .785, 3.4, 0, TAU); x.fill(); x.shadowBlur = 0; }
    });
    arc(R * .665, rad(148), rad(212), 3.5, c('amber', 1), 10);
    arc(R * .615, 0, TAU, 2.5, c('cyan', 1), 10 + amp * 26);
    if (amp > .02 || heat > .05) {   // his voice, round the core
      x.beginPath();
      for (let i = 0; i <= 160; i++) { const a = i * TAU / 160, r = R * .64 + (Math.sin(a * 11 + s * 13) * Math.sin(a * 5 - s * 7) + .4 * Math.sin(a * 23 + s * 21)) * (amp * .06 + heat * .012) * R; x.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
      x.strokeStyle = c('cyan2', Math.min(1, amp + heat * .5)); x.lineWidth = 1.5; x.stroke();
    }
    turn(s * .2, () => { x.setLineDash([2, 6]); arc(R * .52, 0, TAU, 1, c('cyan', .45)); x.setLineDash([]); });
    const label = name.length < 9 ? name.toUpperCase().split('').join('.') + '.' : name.toUpperCase();
    x.textAlign = 'center'; x.textBaseline = 'middle';
    let px = 34; do x.font = `600 ${px}px Kumbh, "Segoe UI", sans-serif`; while (x.measureText(label).width > R * 1.02 && --px > 12);
    const g = x.createLinearGradient(0, -px / 2, 0, px / 2); g.addColorStop(0, '#fff'); g.addColorStop(1, c('glow', 1));
    x.shadowBlur = 14 + pulse * 8 + amp * 20; x.shadowColor = c('cyan', 1); x.fillStyle = g; x.fillText(label, 0, -3); x.shadowBlur = 0;
    x.font = '500 13px Kumbh, "Segoe UI", sans-serif'; x.fillStyle = c('cyan2', .95);
    x.fillText({ listening: 'Listening', thinking: 'Thinking', speaking: 'Speaking' }[state] || 'Pinch me', 0, px * .85 + 4);
    x.restore();
  }
  return { reactor, icons };
})();
