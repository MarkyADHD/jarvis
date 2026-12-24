// Local brain: any AI model on this PC, used when Claude Code can't answer (plan lapsed, logged out, rate limit,
// offline), or for every turn if Settings > Brain says so. Talks to Ollama natively, or to any OpenAI-compatible
// server (LM Studio, llama.cpp, Jan, KoboldCpp...) when the URL ends in /v1. Only tool: the same pc.js commands Claude uses.
const fs = require('fs'), path = require('path'), { execFile, spawn } = require('child_process');
const OLLAMA = process.env.OLLAMA_HOST || 'http://127.0.0.1:11434';
const MODEL = process.env.JARVIS_LOCAL_MODEL || 'qwen3:8b', VISION = process.env.JARVIS_LOCAL_VISION || 'qwen2.5vl:7b';
const cfg = { url: OLLAMA, model: '' };   // from Settings via configure(); model '' = the defaults above
const configure = c => { cfg.url = (c.url || OLLAMA).replace(/\/+$/, ''); cfg.model = c.model || ''; };
const isOAI = u => /\/v1$/.test(u.replace(/\/+$/, ''));
// Where local AI apps listen by default: Ollama, LM Studio, llama.cpp server, Jan, KoboldCpp.
const KNOWN = [OLLAMA, 'http://127.0.0.1:1234/v1', 'http://127.0.0.1:8080/v1', 'http://127.0.0.1:1337/v1', 'http://127.0.0.1:5001/v1'];
const BACKUP = '\n\nRIGHT NOW you are running on your local backup brain because the Claude brain is unavailable.';
const NOTE = `
If a command above fits (time, weather, music, lights, news, reminders...), call the tool straight away and answer from its result; never say "one moment" or "I'll check" without calling it. To use one, call the pc tool with everything after "node src/tools/pc.js", e.g. {"args":"media pause"} or {"args":"weather"} (leave the city out unless he names one, it auto-locates).
You have NO web search, file editing, PowerShell or Bash this way. If he asks for those, say plainly the local brain can't do that and the Claude brain can.
After "screen" or "camera look" the picture is shown to you by itself, so ignore what is said about the Read tool. Never describe a picture you were not shown.
Keep replies to one or two short spoken sentences.`;
// Added last, so the long part above stays the same and the model needn't read it again.
const now = text => `\nIt is now ${new Date().toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })}.
Text in [square brackets] at the start of his message is a private note to you: act on it, never read it out.` + (/^\[Live conversation/m.test(text) ? `
You two are chatting out loud, like mates. Just talk back: one short sentence, with an opinion. Run a command only if he plainly asks for something to be done or looked up.
If he cut you off, answer what he just said and don't repeat what you were saying.
Answer exactly [quiet] only when he is clearly talking to someone else, by name or like "Mum, what's for dinner?". When he is talking to you, always say something.` : '');
// For a turn with a picture: no command list (vision models rarely take tools, and it crowds the picture out of a small context).
const EYES = '\nHe is showing you a picture. Answer from what is really in it, in one or two short spoken sentences. If you cannot make something out, say so; never guess.';
const TOOLS = [{ type: 'function', function: { name: 'pc', description: 'Run one Jarvis PC command (the words after node src/tools/pc.js)',
  parameters: { type: 'object', properties: { args: { type: 'string' } }, required: ['args'] } } }];

// "thumbnail \"My title\" latest" -> ['thumbnail', 'My title', 'latest'] (no shell involved)
const split = s => (String(s).match(/'[^']*'|"[^"]*"|\S+/g) || []).map(a => /^(['"]).*\1$/.test(a) ? a.slice(1, -1) : a);

function pc(args, cwd, signal) {
  const argv = split(String(args).replace(/^node\s+src[\\/]tools[\\/]pc\.js\s*/, ''));
  return new Promise(res => execFile(process.execPath, [path.join(cwd, 'src', 'tools', 'pc.js'), ...argv],
    { cwd, signal, timeout: 120000, windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } },
    (err, out, se) => res(String(out || '').trim() || String(se || '').trim() || (err ? err.message : 'done'))));
}

// History is kept in Ollama's shape; OpenAI-compatible servers want images as data URLs and tool args as JSON text.
const toOAI = m => m.images ? { role: m.role, content: [{ type: 'text', text: m.content }, ...m.images.map(b => ({ type: 'image_url', image_url: { url: `data:image/${b.startsWith('iVBOR') ? 'png' : 'jpeg'};base64,` + b } }))] }
  : m.tool_calls ? { role: 'assistant', content: m.content || '', tool_calls: m.tool_calls.map((c, i) => ({ id: c.id || 'call_' + i, type: 'function', function: { name: c.function.name, arguments: JSON.stringify(c.function.arguments || {}) } })) }
  : m.role === 'tool' ? { role: 'tool', tool_call_id: m.tool_call_id || 'call_0', content: m.content } : { role: m.role, content: m.content };
const parse = a => { try { return typeof a === 'string' ? JSON.parse(a) : a || {}; } catch { return {}; } };

async function chat({ model, messages, tools, signal }) {
  const oai = isOAI(cfg.url);
  const body = oai ? { model, messages: messages.map(toOAI), tools, stream: false }
    : { model, messages, tools, stream: false, think: false, keep_alive: '30m', options: { num_ctx: 8192 } };
  const r = await ask(oai ? '/chat/completions' : '/api/chat', body, signal);
  if (!r.ok) throw new Error(`${cfg.url} ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  if (!oai) return j.message;
  const m = j.choices?.[0]?.message || {};
  return { role: 'assistant', content: m.content || '', ...(m.tool_calls?.length && { tool_calls: m.tool_calls.map(c => ({ id: c.id, function: { name: c.function.name, arguments: parse(c.function.arguments) } })) }) };
}
async function ask(where, body, signal) {
  const oai = isOAI(cfg.url), post = () => fetch(cfg.url + where, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });
  let r; try { r = await post(); } catch (e) {
    if (signal?.aborted) throw e;
    if (oai) throw new Error(`no local AI server answering at ${cfg.url}`);
    spawn('ollama', ['serve'], { detached: true, stdio: 'ignore', windowsHide: true }).on('error', () => {}).unref();   // Ollama not running: start it once and retry
    await new Promise(ok => setTimeout(ok, 4000)); r = await post();
  }
  return r;
}

// Can this model see pictures? Some servers quietly drop a picture the model can't take and it then invents an answer, so
// ask first: Ollama, LM Studio and llama.cpp say; anything else gets a yellow-over-purple test picture, once.
const TEST_PIC = 'iVBORw0KGgoAAAANSUhEUgAAAOAAAADgCAIAAACVT/22AAABtElEQVR42u3UQREAMAgDQahypFRYvRQLPHnsSsjcJP8LWOuYAIGCQBEoCBQEikBBoAgUBAoCRaAgUAQKAgWBIlAQKAIFgYJAESgIFIGCQEGgCBQECgJFoCBQBAoCBYEiUBAoAgWBgkARKAgUgYJAQaAIFASKQEGgIFAECgIFgSJQECgCBYGCQBEoCBSBgkBBoAgUBIpAQaAgUAQKAkWgIFAQKAIFgYJAESgIFIGCQEGgCBQEikBBoCBQBAoCRaAgUBAoAgWBIlAQKAgUgYJAQaAIFASKQEGgIFAECgJFoCBQECgCBYEiUNgkK64V8KAgUAQKAgWBIlAQKAIFgYJAESgIFIGCQEGgCBQEikBBoCBQBAoCRaAgUBAoAgWBgkARKAgUgYJAQaAIFASKQEGgIFAECgJFoCBQECgCBYEiUBAoCBSBgkBBoAgUBIpAQaAgUAQKAkWgIFAQKAIFgSJQECgIFIGCQBEoCBQEikBBoCBQBAoCRaAgUBAoAgWBIlAQKAgUgYJAESgIFASKQEGgCBQECgJFoCBQECgCBYEiUBAoCBSBgkARKAgUBIpAQaAIFAQKEw24pQS6ZD4HKwAAAABJRU5ErkJggg==';
const known = new Map();
async function sees(model) {
  const key = cfg.url + '|' + model; if (known.has(key)) return known.get(key);
  let yes;
  if (!isOAI(cfg.url)) {
    const r = await ask('/api/show', { model }); if (r.status === 404) return false;   // not installed; not remembered, he may install it
    yes = (await r.json().catch(() => ({}))).capabilities?.includes('vision');
  } else {
    const base = cfg.url.replace(/\/v1$/, ''), get = p => fetch(base + p, { signal: AbortSignal.timeout(3000) }).then(r => r.ok ? r.json() : {}).catch(() => ({}));
    const lm = (await get('/api/v0/models')).data?.find?.(m => m.id === model); if (lm?.type) yes = lm.type === 'vlm';
    if (yes == null) yes = (await get('/props')).modalities?.vision;
  }
  if (yes == null) try {
    const m = await chat({ model, messages: [{ role: 'user', content: 'What colour is the top half of this picture, and what colour is the bottom half? Two words only.', images: [TEST_PIC] }] });
    yes = /yellow[\s\S]*(purple|violet|magenta)/i.test((m.content || '').replace(/<think>[\s\S]*?<\/think>/g, ''));
  } catch (e) { if (!/ [45]\d\d: /.test(e.message)) throw e; return false; }   // refused the picture; asked again next time, in case the server was only busy
  known.set(key, !!yes); return !!yes;
}
// The model to show a picture to: his own pick if it can see, else the usual Ollama one if it's installed, else none.
async function eyes() {
  for (const m of [cfg.model, isOAI(cfg.url) ? '' : VISION]) if (m && await sees(m)) return m;
  return null;
}
const blind = () => `I can't see pictures with the local model I'm running on, sir, so I won't guess. ` + (isOAI(cfg.url)
  ? 'Load one that can see in your local AI app, then pick it in Settings under Local model.' : `To give me eyes, open a terminal and type: ollama pull ${VISION}`);

// Every model the local AI apps on this PC report, as [{ url, model }]. extra = one more server URL to ask.
async function models(extra) {
  const urls = [...new Set([...KNOWN, cfg.url, extra].filter(u => /^https?:\/\//.test(u || '')).map(u => u.replace(/\/+$/, '')))];
  const found = await Promise.all(urls.map(async url => {
    try {
      const oai = isOAI(url), j = await (await fetch(url + (oai ? '/models' : '/api/tags'), { signal: AbortSignal.timeout(1500) })).json();
      return (oai ? j.data.map(m => m.id) : j.models.map(m => m.name)).map(model => ({ url, model }));
    } catch { return []; }
  }));
  return found.flat();
}

// Small models sometimes write a command out as JSON instead of calling it, and he would hear the JSON: make it a real call.
function spelled(m) {
  const j = /^\{[\s\S]*\}$/.test(m.content) && parse(m.content); if (!j || typeof j.name !== 'string') return;
  const args = parse(j.parameters || j.arguments).args;
  m.tool_calls = [{ function: { name: 'pc', arguments: { args: [j.name !== 'pc' && j.name, typeof args === 'string' && args].filter(Boolean).join(' ') } } }]; m.content = '';
}

// One turn. history is kept by the caller (array of {role, content}); emit(event, payload) mirrors Claude's events.
// primary = the local model is his chosen brain, not a stand-in for Claude.
async function turn({ text, imgs = [], system, history, cwd, primary, signal }, emit) {
  // He was cut off, or carried on, before the last one was answered: one message, since many models refuse two in a row.
  const last = history.at(-1)?.role === 'user' ? history.pop() : null, said = { role: 'user', content: (last ? last.content.slice(-4000) + '\n' : '') + text };
  imgs = [...(last?.images || []), ...imgs].slice(-5);
  // Old pictures don't stay in the conversation: they fill a small context, and the everyday model may not take them.
  for (const m of history) if (m.images) { delete m.images; m.content += ' [he showed you a picture here]'; }
  const say = t => { history.push({ role: 'assistant', content: t }); return t; };
  history.push(said);
  while (history.length > 16 || history[0].role !== 'user') history.shift();   // never starts halfway through a command
  try {
    let eye = null;
    if (imgs.length) { eye = await eyes(); signal?.throwIfAborted(); if (!eye) return say(blind()); said.images = imgs; }
    const sys = { role: 'system', content: system + (primary ? '\n' : BACKUP) + NOTE + now(text) }, look = { role: 'system', content: system.split('You can control this Windows PC')[0] + EYES + now(text) };
    for (let i = 0; i < 5; i++) {   // ponytail: 5 tool rounds max per turn, plenty for voice commands
      const m = await chat(eye ? { model: eye, messages: [look, ...history], signal }
        : { model: cfg.model || MODEL, messages: [sys, ...history], tools: TOOLS, signal });
      m.content = (m.content || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
      if (!eye && !m.tool_calls?.length) spelled(m);
      history.push(m);
      if (!m.tool_calls?.length) return m.content;
      let shot;
      for (const c of m.tool_calls) {
        emit('tool', { name: 'Bash', input: { command: 'node src/tools/pc.js ' + c.function.arguments?.args } });
        const out = (await pc(c.function.arguments?.args || '', cwd, signal)).slice(0, 4000), pic = /saved: temp_screenshots\/(jarvis_(?:camera\.jpg|screen\.png))/.exec(out);
        signal?.throwIfAborted();
        history.push({ role: 'tool', tool_name: 'pc', tool_call_id: c.id, content: pic ? 'the picture follows' : out });
        if (pic) shot = fs.readFileSync(path.join(cwd, 'temp_screenshots', pic[1])).toString('base64');
      }
      if (shot) { eye = await eyes(); if (!eye) return say(blind()); history.push({ role: 'user', content: 'Here is the picture. ' + text, images: [shot] }); }
    }
  } catch (e) { history.length = history.indexOf(said) + 1; throw e; }   // stopped or failed: no half-finished commands left behind
  return 'Done, sir.';
}
module.exports = { turn, split, models, configure, toOAI, MODEL };
