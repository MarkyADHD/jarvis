// Routines he has taught, for the local brain: small models tick "bedtime" off with a "lights off, sir" and do nothing, so
// hearing that he is teaching, using, changing or dropping one is not left to them. Plain code, no extra model calls. Claude
// needs none of this. They are kept as memories, "When he says <words>: <steps>" (vault.js).
const His = require('./name');
const FILLER = new Set("i im i'm am its it's it is time for to right mate ok okay jarvis now sir boss please the a an hey yo well then alright so and just".split(' '));
const words = t => String(t).toLowerCase().replace(/[’`]/g, "'").match(/[\p{L}\p{N}']+/gu) || [];
const core = t => { const w = words(t).map(x => x.replace(/^'+|'+$/g, '')).filter(Boolean), c = w.filter(x => !FILLER.has(x)); return (c.length ? c : w).join(' '); };
// From his instructions, where vault.boot() puts them first.
const list = system => [...(/^Routines he taught you[^\n]*\n((?:- .+\n?)+)/m.exec(system)?.[1] || '').matchAll(/^- When he says (.+?): (.+)$/gm)].map(m => ({ says: m[1].replace(/^["']|["']$/g, ''), steps: m[2] }));
const VERB = /\s(?=(?:turn|switch|set|put|play|pause|stop|open|close|start|launch|mute|dim|tell|show|read|give|remind|lock|shut|send|save|check|make|run|do|you|i want|i'd like)\b)/i;

// "When I say bedtime, turn the lights off and pause the music" -> { says, steps }, or null.
function teach(text) {
  const m = /^(?:(?:hey|ok|okay|right|so|now|jarvis|from now on|please|remember(?: this| that)?|i want you to (?:remember|learn)(?: this| that)?|new routine)[\s,.:!-]+)*(?:when(?:ever)?|if|any ?time|every ?time) i (?:say|tell you|shout|type)(?: that| to you)?\s+(.+)$/is.exec(String(text).trim()); if (!m || /\?\s*$/.test(m[1])) return null;
  const quoted = /^(["“'‘])(.+?)["”'’](?=[\s,.:])[\s,.:]*(.+)$/s.exec(m[1]), at = quoted ? null : /[,:]\s/.exec(m[1]) || VERB.exec(m[1]); if (!quoted && !at) return null;
  const says = (quoted ? quoted[2] : m[1].slice(0, at.index)).replace(/[:"“”]/g, '').trim();
  const steps = (quoted ? quoted[3] : m[1].slice(at.index + at[0].length)).replace(/^(?:(?:then|i want you to|i'd like you to|you should|you|can you|please)\s+)+/i, '').replace(/\s+/g, ' ').replace(/["“”]/g, '').replace(/[.!\s]+$/, '');
  return says && words(says).length <= 8 && steps.length > 3 && !/^(?:what|why|how|who|do you|does|did|will|would|are|is|don't you|it means|i mean)\b/i.test(steps) ? { says, steps } : null;
}

// "Leave the volume alone at bedtime" -> the steps without that one, or null when it isn't as plain as that (then the model does it).
const split = steps => steps.split(/(\s*,\s*(?:and then |and |then )?|\s+(?:and then|and|then)\s+)/), count = steps => (split(steps).length + 1) / 2;
function without(text, r) {
  if (!/\b(?:leave|skip|don't|do not|without|remove|no more|no longer|never)\b/i.test(text) || /\b(?:instead|but|also|add|change|until|unless|only|to \w+$|it to)\b|\d/i.test(text)) return null;
  const small = 'leave skip without remove more longer never not alone from now on at in when i say turn set put off do it that this one step part bit routine any touch with my me his him'.split(' ');
  const main = t => core(t).split(' ').filter(w => !small.includes(w) && w !== "don't"), his = main(text).filter(w => !words(r.says).includes(w));
  const bits = split(r.steps), hit = bits.flatMap((b, i) => i % 2 === 0 && main(b).some(w => his.includes(w)) ? [i] : []);
  if (hit.length !== 1 || bits.length < 3) return null;
  bits.splice(hit[0] ? hit[0] - 1 : 0, 2); return bits.join('').trim();
}

// What this message has to do with his routines: { do: 'teach'|'forget'|'run'|'about', ... }, or null.
function hear(text, system) {
  text = His.strip(text);
  const t = teach(text), all = list(system); if (t) return { do: 'teach', ...t };
  const c = core(text), r = all.find(x => core(x.says) === c); if (r) return { do: 'run', ...r };
  const its = all.filter(x => (' ' + words(text).join(' ') + ' ').includes(' ' + core(x.says) + ' ')).sort((a, b) => b.says.length - a.says.length)[0], q = /\?\s*$|^\W*(?:what|which|how|do|does|did|can|when|why)\b/i.test(text);
  if (its && !q && /\b(?:forget|delete|remove|scrap|bin|drop|cancel|get rid of|lose)\b/i.test(text) && (/\broutine\b/i.test(text) || words(text).length <= words(its.says).length + 4) && !/\b(?:from|part|step|bit|instead|except|but)\b/i.test(text)) return { do: 'forget', ...its };
  if (its && !q && /\b(?:from now on|instead|no longer|any ?more|don't|do not|leave|also|as well|too|add|change|update|without|remove|stop|skip|always|never)\b/i.test(text)) { const left = without(text, its); return left ? { do: 'teach', says: its.says, steps: left, changed: true } : { do: 'change', ...its }; }
  if (/\b(?:what|which|list|tell me|show me|read out|remind me of)\b[^.]*\b(?:my routines|routines (?:have i|do you|did i|are|i(?:'ve)?)\b)/i.test(text)) return { do: 'list', all };
  return /\broutines?\b/i.test(text) ? { do: 'about', all } : null;
}
module.exports = { list, teach, hear, core, count };
