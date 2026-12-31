// Renamed, on a real local model: does he go by the new name, and can he be renamed by asking? node tests/windows/name.js
// By hand: Actions > Local brain > Run workflow, test: name.
const His = require('../../src/main/name'), style = require('../../src/main/style'), pc = require('../../src/tools/pc'), local = require('../../src/main/local'), setup = require('../../src/main/localsetup'), { Claude } = require('../../src/main/claude');
(async () => {
  const model = await setup.install(() => {}); local.configure({ model });
  const c = new Claude(); c.localOnly = true; c.context = 'His name is Sam. He drives a blue Mini.'; let s = {}, bad = 0, tools = [];
  const be = next => { s = next; His.set(s.hisName); style.configure(s); c.style = s; };
  require('../../src/main/bridge').serve(pc.DATA, { personality: raw => { be({ ...s, ...style.parse(raw) }); return 'done: ' + style.change(s); } });   // stands in for the app
  c.on('tool', t => tools.push(t.name + ' ' + JSON.stringify(t.input).slice(0, 160)));
  const ask = async (text, ok) => {
    c.localHistory = []; tools = []; const t0 = Date.now(), done = new Promise(r => c.once('done', r)); c.send(text); const { text: said } = await done, pass = !!ok(said); if (!pass) bad++;
    console.log(`${pass ? 'ok    ' : 'FAILED'} "${text}" (${Math.round((Date.now() - t0) / 1000)} s)  ${tools.join(' | ') || 'no tools'}\n         > ${said.replace(/\s+/g, ' ').slice(0, 400)}`);
  };
  be({ hisName: 'Friday' });
  await ask("What's your name?", t => /friday/i.test(t) && !/i['’]?m jarvis|name is jarvis/i.test(t));
  await ask('Evening Friday, how are you doing?', t => t && !tools.length);
  await ask('Are you Jarvis?', t => /friday/i.test(t));
  await ask('Friday, what car do I drive?', t => /mini/i.test(t));
  await ask("I'm going to call you Max from now on", () => s.hisName === 'Max' && !s.callMe);
  be({}); await ask('Your name is Friday now', () => s.hisName === 'Friday' && !s.callMe);
  be({}); await ask('Call me Dave', () => s.callMe === 'Dave' && !s.hisName);   // his name for you, not yours for him
  be({}); await ask("What's your name?", t => /jarvis/i.test(t));
  console.log(`${bad} of 8 went wrong with ${model}`); process.exit(bad > 1 ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
