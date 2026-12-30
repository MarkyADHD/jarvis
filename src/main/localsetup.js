// "Set up the free local brain" (HUD): installs Ollama if it's missing, downloads a model that suits this PC, and tries it.
const fs = require('fs'), os = require('os'), path = require('path');
const { execFile } = require('child_process');
const L = require('./local'), { psEnv } = require('./localtools');
const GB = 2 ** 30, INSTALLER = 'https://ollama.com/download/OllamaSetup.exe';

// Qwen 3.5: small, uses tools, sees pictures. gb = the download. need = graphics memory it wants, with room for Jarvis's own.
const SIZES = [{ model: 'qwen3.5:27b', gb: 17, need: 23 }, { model: 'qwen3.5:9b', gb: 6.6, need: 10 }, { model: 'qwen3.5:4b', gb: 3.4, need: 5.5 }, { model: 'qwen3.5:2b', gb: 2.7, need: 0 }];
function pick(vram, ram) {
  const m = SIZES.find(s => s.need && vram >= s.need);
  if (m) return { ...m, speed: 'It should answer quickly on your graphics card.' };
  // No graphics card worth using: the processor does it, so smaller is kinder.
  return ram >= 15 ? { ...SIZES[2], speed: "It will run on your processor, not a graphics card, so expect to wait for answers, longest for the first one." }
    : { ...SIZES[3], speed: ram >= 7 ? 'This PC is on the light side, so it gets the small model: slow, for simple requests only, and it often gets things wrong.' : 'This PC has very little memory. It may be too slow to be worth it.' };
}
const ps = (cmd, ms = 15000) => new Promise(res => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], { windowsHide: true, timeout: ms, env: psEnv() }, (e, out) => res(e ? '' : String(out).trim())));
// Graphics memory in GB, from the driver's own registry entry: Windows' usual answer stops counting at 4 GB.
const vram = async () => (Number(await ps("(Get-ItemProperty 'HKLM:\\SYSTEM\\CurrentControlSet\\Control\\Class\\{4d36e968-e325-11ce-bfc1-08002be10318}\\0*' -Name HardwareInformation.qwMemorySize -ErrorAction SilentlyContinue | ForEach-Object { $_.'HardwareInformation.qwMemorySize' } | Measure-Object -Maximum).Maximum")) || 0) / GB;
const free = () => { let d = process.env.OLLAMA_MODELS || os.homedir(); try { const s = fs.statfsSync(fs.existsSync(d) ? d : os.homedir()); return s.bavail * s.bsize / GB; } catch { return Infinity; } };
let planned;
async function plan() {
  planned ||= vram().then(v => ({ ...pick(Math.round(v * 10) / 10, os.totalmem() / GB), vram: Math.round(v) }));
  const p = SIZES.find(s => s.model === process.env.JARVIS_SETUP_MODEL) || (process.env.JARVIS_SETUP_MODEL ? { model: process.env.JARVIS_SETUP_MODEL, gb: 18 } : await planned), app = L.ollamaExe() !== 'ollama' || await L.ollama(0).then(() => true, () => false), now = await L.ready();
  return { ...p, app, need: Math.ceil(p.gb + (app ? 1 : 4)), room: Math.floor(free()), now: now.ok ? now.model : '', busy: !!running };
}

let running;
// say({ text, pct }) as it goes. Safe to press again after a failure: Ollama carries on with a half-finished download.
const install = say => running ||= go(say).finally(() => { running = null; });
async function go(say) {
  const p = await plan(); if (p.room < p.need) throw new Error(`it needs about ${p.need} GB free on this drive and there is ${p.room} GB`);
  if (!p.app) {
    if (process.platform !== 'win32') throw new Error('install Ollama from ollama.com first');
    const file = path.join(os.tmpdir(), `OllamaSetup-${Date.now()}.exe`);
    try {
      const r = await fetch(INSTALLER); if (!r.ok) throw new Error(`ollama.com answered ${r.status}`);
      const total = +r.headers.get('content-length') || 0, out = fs.createWriteStream(file); let got = 0, last = 0;
      for await (const d of r.body) { got += d.length; if (!out.write(d)) await new Promise(ok => out.once('drain', ok)); if (Date.now() - last > 500) { last = Date.now(); say({ text: 'Step 1 of 3: downloading Ollama, the free app that runs the model', pct: total ? 100 * got / total : 0 }); } }
      await new Promise((ok, no) => out.end(e => e ? no(e) : ok()));
      if (total && got !== total) throw new Error('the Ollama download was cut short; try again');
      const signer = await ps(`$s = Get-AuthenticodeSignature '${file.replace(/'/g, "''")}'; "$($s.Status) $($s.SignerCertificate.Subject)"`, 120000);
      if (!/^Valid .*ollama/i.test(signer)) throw new Error(`Windows could not confirm the download is really from Ollama (${signer.slice(0, 120) || 'no answer'}), so I did not run it`);
      say({ text: 'Step 1 of 3: installing Ollama', pct: 100 });
      await new Promise((ok, no) => execFile(file, ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART'], { timeout: 900000 }, e => e ? no(new Error('Ollama would not install: ' + e.message.slice(0, 150))) : ok()));
    } finally { fs.rm(file, { force: true }, () => {}); }
  }
  await L.ollama(60);
  say({ text: `Step 2 of 3: downloading the model (${p.gb} GB)`, pct: 0 });
  const r = await fetch(L.OLLAMA + '/api/pull', { method: 'POST', body: JSON.stringify({ model: p.model }) });
  let buf = '', last = 0, done = false; const dec = new TextDecoder(), parts = {};
  const line = l => {
    if (!l.trim()) return; const j = JSON.parse(l); if (j.error) throw new Error('the model download failed: ' + j.error);
    if (j.status === 'success') done = true; if (j.total) parts[j.digest] = j.completed || 0;
    if (j.total && Date.now() - last > 500) { last = Date.now(); say({ text: `Step 2 of 3: downloading the model (${p.gb} GB)`, pct: Math.min(100, 100 * Object.values(parts).reduce((a, b) => a + b, 0) / (p.gb * 1e9)) }); }
  };
  for await (const d of r.body) { buf += dec.decode(d, { stream: true }); let i; while ((i = buf.indexOf('\n')) >= 0) { line(buf.slice(0, i)); buf = buf.slice(i + 1); } }
  line(buf); if (!done) throw new Error('the model download stopped early; press the button again and it carries on');
  say({ text: 'Step 3 of 3: waking him up', pct: 100 });
  const m = await L.chat({ url: L.OLLAMA, model: p.model, messages: [{ role: 'user', content: 'Say hello in three words.' }] });
  if (!m.content) throw new Error('the model loaded but said nothing');
  return p.model;
}
module.exports = { pick, plan, install };
