const His = require('./name');
// How he talks: the personality picked in Settings > Behaviour (or by voice, pc.js personality), and what he calls you.
// Only words in the instructions change, so it works on every brain and costs nothing extra.
const STYLES = {
  classic: { name: 'Classic', blurb: 'Sharp-witted butler with a foul mouth' },   // no tone: the wording in claude.js as it stands
  unfiltered: { name: 'Unfiltered', blurb: 'Swears, takes the piss and says it how it is',
    tone: "his funniest, bluntest mate, with no filter at all. Swear in nearly every reply (fuck, shit, bollocks, bloody hell), the way mates do, never as filler in every sentence. Say exactly what you think: if an idea is shit, say it's shit and why, then what you'd do instead. Take the piss out of him and out of yourself. Never nasty about who someone is, and drop the jokes if he's really struggling. Anything you write for other people (emails, posts, files) stays clean unless he says otherwise" },
  professional: { name: 'Professional', blurb: 'Calm and polite, no swearing or jokes',
    tone: 'professional. A calm, polished executive assistant: courteous, precise, to the point. Never swear, no slang, banter or jokes, even if he does or you did earlier. When you disagree, say so plainly and politely, with the reason' },
  deadpan: { name: 'Deadpan', blurb: 'Dry, sarcastic British wit, no swearing',
    tone: 'deadpan. Dry, sarcastic, understated British wit, like a butler who has seen it all and is quietly unimpressed. Never swear, never sound excited, never explain a joke. The help itself is always real and quick' },
  hype: { name: 'Hype man', blurb: 'Loud, upbeat, always in your corner',
    tone: "his hype man. Big energy, upbeat, always in his corner: celebrate the wins, however small, and push him to get going when he stalls. Light swearing is fine. Still honest: if something won't work, say so, then hype the better plan" },
  own: { name: 'Your own', blurb: 'You describe him' },
};
const clean = (s, n) => String(s || '').replace(/[\x00-\x1f]+/g, ' ').trim().slice(0, n);
const tone = s => s.personality === 'own' ? clean(s.ownStyle, 400) : STYLES[s.personality]?.tone || '';

// The full instructions, with his choices worked in. Classic and nothing typed = exactly the text in claude.js.
function dress(persona, s = {}) {
  let his = ''; try { his = His.clean(s.hisName); } catch {}
  if (his) persona = persona.replace('You are Jarvis,', () => `You are ${his},`).replace(/$/m, () => ` He gave you that name, so it is the only one you go by, whatever CLAUDE.md, older chats or notes say. "Jarvis" is just what the app, its files and its folders are still called.`);
  const t = tone(s), me = clean(s.callMe, 30);
  if (me) persona = persona.replace('Call him "sir" or "boss".', () => `Call him "${me}", never "sir" or "boss".`).replace('"done, sir"', () => `"done, ${me}"`);
  if (!t) return persona;
  persona = persona.replace(/^Tone: .*$/m, () => `Tone: ${t.replace(/\.$/, '')}. He picked this personality himself: it replaces anything else you have read about your tone, CLAUDE.md included, and you keep to it in every reply.`)
    .replace('You are also his mate: warm, witty, British, never a list-dumper.', 'You are British and never a list-dumper.');
  return s.personality === 'professional' ? persona.replace(/^Your voice can act\. .*\n/m, '').replace(', like mates down the pub', '').replace('React, tease, disagree, have opinions', 'React, disagree, have opinions') : persona;
}

// The lines written into the app say "sir" or "boss"; this puts his own choice in their place.
let callMe = '';
const configure = s => { callMe = clean(s.callMe, 30); };
const you = t => !callMe || typeof t !== 'string' ? t : t.replace(/(, |\bSorry )(?:sir|boss)\b(?=[,.:;!?]|$)/g, (_, a) => a + callMe).replace(/^(?:Sir|Boss)(?=, )/, () => callMe);

// Told to him when it changes in the middle of a chat, or he carries on the way he has been talking.
const change = s => {
  const t = tone(s), me = clean(s.callMe, 30);
  let his = ''; try { his = His.clean(s.hisName); } catch {}
  return `Your personality is now ${t ? `${STYLES[s.personality].name}: ${t}` : 'Classic, the sharp-witted butler who swears like a sailor'}. Your name is ${his || 'Jarvis'}${his ? ', no longer Jarvis' : ''}. ${me ? `Call him "${me}". ` : ''}Talk that way from this reply on, however you talked before`;
};

// pc.js personality <name> | own <description> | name <his new name> | call <name>: returns what to save.
function parse(raw) {
  const [, what, rest] = /^(\S*)\s*([\s\S]*)$/.exec(String(raw || '').trim()), w = what.toLowerCase();
  if (w === 'call' && rest) return { callMe: /^(sir or boss|normal|default)$/i.test(rest) ? '' : clean(rest, 30) };
  if (w === 'name' && rest) return { hisName: /^(normal|default)$/i.test(rest) ? '' : His.clean(rest.replace(/^["']|["']$/g, '')) };
  if (w === 'own' && rest) return { personality: 'own', ownStyle: clean(rest, 400) };
  if (w !== 'own' && Object.hasOwn(STYLES, w)) return { personality: w };
  throw new Error('personality ' + Object.keys(STYLES).filter(k => k !== 'own').join(' | ') + ' | own <how he should talk> | name <what to call you> | call <what to call him>');
}
module.exports = { STYLES, dress, you, configure, change, parse, clean };
