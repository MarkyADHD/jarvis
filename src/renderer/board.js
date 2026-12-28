// The Barehands tab: the hand-tracked board (barehands/, a program of its own on this PC) fills the window behind his clock,
// buttons and talk bar. Its camera runs only while the tab is open. Works the same on every brain.
const Board = (() => {
  const box = $('board'), chip = $('boardChip'), HOME = 'http://127.0.0.1:8794';
  let view = null, want = false;
  function show() {
    document.body.classList.toggle('board', !!view); box.hidden = !view; chip.setAttribute('aria-pressed', !!view);
    $('boardDot').className = 'dot' + (view ? ' rec' : want ? ' warn' : ''); $('boardLbl').textContent = view ? 'Close board' : want ? 'Opening' : 'Barehands';
  }
  async function on() {
    if (want) return; want = true; show();
    const r = await jarvis.board(true).catch(e => ({ error: e.message }));
    if (!want) return;                                    // closed again while it was starting
    if (r.error) { want = false; show(); add('err', r.error); return; }
    Cam.off();                                            // one camera picture at a time
    view = document.createElement('iframe'); view.title = 'Barehands board'; view.allow = 'camera'; view.src = HOME + '/stage.html';
    box.append(view); show();
    $('reactor').width = 0;                               // not drawn meanwhile: main.js would take an old empty one for a black screen and reload. drawReactor sizes it again
  }
  function off() { if (!want) return; want = false; view?.remove(); view = null; show(); jarvis.board(false); }
  // His mood, voice and colours for the reactor on the board.
  setInterval(() => view?.contentWindow?.postMessage({ mode: S.mode, energy: S.energy, vice: document.documentElement.classList.contains('vice') }, HOME), 50);
  chip.onclick = () => want ? off() : on();
  if (window.PHONE) chip.hidden = true;                   // the camera and the board are the PC's
  else {
    jarvis.onUi(a => { if (a === 'board-on') on(); if (a === 'board-off') off(); });
    jarvis.onAnim(a => { if (a === 'off') off(); });      // like the camera: never left on where he can't see that it is on
    jarvis.board().then(r => { if (r.on) on(); }).catch(() => {});   // the HUD reloaded itself with the board open
  }
  return { on, off, active: () => !!view };
})();
