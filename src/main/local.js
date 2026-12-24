// Local brain: any AI model on this PC, for people without Claude (Settings > Brain), and the stand-in when Claude Code can't
// answer (plan lapsed, logged out, rate limit, offline). Talks to Ollama natively, or to any OpenAI-compatible server
// (LM Studio, llama.cpp, Jan, KoboldCpp...) when the URL ends in /v1. What it can do on the PC is in localtools.js.
const path = require('path'), fs = require('fs'), os = require('os'), { spawn } = require('child_process');
const T = require('./localtools');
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
async function can(url, model) {   // what a model can do. Only Ollama says; others are given the benefit of the doubt
  if (isOAI(url)) return { tools: true, vision: true };
  const k = url + model; if (caps.has(k)) return caps.get(k);
  let c; try { c = (await (await fetch(url + '/api/show', { method: 'POST', body: JSON.stringify({ model }), signal: AbortSignal.timeout(5000) })).json()).capabilities; } catch {}
  const r = { tools: !c || c.includes('tools'), vision: !!c?.includes('vision') }; if (c) caps.set(k, r); return r;
}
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
  if (needVision && !pick.vision && !isOAI(pick.url)) {   // a second model that can see, if he has one
    const all = (await models()).filter(m => m.vision && !isOAI(m.url));
    return all.find(m => m.model === VISION) || all[0] || pick;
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

// Some models write a tool call out as text instead of making it. Understood when the whole answer is one.
function writtenCall(t) {
  const s = t.replace(/<\/?tool_call>|^```\w*|```$/gm, '').trim();
  if (!/^[{[]/.test(s)) return null;
  const names = T.TOOLS.map(x => x.function.name), list = [parse(s)].flat().map(c => c?.function?.name ? c.function : c);
  return list.length && list.every(c => names.includes(c?.name)) ? list.map((c, i) => ({ id: 'w' + i, function: { name: c.name, arguments: parse(c.arguments ?? c.parameters) } })) : null;
}
// Passes text on as it arrives, minus <think>...</think>, and holds back anything that may turn out to be a written tool call.
function cleaner(give) {
  let b = '', think = false, all = '', held = null;
  const out = s => { if (!s) return; if (!all.trim()) s = s.trimStart(); if (!s) return; if (!all && /^[{`<]/.test(s)) held = ''; all += s; if (held == null) give(s); };
  return {
    push(t) {
      b += t;
      for (;;) {
        const tag = think ? '</think>' : '<think>', i = b.indexOf(tag);
        if (i >= 0) { if (!think) out(b.slice(0, i)); b = b.slice(i + tag.length); think = !think; continue; }
        let keep = 0; for (let n = tag.length - 1; n; n--) if (b.endsWith(tag.slice(0, n))) { keep = n; break; }   // half a tag at the end
        if (!think) out(b.slice(0, b.length - keep)); b = b.slice(b.length - keep); return;
      }
    },
    end() { if (!think) out(b); b = ''; const calls = held != null && writtenCall(all); if (held != null && !calls) give(all); return { text: calls ? '' : all.trim(), calls: calls || null }; },
  };
}

async function chat({ url, model, messages, tools, signal }, give = () => {}) {
  const oai = isOAI(url), body = { model, messages: oai ? messages.map(toOAI) : messages, stream: true, ...(tools && { tools }), ...(!oai && { think: false, keep_alive: '10m', options: { num_ctx: CTX, temperature: 0.4 } }) };
  let r;
  try { r = await fetch(url + (oai ? '/chat/completions' : '/api/chat'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal }); }
  catch (e) { throw signal?.aborted ? e : new Error(`no local AI app is answering at ${url}`); }
  if (!r.ok) {
    const why = (await r.text()).slice(0, 300);
    throw new Error(/context|n_ctx|too (long|many tokens)/i.test(why) ? `${model} was loaded with too little room; set its context length to ${CTX} or more in the app that runs it` : `${model}: ${parse(why).error?.message || parse(why).error || why || r.status}`);
  }
  const clean = cleaner(give), calls = []; let buf = ''; const dec = new TextDecoder();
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
  for await (const d of r.body) { buf += dec.decode(d, { stream: true }); let i; while ((i = buf.indexOf('\n')) >= 0) { line(buf.slice(0, i).trim()); buf = buf.slice(i + 1); } }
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

// history is kept by the caller; emit(event, payload) mirrors Claude's events: 'delta' text, 'tool' { name, input }, 'result' { ok }.
// system is a string. tools = names of the tools allowed (default all). ctx: see localtools.js. pause() is awaited before each
// step, so an ongoing job can stand aside. Resolves with everything said.
async function turn({ text, imgs = [], system, history, tools, ctx, rounds = 12, signal, pause }, emit = () => {}) {
  for (const m of history) delete m.images;   // old pictures are big, and he's moved on
  let who = await choose(imgs.length > 0), said = '';
  const list = T.TOOLS.filter(t => !tools || tools.includes(t.function.name)), blind = '(A picture came with this, but this model cannot see pictures. Say so; a model marked "sees pictures" in Settings can.)';
  history.push({ role: 'user', content: `${text}\n\n${imgs.length && !who.vision ? blind + '\n' : ''}(It is ${now()}.)`, ...(imgs.length && who.vision && { images: imgs }) });
  const ask = async withTools => {
    const use = withTools && who.tools ? list : null;
    const sys = system + (who.tools ? '' : '\n\nThis model cannot use tools, so you cannot do anything on the PC or look anything up. Say so plainly if he asks, and that Settings > Brain has models that can.');
    fit(history, (CTX - 1500) * 3 - sys.length - JSON.stringify(use || '').length);
    let fresh = true;
    const m = await chat({ ...who, messages: [{ role: 'system', content: sys }, ...history.map(({ aside, ...m }) => m)], tools: use, signal },
      t => { if (fresh && said) t = ' ' + t; fresh = false; said += t; emit('delta', t); });
    history.push(m); return m;
  };
  const aside = content => history.push({ role: 'user', aside: true, content });
  const seen = {}; let did = false;
  for (let i = 0; i < rounds; i++) {
    await pause?.(); signal?.throwIfAborted();
    const m = await ask(true);
    if (!m.tool_calls) {
      if (m.content) return said;
      break;   // nothing said and nothing done
    }
    let stuck = false; const pics = [];
    for (const c of m.tool_calls) {
      const { name, arguments: a } = c.function, key = name + JSON.stringify(a);
      signal?.throwIfAborted(); emit('tool', { ...T.shown(name, a), id: c.id });
      let r, ok = true;
      if ((seen[key] = (seen[key] || 0) + 1) > 2) { r = { text: 'you already did exactly this twice; answer with what you have' }; stuck = seen[key] > 3; ok = false; }
      else try { if (!list.some(t => t.function.name === name)) throw new Error(`there is no tool called ${name}`); r = await T.use(name, a, ctx, signal); did = true; }
      catch (e) { signal?.throwIfAborted(); ok = false; r = { text: 'FAILED: ' + e.message }; }
      emit('result', { id: c.id, ok });
      history.push({ role: 'tool', tool_name: name, tool_call_id: c.id, content: String(r.text).slice(0, 9000) });
      if (r.image) pics.push(r.image);
    }
    if (pics.length) {
      const eye = who.vision ? who : await choose(true); who = eye;
      if (eye.vision) { aside('(Here is the picture.)'); history.at(-1).images = pics.map(p => fs.readFileSync(p, 'base64')); }
      else aside(blind);
    }
    if (stuck) break;
  }
  // Ran out of steps, went in circles, or stopped without a word: one last go with nothing to press.
  aside(did ? '(Stop there and tell him in a sentence what you did and what is not done. Never claim something you did not do.)' : '(Answer him now, in words.)');
  await ask(false);
  return said || (did ? "I've done what I could with that, sir, but I lost the thread. Check it before you rely on it." : "I've come up blank on that one, sir. Try putting it another way.");
}

// One question with no tools and no memory of anything, for text that can't be trusted (ask.js).
const plain = async (system, text, signal) => (await chat({ ...(await choose()), messages: [{ role: 'system', content: system }, { role: 'user', content: text }], signal })).content;

// Instructions for the local brain, cut down from Claude's: who he is, one short line for each action, and what small
// models need spelling out. Kept the same from turn to turn, so the model only has to read it once.
function instructions({ persona, memory = '', site = '', projects = '', skills = '', backup = false }) {
  const [who, rest = ''] = persona.replace("Mark's chief", 'his chief').split(/^You can control this Windows PC.*$/m), menu = T.actions(persona);
  const after = rest.split('\n').filter(l => l && !/^\s/.test(l) && !/WebSearch|Claude account/.test(l)).join('\n');
  return [
    who.trim().replace(/node src\/tools\/pc\.js /g, 'pc '),
    'You run on a local AI model on his own PC' + (backup ? ', standing in because the Claude brain is unavailable right now.' : ', with no account and nothing sent away except web lookups.'),
    'HOW TO WORK. Do things with your tools straight away, never just say you will. If an action below fits, use the pc tool with those words as args, e.g. {"args":"media pause"}. If you are not sure how one works, pc "help <action>" first. Answer from what the tool really said; if it failed, say so. For news, prices, sport, people or anything that may have changed, use web_search and then web_page on the best result; never answer those from memory. Plain chat needs no tool. When you are done, answer in one or two short spoken sentences, with no lists, headings or links.',
    'PC ACTIONS:\n' + menu.short.join('\n'),
    'To do things inside an app: pc args \'ui "open notepad ;; type hello ;; key ctrl+s"\'. After screen, ui look or camera look you are shown the picture.',
    after.replace(/node src\/tools\/pc\.js /g, ''),
    `His user folder is ${os.homedir()}.${projects ? ` Things he asks you to build go in their own folder under ${projects}.` : ''}${site ? ` His website files are in ${site}.` : ''}`,
    skills && 'For these jobs, read the instructions with read_file first:\n' + skills,
    memory && 'What you remember about him:\n' + (memory.length > 4000 ? memory.slice(0, 4000) + '\n(there is more: pc "recall <words>")' : memory),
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
