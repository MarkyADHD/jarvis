// Local brain: any AI model on this PC, for people without Claude (Settings > Brain), and the stand-in when Claude Code can't
// answer (plan lapsed, logged out, rate limit, offline). Talks to Ollama natively, or to any OpenAI-compatible server
// (LM Studio, llama.cpp, Jan, KoboldCpp...) when the URL ends in /v1. What it can do on the PC is in localtools.js.
const path = require('path'), fs = require('fs'), os = require('os'), { spawn } = require('child_process');
const T = require('./localtools'), routines = require('./routines'), { asked } = require('./style');
const OLLAMA = (h => /^https?:/.test(h) ? h : 'http://' + h)((process.env.OLLAMA_HOST || '127.0.0.1:11434').replace('0.0.0.0', '127.0.0.1'));
const MODEL = process.env.JARVIS_LOCAL_MODEL || 'qwen3:8b', VISION = process.env.JARVIS_LOCAL_VISION || 'qwen2.5vl:7b';
const PREFER = [MODEL, 'qwen3.5:9b', 'qwen3.5:4b', 'qwen3.5:2b'];   // with no model picked: the first of these that is installed, else any that can use tools
const CTX = 12288;   // tokens of room. More costs graphics memory; Ollama's own default is too small for the instructions
const cfg = { url: OLLAMA, model: '' };   // from Settings via configure(); model '' = choose automatically
const configure = c => { cfg.url = (c.url || OLLAMA).replace(/\/+$/, ''); cfg.model = c.model || ''; };
const isOAI = u => /\/v1$/.test(u.replace(/\/+$/, ''));
// Where local AI apps listen by default: Ollama, LM Studio, llama.cpp server, Jan, KoboldCpp.
const KNOWN = [OLLAMA, 'http://127.0.0.1:1234/v1', 'http://127.0.0.1:8080/v1', 'http://127.0.0.1:1337/v1', 'http://127.0.0.1:5001/v1'];

// ---- which model ----
const wait = ms => new Promise(r => setTimeout(r, ms));
// Ollama's program, also right after installing it, when this process doesn't have it on its PATH yet.
const ollamaExe = () => [path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Ollama', 'ollama.exe'), path.join(process.env.ProgramFiles || '', 'Ollama', 'ollama.exe')].find(p => fs.existsSync(p)) || 'ollama';
const tags = async (url = OLLAMA, ms = 1500) => (await (await fetch(url + '/api/tags', { signal: AbortSignal.timeout(ms) })).json()).models.map(m => m.name);
// Asks Ollama, starting it if it's installed but not running. Only ever for the one on this PC.
async function ollama(secs = 15) {
  try { return await tags(); } catch {}
  spawn(ollamaExe(), ['serve'], { detached: true, stdio: 'ignore', windowsHide: true }).on('error', () => { secs = 0; }).unref();
  for (const t0 = Date.now(); Date.now() - t0 < secs * 1000;) { await wait(500); try { return await tags(); } catch {} }
  throw new Error('Ollama is not running on this PC');
}
const caps = new Map();
async function can(url, model) {   // what a model can do. Only Ollama says so outright; for others see sees()
  if (isOAI(url)) return { tools: true };
  const k = url + model; if (caps.has(k)) return caps.get(k);
  let c; try { c = (await (await fetch(url + '/api/show', { method: 'POST', body: JSON.stringify({ model }), signal: AbortSignal.timeout(5000) })).json()).capabilities; } catch {}
  const r = { tools: !c || c.includes('tools'), vision: !!c?.includes('vision') }; if (c) caps.set(k, r); return r;
}
// Can this model see pictures? Some servers quietly drop a picture the model can't take and it then invents an answer, so
// ask first: Ollama, LM Studio and llama.cpp say; anything else gets a yellow-over-purple test picture, once.
const TEST_PIC = 'iVBORw0KGgoAAAANSUhEUgAAAOAAAADgCAIAAACVT/22AAABtElEQVR42u3UQREAMAgDQahypFRYvRQLPHnsSsjcJP8LWOuYAIGCQBEoCBQEikBBoAgUBAoCRaAgUAQKAgWBIlAQKAIFgYJAESgIFIGCQEGgCBQECgJFoCBQBAoCBYEiUBAoAgWBgkARKAgUgYJAQaAIFASKQEGgIFAECgIFgSJQECgCBYGCQBEoCBSBgkBBoAgUBIpAQaAgUAQKAkWgIFAQKAIFgYJAESgIFIGCQEGgCBQEikBBoCBQBAoCRaAgUBAoAgWBIlAQKAgUgYJAQaAIFASKQEGgIFAECgJFoCBQECgCBYEiUNgkK64V8KAgUAQKAgWBIlAQKAIFgYJAESgIFIGCQEGgCBQEikBBoCBQBAoCRaAgUBAoAgWBgkARKAgUgYJAQaAIFASKQEGgIFAECgJFoCBQECgCBYEiUBAoCBSBgkBBoAgUBIpAQaAgUAQKAkWgIFAQKAIFgSJQECgIFIGCQBEoCBQEikBBoCBQBAoCRaAgUBAoAgWBIlAQKAgUgYJAESgIFASKQEGgCBQECgJFoCBQECgCBYEiUBAoCBSBgkARKAgUBIpAQaAIFAQKEw24pQS6ZD4HKwAAAABJRU5ErkJggg==';
const known = new Map();
async function sees(url, model) {
  const key = url + '|' + model; if (known.has(key)) return known.get(key);
  let yes; const get = (p, o) => fetch(p, { signal: AbortSignal.timeout(5000), ...o }).catch(() => null), json = async r => r?.ok ? r.json().catch(() => ({})) : {};
  if (!isOAI(url)) {
    const r = await get(url + '/api/show', { method: 'POST', body: JSON.stringify({ model }) }); if (!r?.ok) return false;   // not installed; not remembered, he may install it
    yes = (await json(r)).capabilities?.includes('vision');
  } else {
    const base = url.replace(/\/v1$/, ''), lm = (await json(await get(base + '/api/v0/models'))).data?.find?.(m => m.id === model); if (lm?.type) yes = lm.type === 'vlm';
    if (yes == null) yes = (await json(await get(base + '/props'))).modalities?.vision;
  }
  if (yes == null) try {
    const m = await chat({ url, model, messages: [{ role: 'user', content: 'What colour is the top half of this picture, and what colour is the bottom half? Two words only.', images: [TEST_PIC] }] });
    yes = /yellow[\s\S]*(purple|violet|magenta)/i.test(m.content);
  } catch (e) { if (!e.refused) throw e; return false; }   // refused the picture; asked again next time, in case the server was only busy
  known.set(key, !!yes); return !!yes;
}
const blind = who => `I can't see pictures with the local model I'm running on, sir, so I won't guess. ` + (isOAI(who.url)
  ? 'Load one that can see in your local AI app, then pick it in Settings under Brain.' : `To give me eyes, open a terminal and type: ollama pull ${VISION}`);
// Every model the local AI apps on this PC report, as [{ url, model, tools, vision }]. extra = one more server URL to ask.
async function models(extra) {
  const urls = [...new Set([...KNOWN, cfg.url, extra].filter(u => /^https?:\/\//.test(u || '')).map(u => u.replace(/\/+$/, '')))];
  const found = await Promise.all(urls.map(async url => {
    try {
      const names = isOAI(url) ? (await (await fetch(url + '/models', { signal: AbortSignal.timeout(1500) })).json()).data.map(m => m.id) : await tags(url);
      return await Promise.all(names.filter(n => !/embed|whisper/i.test(n)).map(async model => ({ url, model, ...(await can(url, model)) })));
    } catch { return []; }
  }));
  return found.flat();
}
async function choose(needVision) {
  let pick = null;
  if (cfg.model) { if (cfg.url === OLLAMA) await ollama(); pick = { url: cfg.url, model: cfg.model, ...(await can(cfg.url, cfg.model)) }; }
  else {
    const have = isOAI(cfg.url) || cfg.url !== OLLAMA ? [] : await ollama().catch(() => []), name = PREFER.find(p => have.includes(p));
    if (name) pick = { url: OLLAMA, model: name, ...(await can(OLLAMA, name)) };
    else { const all = await models(); pick = all.find(m => m.tools) || all[0]; }
    if (!pick) throw new Error('there is no local AI model on this PC yet');
  }
  if (needVision && !(pick.vision = await sees(pick.url, pick.model))) {   // a second model that can see, if he has one
    const more = (await models()).filter(m => m.vision);
    return more.find(m => m.model === VISION) || more[0] || (!isOAI(pick.url) && await sees(pick.url, VISION) ? { url: pick.url, model: VISION, ...(await can(pick.url, VISION)) } : pick);
  }
  return pick;
}
// For the HUD: is there a local brain, and which?
const ready = () => choose().then(m => ({ ok: true, ...m }), e => ({ ok: false, error: e.message }));

// ---- one answer from the model, as it is written ----
// History is kept in Ollama's shape; OpenAI-compatible servers want images as data URLs and tool args as JSON text.
const toOAI = m => m.images ? { role: m.role, content: [{ type: 'text', text: m.content }, ...m.images.map(b => ({ type: 'image_url', image_url: { url: `data:image/${b.startsWith('iVBOR') ? 'png' : 'jpeg'};base64,` + b } }))] }
  : m.tool_calls ? { role: 'assistant', content: m.content || '', tool_calls: m.tool_calls.map((c, i) => ({ id: c.id || 'call_' + i, type: 'function', function: { name: c.function.name, arguments: JSON.stringify(c.function.arguments || {}) } })) }
  : m.role === 'tool' ? { role: 'tool', tool_call_id: m.tool_call_id || 'call_0', content: m.content } : { role: m.role, content: m.content };
const parse = a => { try { return typeof a === 'string' ? JSON.parse(a) : a || {}; } catch { return {}; } };

// The names of the pc.js actions, from Claude's instructions like the rest.
let ACTIONS = new Set();
// Some models write a tool call out as text instead of making it, and he would hear the JSON. Understood when the whole answer is one.
function writtenCall(t) {
  const s = t.replace(/<\/?tool_call>|^```\w*|```$/gm, '').trim(), names = T.TOOLS.map(x => x.function.name).join('|');
  const [, name, args, line] = new RegExp(`^(?:"[^"\\n]*":\\s*)?(${names})\\s*(?:(\\{[\\s\\S]*\\})|([^\\n{]+))$`).exec(s) || [];   // like the examples: pc {"args":"weather"}, or pc weather
  if (args && Object.keys(parse(args)).length) return [{ id: 'w0', function: { name, arguments: parse(args) } }];
  const words = (line || '').trim().replace(/^"(.*)"$/, '$1'); if (name === 'pc' && ACTIONS.has(words.split(' ')[0])) return [{ id: 'w0', function: { name, arguments: { args: words } } }];
  if (/^[a-z]+( [^\n.?!,]*)?$/.test(s) && s.split(' ').length < 12 && s.includes(' ') && ACTIONS.has(s.split(' ')[0])) return [{ id: 'w0', function: { name: 'pc', arguments: { args: s } } }];   // just: mail latest
  if (!/^[{[]/.test(s)) return null;
  const list = [parse(s)].flat().map(c => c?.function?.name ? c.function : c);
  return list.length && list.every(c => typeof c?.name === 'string' && (c.arguments || c.parameters)) ? list.map((c, i) => ({ id: 'w' + i, function: { name: c.name, arguments: parse(c.arguments ?? c.parameters) } })) : null;
}
// They also call an action ("media") as if it were a tool of its own, or type it into PowerShell.
const asPc = c => {
  const cmd = c.name === 'run' && String(c.arguments.command || '').trim().replace(/^node src[\\/]tools[\\/]pc\.js /, ''); if (cmd && ACTIONS.has(cmd.split(' ')[0])) { c.name = 'pc'; c.arguments = { args: cmd }; }
  if (!T.TOOLS.some(t => t.function.name === c.name)) { c.arguments = { args: [c.name, ...Object.values(c.arguments).filter(v => typeof v === 'string')].join(' ') }; c.name = 'pc'; } };
// Passes text on as it arrives, minus <think>...</think>, and holds back anything that may turn out to be a written tool call.
// Small models also like to read our own [notes] back to him, or forget the brackets round [quiet]: both put right at the start.
function cleaner(give) {
  let b = '', think = false, all = '', held = null, head = '';
  const out = s => {
    if (head == null) return say(s); head = (head + s).trimStart();
    if (/^\[(?!\s*[{"])/.test(head)) { const i = head.indexOf(']'); if (i < 0 && head.length < 600) return; if (i > 0 && !/^\[quiet\b/i.test(head)) { head = head.slice(i + 1); return out(''); } }
    else if (/^\W*(q|qu|qui|quie|quiet\W*)?$/i.test(head) && !/^[{`<]/.test(head)) return;
    s = head; head = null; say(s);
  };
  const say = s => { if (!s) return; if (!all.trim()) s = s.trimStart(); if (!s) return; if (!all && /^[{`<]/.test(s)) held = ''; all += s; if (held == null) give(s); };
  return {
    push(t) {
      b += t;
      for (;;) {
        const tag = think ? '</think>' : '<think>'; if (!think) b = b.replace('</think>', ''); const i = b.indexOf(tag);
        if (i >= 0) { if (!think) out(b.slice(0, i)); b = b.slice(i + tag.length); think = !think; continue; }
        let keep = 0; for (let n = tag.length - 1; n; n--) if (b.endsWith(tag.slice(0, n))) { keep = n; break; }   // half a tag at the end
        if (!think) out(b.slice(0, b.length - keep)); b = b.slice(b.length - keep); return;
      }
    },
    end() { if (!think) out(b); b = ''; if (head) { const h = head; head = null; say(/^\W*quiet\W*$/i.test(h) ? '[quiet]' : h); } const calls = writtenCall(all); if (held != null && !calls) give(all); return { text: calls ? '' : all.trim(), calls: calls || null }; },
  };
}

// fetch() gives up after 5 minutes of silence, and a slow PC writing a whole web page is silent for longer than that.
const post = (url, body, signal) => new Promise((ok, fail) => {
  const req = require(url.startsWith('https:') ? 'https' : 'http').request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, signal }, ok);
  req.on('error', fail); req.end(JSON.stringify(body));
});
async function chat({ url, model, messages, tools, format, signal }, give = () => {}) {
  const oai = isOAI(url), body = { model, messages: oai ? messages.map(toOAI) : messages, stream: true, ...(tools && { tools }), ...(!oai && format && { format }), ...(!oai && { think: false, keep_alive: '10m', options: { num_ctx: CTX, temperature: 0.4 } }) };
  let r;
  try { r = await post(url + (oai ? '/chat/completions' : '/api/chat'), body, signal); }
  catch (e) { throw signal?.aborted ? e : new Error(`no local AI app is answering at ${url}`); }
  r.setEncoding('utf8');
  if (r.statusCode !== 200) {
    let why = ''; for await (const d of r) why += d; why = why.slice(0, 300);
    throw Object.assign(new Error(/context|n_ctx|too (long|many tokens)/i.test(why) ? `${model} was loaded with too little room; set its context length to ${CTX} or more in the app that runs it` : `${model}: ${parse(why).error?.message || parse(why).error || why || r.statusCode}`), { refused: true });
  }
  const clean = cleaner(give), calls = []; let buf = '';
  const line = l => {
    if (oai) { l = l.replace(/^data:\s*/, ''); if (!l || l === '[DONE]' || !l.startsWith('{')) return; }
    if (!l.trim()) return; const j = JSON.parse(l);
    if (j.error) throw new Error(`${model}: ${j.error.message || j.error}`);
    const m = oai ? j.choices?.[0]?.delta || j.choices?.[0]?.message || {} : j.message || {};
    if (m.content) clean.push(m.content);
    for (const c of m.tool_calls || []) {
      if (!oai) { calls.push({ id: c.id, function: { name: c.function.name, arguments: parse(c.function.arguments) } }); continue; }
      const k = calls[c.index ?? calls.length] ||= { id: c.id, function: { name: '', arguments: '' } };   // arrives in pieces
      if (c.id) k.id = c.id; if (c.function?.name) k.function.name = c.function.name; if (c.function?.arguments) k.function.arguments += c.function.arguments;
    }
  };
  for await (const d of r) { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { line(buf.slice(0, i).trim()); buf = buf.slice(i + 1); } }
  line(buf.trim());
  const e = clean.end(), all = calls.filter(Boolean).map((c, i) => ({ id: c.id || 'call_' + i, function: { name: c.function.name, arguments: parse(c.function.arguments) } }));
  return { role: 'assistant', content: e.text, ...((all.length || e.calls) && { tool_calls: all.length ? all : e.calls }) };
}

// ---- one turn ----
const size = m => (m.content || '').length + (m.tool_calls ? JSON.stringify(m.tool_calls).length : 0) + (m.images ? m.images.length * 3500 : 0);
// Keeps the conversation inside the model's room: whole old turns go first, then long results of this one get shortened.
function fit(history, room) {
  const total = () => history.reduce((n, m) => n + size(m), 0);
  while (total() > room) {
    const next = history.findIndex((m, i) => i > 0 && m.role === 'user' && !m.aside);
    if (next > 0) { history.splice(0, next); continue; }
    const long = history.find((m, i) => m.role === 'tool' && m.content.length > 500 && i < history.length - 1) || history.find(m => m.content?.length > 3000);
    if (!long) return;
    long.content = long.content.slice(0, long.role === 'tool' ? 400 : Math.floor(long.content.length / 2)) + ' ...(shortened)';
  }
}
const now = (d = new Date()) => d.toLocaleString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
// Small models can't work out which date Friday is, so when a day comes up they get a list.
const days = text => /\b(mon|tues|wednes|thurs|fri|satur|sun)day|tomorrow|week/i.test(text) ? '. Coming days: ' + [1, 2, 3, 4, 5, 6, 7].map(n => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.toLocaleDateString('en-GB', { weekday: 'long' })} ${d.toLocaleDateString('sv')}`; }).join(', ') : '';

// Small models like to say "Done, sir" without having done a thing. When he asks for something and nothing has worked yet, the
// start of the answer is held back; if it claims otherwise he never hears it, and the model is sent back to really do it.
const WANTS = /\b(remind|preview|set|turn|switch|open|close|play|pause|stop|skip|make|build|create|write|change|shut|restart|add|delete|remove|send|put|find|look|search|check|show|start|save|note|cancel|move|mute|record|launch|lock|convert|draft|install|download|rename|edit|fix|update|who won|weather|news)\b/i;
const CLAIMS = /\b(done|here(?:'s| is| are) (?:the|your|a) (?:preview|picture|photo|screenshot|image)s?|sorted|got it|right away|on it|(?:i'll|i will|i've|i have|i'm|let me|i)(?: just| now| already| go(?:ing to)?| get)* (?:set|add|turn|shut|open|chang|creat|writ|wrote|buil|mak|made|play|paus|start|stop|sav|remind|ring|check|look|search|find|switch|clos|delet|remov|send|sent|put)\w*|(?:shutting|turning|setting|opening|playing|closing|switching)\b|(?:reminder|it|that|heading|page)(?:'s| is| has been)? (?:now )?(?:set|on|off|changed|ready))\b/i;
// "Let me have a look" and then nothing: never the end of an answer, whatever he asked.
const PROMISES = /\b(?:let me|let's|i'll|i will|i'm going to)(?: just| now| go and| quickly)* (?:take a|have a|have (?:that|it|your)|check|find|look|search|see what|pull|open|run|grab|fetch|list|get (?:that|it|your))\b|\b(?:give me|just) a (?:moment|minute|sec)|\b(?:one moment|hold on|hang on|bear with me|in no time|in a jiffy)\b/i;
// The shape of one tool call, for making Ollama give a call and nothing else. "none" is the way out if he was only chatting.
const CALL = list => ({ anyOf: [...list.map(t => t.function), { name: 'none', parameters: { type: 'object', properties: {} } }].map(f => ({ type: 'object', properties: { name: { const: f.name }, arguments: f.parameters }, required: ['name', 'arguments'] })) });
// He was offered a new ability and said yes: that is a request, however short.
const OFFER = /build (?:that|it|this|one|a \w+ one) (?:into me|for you)/i, YES = /^\W*(yes|yeah|yea|yep|yup|aye|sure|ok(ay)?|please|of course|absolutely|definitely|go (for|on|ahead)|do (it|that)|build it)\b/i;
// Asked about these, an answer with no tool behind it is made up, however it is worded.
const LOOKUP = /\b(weather|forecast|headlines|latest news|(?:on )?my screen|(?:disk|free) space|my (?:calendar|reminders|notes|emails?|inbox))\b/i, ASKS = /\?\s*$|^\W*(what|how|is|are|will|any|do|does|check|show|read|tell|who|when)\b/i;
const HOW = /(?=^HOW TO WORK)/m;   // from here on, the instructions are about tools
const LIVE = `

You two are chatting out loud, like mates. Just talk back: one short sentence, with an opinion. Use a tool only if he plainly asks for something to be done or looked up.
If he cut you off, answer what he just said and don't repeat what you were saying.
Answer exactly [quiet] only when he is clearly talking to someone else, by name or like "Mum, what's for dinner?". When he is talking to you, always say something.`;
// history is kept by the caller; emit(event, payload) mirrors Claude's events: 'delta' text, 'tool' { name, input }, 'result' { ok }.
// system is a string. tools = names of the tools allowed (default all). ctx: see localtools.js. pause() is awaited before each
// step, so an ongoing job can stand aside. Resolves with everything said.
async function turn({ text, imgs = [], system, history, tools, ctx, rounds = 12, signal, pause }, emit = () => {}) {
  // He was cut off, or carried on, before the last one was answered: one message, since many models refuse two in a row.
  const last = history.at(-1)?.role === 'user' ? history.pop() : null, his = { role: 'user', content: (last ? last.content.slice(-4000) + '\n' : '') + text };
  imgs = [...(last?.images || []), ...imgs].slice(-5);
  for (const m of history) if (m.images) { delete m.images; m.content += ' [he showed you a picture here]'; }   // old pictures are big, and he's moved on
  const build = YES.test(text) && OFFER.test(history.findLast(m => m.role === 'assistant')?.content || ''); if (build) rounds *= 2;
  history.push(his);
  // The one hard limit, and small models get it wrong: not left to them.
  if (/\b(turn|switch|shut|disabl|deactivat|paus|stop|kill|remov|uninstall|get rid|exclu)\w*\b[^.?!]*\b(defender|anti-?virus|virus protection|real-?time protection)\b/i.test(text)) {
    const t = "Not a chance, sir. Your virus protection is the one thing I won't touch. If you're set on it, that's yours to do in Windows Security."; history.push({ role: 'assistant', content: t }); emit('delta', t); return t;
  }
  // Routines he teaches (routines.js). text may start with our own [notes].
  const plainly = text.replace(/^\[[\s\S]*\]\n/, ''), named = ctx && !ctx.job && !imgs.length && (!tools || tools.includes('pc')) && asked(plainly);   // a new name, for him or for you
  const own = named ? { do: 'name', ...named } : ctx && !ctx.job && (!tools || tools.includes('pc')) ? routines.hear(plainly, system) : null;
  const does = own?.do === 'change' || (own?.do === 'run' && (WANTS.test(own.steps) || LOOKUP.test(own.steps)));   // a routine can also be just talk ("tell me a joke")
  const NOTE = { run: o => `This is a routine he taught you. Do every step of it now, one tool call after another, and nothing else: ${o.steps}`,
    change: o => `He is talking about a routine he taught you. As it is now: When he says ${o.says}: ${o.steps}. To change it, save all of the new version with pc "remember [routine] When he says ${o.says}: <every step that is left, and any new one>". Do none of the steps now`,
    about: o => o.all.length ? 'The routines he taught you, and there are no others: ' + o.all.map(r => `${r.says}: ${r.steps}`).join('. ') : 'He has taught you no routines yet' };
  if (own && NOTE[own.do]) his.content += `\n\n(${NOTE[own.do](own)}.)`;
  try { return ['teach', 'forget', 'list', 'name'].includes(own?.do) ? await keep() : await answer(); }
  catch (e) { history.length = history.indexOf(his) + 1; throw e; }   // stopped or failed: no half-finished work left behind

  async function keep() {   // saved, dropped or read out by plain code, no model needed
    if (own.do === 'list') { const l = own.all.length ? own.all.map(r => `"${r.says}": ${r.steps}.`).join(' ') : "You haven't taught me any yet, sir. Say something like: when I say bedtime, turn the lights off."; history.push({ role: 'assistant', content: l }); emit('delta', l); return l; }
    const args = own.do === 'name' ? own.args : own.do === 'teach' ? `remember [routine] When he says ${own.says}: ${own.steps}` : `forget routine ${own.says}`; let t;
    emit('tool', { ...T.shown('pc', { args }), id: 'routine' });
    try { await T.use('pc', { args }, ctx, signal); t = own.do === 'name' ? own.say : own.changed ? `Done, sir. "${own.says}" is now just: ${own.steps}.` : own.do === 'teach' ? `Got it, sir. Say "${own.says}" and I'll do that.` : `Done, sir, I've forgotten "${own.says}".`; }
    catch (e) { signal?.throwIfAborted(); t = `That didn't save, sir: ${e.message.split('\n')[0]}`; }
    history.push({ role: 'assistant', content: t }); emit('delta', t); return t;
  }
  async function answer() {
    let who = await choose(imgs.length > 0), said = '';
    const cannot = () => { const t = blind(who); history.push({ role: 'assistant', content: t }); emit('delta', (said ? ' ' : '') + t); return said ? said + ' ' + t : t; };
    if (imgs.length) { signal?.throwIfAborted(); if (!who.vision) return cannot(); his.images = imgs; }
    const list = T.TOOLS.filter(t => !tools || tools.includes(t.function.name)), when = now() + days(text), live = /^\[Live conversation/m.test(text) ? (/^Tone: professional/m.test(system) ? LIVE.replace(', like mates', '') : LIVE) : '';
    const must = does || (!imgs.length && LOOKUP.test(text) && ASKS.test(text)); const wants = must || build || WANTS.test(text), done = new Set(), lacking = () => does && own.do === 'run' && !short && done.size < routines.count(own.steps), hollow = t => lacking() ? true : !must && OFFER.test(t) ? false : ctx?.draft ? !/\?|\b(can't|cannot|couldn't|didn't|doesn't|isn't|failed|not work\w*)\b/i.test(t) : worked ? t.length < 250 && PROMISES.test(t.trim().split(/(?<=[.!?])\s+/).at(-1)) : (wants && (CLAIMS.test(t) || /\b(i'll|i will|let me|i'm going to|hold your horses)\b/i.test(t))) || PROMISES.test(t); let short = false, did = false, worked = false, nudges = 0, force = false;
    const ask = async withTools => {
      const use = withTools && who.tools ? list : null;
      const sys = (who.tools ? system : system.split(HOW)[0].trim() + '\n\nThis model cannot use tools, so you cannot do anything on the PC or look anything up. Say so plainly if he asks, and that Settings > Brain has models that can. Answer in one or two short spoken sentences.')
        + (his.images ? '\n\nHe is showing you a picture. Answer from what is really in it. If you cannot make something out, say so; never guess.' : '') + live;
      fit(history, (CTX - 1500) * 3 - sys.length - JSON.stringify(use || '').length);
      let fresh = true, start = withTools && use ? '' : null;
      const give = t => { if (fresh && said) t = ' ' + t; fresh = false; said += t; emit('delta', t); };
      // The time goes with his message, not in the instructions: those stay the same, so the model needn't read them again.
      const m = await chat({ ...who, messages: [{ role: 'system', content: sys }, ...history.map(m => { const { aside, hollow, ...out } = m; if (m === his) out.content += `\n\n(It is now ${when}.)`; return out; })], tools: use, format: force && CALL(list), signal },
        t => { if (start == null) return give(t); start += t; if (!force && start.length > (wants && !worked ? 120 : 60) && !(must && !did) && !hollow(start)) { give(start); start = null; } });
      if (force) { if (m.tool_calls?.[0].function.name === 'none') delete m.tool_calls; }
      else if (start && !m.tool_calls && ((must && !did) || hollow(start))) m.hollow = true; else if (start && !m.tool_calls) give(start);
      if (list.some(t => t.function.name === 'pc')) for (const c of m.tool_calls || []) asPc(c.function);
      history.push(m); return m;
    };
    const aside = content => history.push({ role: 'user', aside: true, content });
    const seen = {}; if (ctx) ctx.text = text;
    for (let i = 0; i < rounds; i++) {
      await pause?.(); signal?.throwIfAborted();
      const m = await ask(true);
      if (!m.tool_calls) {
        const say = t => { emit('delta', (said ? ' ' : '') + t); return said ? said + ' ' + t : t; }, flop = "I haven't managed that one, sir. Put it another way and I'll have another go.";
        if (force) {   // still no call: take back the push, and either own up or say what was held back
          history.splice(-2); const held = history.at(-1);
          if ((must && !did) || ctx?.draft || (wants && !worked && CLAIMS.test(held.content))) held.content = flop;
          return say(held.content);
        }
        if (m.hollow) {
          if (nudges++ >= 4) { m.content = wants || ctx?.draft ? flop : m.content; return say(m.content); }
          force = !isOAI(who.url);
          if (did && lacking()) {   // did the first step and talked about the rest: real models do this. Asked once after each step
            short = true; nudges--;
            aside(`(Done so far: ${[...done].join('; ') || 'nothing'}. The whole routine: ${own.steps}. Saying a step is done does not do it. ` + (force ? 'Answer with only the tool call for the next step that is not done, as JSON: {"name":"...","arguments":{...}}. If every step is done, {"name":"none","arguments":{}}.)' : 'Call the tool for the next step that is not done. If every step is done, tell him so in one sentence.)'));
            continue;
          }
          aside(`(${ctx?.draft ? `The new tool ${ctx.draft} is not finished: write its file, then pc "tool check ${ctx.draft} ;; <example words>" must pass. ` : ''}You called no tool, so ${did && !worked ? 'it still has not worked' : 'that has not happened'}. ` + (force ? 'Answer with only the tool call that does it, as JSON: {"name":"...","arguments":{...}}. If he was only chatting, {"name":"none","arguments":{}}.)' : 'If he asked for something, call the tool for it now, or tell him plainly it did not work. If he was only chatting, answer without saying you did anything.)'));
          continue;
        }
        if (m.content) return said;
        break;   // nothing said and nothing done
      }
      force = false; let stuck = false; const pics = [];
      for (const c of m.tool_calls) {
        const { name, arguments: a } = c.function, key = name + JSON.stringify(a);
        signal?.throwIfAborted(); emit('tool', { ...T.shown(name, a), id: c.id });
        let r, ok = true;
        if ((seen[key] = (seen[key] || 0) + 1) > 2) { r = { text: 'you already did exactly this twice; answer with what you have' }; stuck = seen[key] > 3; ok = false; }
        else try { if (!list.some(t => t.function.name === name)) throw new Error(`there is no tool called ${name}`); r = await T.use(name, a, ctx, signal); did = worked = true; short = false; done.add(a.args || a.command || name); if (/^(write|edit)_file$/.test(name)) for (const k of Object.keys(seen)) if (/^(pc|run)/.test(k)) delete seen[k]; }   // something changed: trying again is not going in circles
       
        catch (e) { signal?.throwIfAborted(); ok = false; worked = !!e.ask; did = true; r = { text: 'FAILED: ' + e.message }; }
        emit('result', { id: c.id, ok });
        history.push({ role: 'tool', tool_name: name, tool_call_id: c.id, content: String(r.text).slice(0, 9000) });
        if (r.image) pics.push(r.image);
      }
      if (pics.length) {
        if (!(who = await choose(true)).vision) return cannot();
        aside('Here is the picture. ' + text); history.at(-1).images = pics.map(p => fs.readFileSync(p, 'base64'));
      }
      if (stuck) break;
    }
    // Ran out of steps, went in circles, or stopped without a word: one last go with nothing to press.
    aside(did ? '(Stop there and tell him in a sentence what you did and what is not done. Never claim something you did not do.)' : '(Answer him now, in words.)');
    await ask(false);
    return said || (did ? "I've done what I could with that, sir, but I lost the thread. Check it before you rely on it." : "I've come up blank on that one, sir. Try putting it another way.");
  }
}

// One question with no tools and no memory of anything, for text that can't be trusted (ask.js).
const plain = async (system, text, signal) => {
  const { url, model } = await choose(), out = (await chat({ url, model, messages: [{ role: 'system', content: system }, { role: 'user', content: text }], signal })).content;
  if (!out) throw new Error('it gave no answer'); return out;
};

// Instructions for the local brain, cut down from Claude's: who he is, one short line for each action, and what small
// models need spelling out. Kept the same from turn to turn, so the model only has to read it once.
function instructions({ persona, memory = '', site = '', projects = '', skills = '', backup = false }) {
  // Renamed: a small model that reads "Jarvis" anywhere near its own name says it is Jarvis, so it only gets the new one.
  persona = persona.replace(/^(You are (.+?), .*?) He gave you that name, .*$/m, (_m, line, name) => `${line} Your name is ${name}. Asked who you are, you say ${name}.`).replace(/relaunches the Jarvis app itself/, 'relaunches your own app');
  const [who, rest = ''] = persona.replace("Mark's chief", 'his chief').split(/^You can control this Windows PC.*$/m), menu = T.actions(persona);
  ACTIONS = new Set(menu.short.map(l => l.split(' ')[0]));
  const after = rest.split('\n').filter(l => l && !/^\s/.test(l) && !/WebSearch|Claude account|^When a message starts with \[Live/.test(l)).join('\n');
  return [
    // Only his name and tone from Claude's version. "Say done, sir" and "when he's bored, run context" made small models say it to everything.
    who.trim().split('\n').slice(0, 2).join('\n') + (/^You are also his mate/m.test(who) ? ' British, warm, his mate as much as his butler.' : '') + '\n"He" is the person talking to you. Your words are spoken aloud: one or two short, natural sentences, no lists, headings, links, file paths or dashes. His words reach you through speech recognition: if one makes no sense, take it as the word that sounds like it and fits. Not everything he says is an order: a passing remark or half a thought ("next time, yeah", "I might sort that later") gets a few words back and no tool, unless it answers what you just asked or is one of his routines.' + (/\nYour voice can act\. .*/.exec(who)?.[0] || ''),
    'You run on a local AI model on his own PC' + (backup ? ', standing in because the Claude brain is unavailable right now.' : ', with no account and nothing sent away except web lookups.'),
    memory && 'What you remember about him:\n' + (memory.length > 4000 ? memory.slice(0, 4000) + '\n(there is more: pc "recall <words>")' : memory),
    `HOW TO WORK. You can only do or look up things by calling a tool. Words alone do nothing: if he asks for something, call the tool first, and speak after it has answered. Never say something is done, set, on or off unless a tool said so just now. If a tool failed, tell him it failed. Chat, jokes and what you remember about him need no tool.
- An action from the list below fits: tool pc, with the words as args. Not sure how one works: pc "help <action>".
- News, sport results, prices, people, anything that may have changed: tool web_search, then web_page on the best result. Never from memory.
- Files: read_file, write_file, edit_file, find_files. Anything else on this PC, and sums: tool run, with a PowerShell command.
EXAMPLES
"next time, yeah", when you had asked nothing: no tool, just a few words back
"remind me in 20 minutes to stretch": pc {"args":"remind 20m stretch"}
"remind me on Monday at 4 to ring Sam": pc {"args":"remind <that Monday as YYYY-MM-DD> 4pm ring Sam"}
"will it rain in York?": pc {"args":"weather York"}
"put some Queen on": pc {"args":"spotify play artist Queen"}
"open Notepad and write hello": pc {"args":"ui \\"open notepad ;; type hello\\""}
"when I say film night, dim the lights and open Netflix": pc {"args":"remember [routine] When he says film night: lights 20, then open netflix"}, and do none of it yet
"film night", and that is one of his routines: do each step, pc {"args":"lights 20"} then pc {"args":"open netflix"}
"what's on my screen?": pc {"args":"screen"}, and you are shown the picture
"who won the cup final?": web_search {"query":"cup final winner"}
"what is 12 percent of 85?": run {"command":"85 * 0.12"}
"how full is my C drive?": run {"command":"Get-PSDrive C | Select-Object Used,Free"}
"add milk to my Trello", and no action does that: no tool; say you can't yet and ask "Would you like me to build that into me?"
"yes" to that: pc {"args":"tool new trello"}, write_file as it says, pc {"args":"tool check trello ;; test add milk"}
"build yourself a tool that rolls dice": the same, starting with pc {"args":"tool new dice"} and no web search
"make me a page about bees": write_file with path ending in \\Bees\\index.html and the whole page as content
"can I see it?" or "show me a preview", after that: pc {"args":"show \\"<full path of the page>\\" ;; The bees page"}, which puts a picture of it in the chat. The same for any picture file; "show me my screen" is pc {"args":"show screen"}
Text in [square brackets] at the start of his message is a private note to you: act on it, never read it out.`,
    'PC ACTIONS:\n' + menu.short.join('\n'),
    after.replace(/node src\/tools\/pc\.js /g, ''),
    `His user folder is ${os.homedir()}.${projects ? ` Things he asks you to build go in their own folder under ${projects}.` : ''}${site ? ` His website files are in ${site}.` : ''}`,
    skills && 'For these jobs, read the instructions with read_file first:\n' + skills,
  ].filter(Boolean).join('\n\n');
}
// .claude/skills as one line each: "- <what it's for>: <file>". jarvis-control only repeats the list of actions.
function skillList(root) {
  const dir = path.join(root, '.claude', 'skills');
  try {
    return fs.readdirSync(dir).filter(n => n !== 'jarvis-control').flatMap(n => {
      const f = path.join(dir, n, 'SKILL.md'); let d; try { d = /^description:\s*(.+)$/m.exec(fs.readFileSync(f, 'utf8'))?.[1]; } catch {}
      return d ? [`- ${d.slice(0, 260)}: ${f}`] : [];
    }).join('\n');
  } catch { return ''; }
}

module.exports = { turn, plain, split: T.split, models, configure, ready, choose, ollama, ollamaExe, toOAI, chat, cleaner, fit, instructions, skillList, MODEL, OLLAMA, CTX };
