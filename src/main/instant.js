// The instant lane: everyday commands are recognised here and done straight away, without waiting for Claude.
// match() returns the steps for hands.js, or null = "not sure, let Claude have it". It must only say yes to plain
// commands: a wrong yes does the wrong thing, a wrong no just takes a couple of seconds longer.
const pc = require('../tools/pc');

const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
// "40", "forty", "forty five", "half", "a hundred", "max" -> 0-100, else null (speech recognition often writes numbers as words).
function percent(s) {
  s = s.toLowerCase().replace(/\s*(%|per ?cent)$/, '').replace(/-/g, ' ').trim();
  if (/^\d{1,3}$/.test(s)) return +s <= 100 ? +s : null;
  if (/^(half|halfway)$/.test(s)) return 50; if (/^(max|maximum|full|(a |one )?hundred)$/.test(s)) return 100;
  const [a, b] = s.split(' '); if (ONES.includes(s)) return ONES.indexOf(s);
  return TENS[a] ? (b ? (ONES.indexOf(b) > 0 && ONES.indexOf(b) < 10 ? TENS[a] + ONES.indexOf(b) : null) : TENS[a]) : null;
}
const KEYNAMES = { escape: 'esc', return: 'enter', 'space bar': 'space', spacebar: 'space', 'page down': 'pagedown', 'page up': 'pageup', control: 'ctrl' };
const asKey = s => { const k = s.toLowerCase().replace(/ key$/, ''), c = (KEYNAMES[k] || k).replace(/\bcontrol\b/g, 'ctrl').replace(/\s*(?:\+|\bplus\b)\s*|(?<=\b(?:ctrl|alt|shift|win)) /g, '+'); try { pc.comboCodes(c); return c; } catch { return null; } };
const TIDY = [/^(?:hey|ok|okay|yo)?[\s,]*jarvis\b[\s,.!:-]*/i, /^(?:(?:can|could|would|will) you|please|just|go ahead and|now|right|ok|okay|quickly)\b[\s,]+/i, /[\s,]+(?:please|for me|now|sir|mate|thanks|thank you|jarvis|real quick|quickly)$/i];
function tidy(t) {
  t = String(t).trim();
  for (let prev; prev !== t;) { prev = t; t = t.replace(/[\s.!?]+$/, ''); for (const r of TIDY) t = t.replace(r, ''); }
  return t;
}
const site = s => /^(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/\S*)?$/i.test(s) ? 'https://' + s : null;
// An app he can only mean one way: a built-in name, or the full name / a whole word of a Start menu entry.
function app(name, apps, exact) {
  const n = name.toLowerCase().replace(/^(?:the|my|up)\s+/, '').replace(/\s+(?:app|application|program)$/, '').trim(); if (!n || n.length < 2) return null;
  if (pc.APPS[n]) return n;
  const hit = pc.findApp(n, apps); if (!hit) return null;
  const h = hit.Name.toLowerCase();
  return h === n || (!exact && (' ' + h.replace(/[^a-z0-9]+/g, ' ') + ' ').includes(' ' + n + ' ')) ? n : null;
}

// One command -> its steps, or null.
function one(t, c) {
  let m; const l = t.toLowerCase(), is = r => (m = r.exec(l));
  if (is(/^type (?:out |in )?(.+?)(?:,? (?:and |then |and then )(?:press|hit) (enter|return|tab))?$/)) {   // his own words keep their capitals
    const said = t.slice(l.indexOf(m[1], 5)).slice(0, m[1].length); return ['type ' + said, ...(m[2] ? ['key ' + (KEYNAMES[m[2]] || m[2])] : [])];
  }
  if (is(/^(?:(?:turn|set|put|change) )?(?:the |my )?(?:volume|sound) (?:to |at |up to |down to )?(.+)$/) && (percent(m[1]) != null)) return ['volume ' + percent(m[1])];
  if (is(/^(?:(?:turn|put) )?(?:the |my )?(?:volume|sound|it|that|this|music)(?: volume)? (up|down)(?: a (?:bit|little))?$/) || is(/^(?:turn|put) (up|down) (?:the )?(?:volume|sound|music)(?: a (?:bit|little))?$/)) return ['volume ' + m[1]];
  if (is(/^(louder|quieter)$/)) return ['volume ' + (m[1] === 'louder' ? 'up' : 'down')];
  if (is(/^(?:mute|unmute)(?: (?:the )?(?:sound|volume|pc|computer|audio))?$/)) return ['volume mute'];
  if (is(/^(?:pause|stop)(?: (?:the |this |my )?(?:music|song|track|video|spotify|playback))$/) || /^(?:turn|switch|shut) (?:off (?:the |this |that )?(?:music|song)|(?:the |this |that )?(?:music|song) off)$/.test(l) || l === 'pause' || l === 'pause it') return ['media pause'];
  if (is(/^(?:play|resume|unpause|start)(?: (?:the |my |some )?(?:music|song|track|video|spotify|playback))$/) || /^(?:play|resume|unpause)(?: it)?$/.test(l)) return ['media play'];
  if (is(/^(?:next|skip)(?: (?:the |this |to the next )?(?:song|track|one))?$/) || /^skip (?:it|this|that)$/.test(l)) return ['media next'];
  if (is(/^(?:previous|last)(?: (?:song|track))$/) || /^go back (?:a|one) (?:song|track)$/.test(l)) return ['media previous'];
  if (is(/^(?:turn |switch )?(?:the |my |all the )?lights (on|off)$/) || is(/^(?:turn|switch) (on|off) (?:the |my |all the )?lights$/)) return ['lights ' + m[1]];
  if (is(/^(?:(?:set|turn|dim|put) )?(?:the |my )?lights (?:to |at |down to |up to )(.+)$/) && percent(m[1]) != null) return ['lights ' + percent(m[1])];
  if (is(/^scroll (up|down)(?: (a (?:bit|little)|a lot|more|again))?$/)) return [`scroll ${m[1]} ${/bit|little/.test(m[2] || '') ? 3 : m[2] === 'a lot' ? 20 : 7}`];
  if (/^(?:minimi[sz]e (?:everything|all|all (?:the |my )?windows)|show (?:me )?(?:the |my )?desktop)$/.test(l)) return ['desktop'];
  if (/^(?:(?:go|get|jump|come|put yourself|show yourself|project yourself) (?:up )?(?:on|onto|on to) (?:the |my )?(?:wall|projector)|(?:(?:turn|switch) (?:on )?|start |open )?(?:the |my )?projector(?: mode)?(?: on)?)$/.test(l) && !/^(?:turn|switch) (?:the |my )?projector$/.test(l)) return ['projector on'];
  if (/^(?:(?:get|come|go) off (?:the |my )?(?:wall|projector)|(?:(?:turn|switch) (?:off )?|stop |close )?(?:the |my )?projector(?: mode)?(?: off)?)$/.test(l) && /off|stop|close/.test(l)) return ['projector off'];
  if (is(/^(open|start|launch|bring up|show me|close|stop|shut)(?: up)? (?:the |my )?(?:(?:glass |hand )?board|bare ?hands?(?: board| tab)?)$/)) return ['hands ' + (/close|stop|shut/.test(m[1]) ? 'close' : 'start')];
  if (/^(?:(?:calibrate|learn) (?:to )?my (?:voice|accent)|(?:(?:start|do|open|run) )?(?:a |the )?voice calibration)$/.test(l)) return ['calibrate'];
  if (/^(?:re-?)?scan (?:the |my )?wall(?: again)?$/.test(l)) return ['projector scan'];
  if (is(/^(?:where is|where's|point (?:at|to)|show me|find) (?:the |my )?(.+?) on (?:the|my) wall$/)) return ['projector point ' + m[1]];
  if (/^lock (?:the |my )?(?:pc|computer|screen)$/.test(l)) return ['lock'];
  if (/^(?:open )?(?:a )?new tab$/.test(l)) return ['key ctrl+t'];
  if (/^close (?:this |the |that )?tab$/.test(l)) return ['key ctrl+w'];
  if (/^next tab$/.test(l)) return ['key ctrl+tab'];
  if (/^re-?open (?:the |that )?(?:last |closed )?tab$/.test(l)) return ['key ctrl+shift+t'];
  if (/^refresh(?: (?:the |this )?page)?$/.test(l)) return ['key f5'];
  if (/^close (?:this|the|that)(?: window| app)?$/.test(l)) return ['close'];
  if (is(/^(?:press|hit) (?:the )?(.+)$/) && asKey(m[1])) return ['key ' + asKey(m[1])];
  // Anything that spends, sends or deletes goes through Claude, who can check first.
  if (is(/^(?:click|press|hit)(?: on)? (?:the )?(.+?)(?: (?:button|link|tab|icon))?$/) && m[1].split(' ').length <= 5 && !/^(?:it|that|this|there|here|play)$|\b(?:buy|pay|purchase|order|checkout|send|post|delete|remove|erase|format|uninstall|reset)\b/.test(m[1])) return ['click ' + m[1]];
  if (is(/^(?:open|launch|load|fire up|bring up|start|go to)(?: up)? (.+)$/)) {
    const url = site(m[1].replace(/ dot /g, '.')); if (url) return ['open ' + url];
    if (l.startsWith('go to')) { const n = app(m[1], c.apps, true); return n && /^https:/.test(pc.APPS[n] || '') ? ['open ' + n] : null; }
    const n = app(m[1], c.apps, l.startsWith('start')); return n ? ['open ' + n] : null;
  }
  if (is(/^(?:switch to|focus(?: on)?|show me) (.+)$/)) { const n = app(m[1], c.apps); return n ? ['focus ' + n] : null; }
  if (is(/^(?:close|quit|exit)(?: down)? (.+)$/)) { const n = app(m[1], c.apps); return n && !/jarvis/.test(n) ? ['close ' + n] : null; }
  if (c.spotify && is(/^play (?:the )?(?:(song|track|album|artist|playlist) )?(.+?)(?: on spotify)?$/) && !/^(?:me|my|a|an|some|something|anything|that|this|it|with|games?|the)\b/.test(m[2]) && m[2].split(' ').length <= 8 && !app(m[2], c.apps))
    return [`spotify play ${m[1] === 'song' ? 'track' : m[1] || 'track'} ${m[2]}`];
  return null;
}

// ctx: { apps: Start menu list, spotify: connected? }. A sentence with several commands only counts if every part does.
function match(text, ctx = {}) {
  const c = { apps: [], ...ctx }, t = tidy(text); if (!t || t.length > 200 || /\n/.test(t)) return null;
  const whole = one(t, c); if (whole) return whole;
  const parts = t.split(/\s*,\s*(?:and\s+)?(?:then\s+)?|\s+(?:and then|and|then)\s+/i).map(tidy).filter(Boolean);
  if (parts.length < 2 || parts.length > 5) return null;
  const all = parts.map(p => one(p, c)); return all.every(Boolean) ? all.flat() : null;
}
// Safe to do the moment he pauses, before we're certain he has finished talking: nothing that types, clicks or closes.
const early = steps => !!steps && steps.every(s => /^(?:open|focus|volume|media|lights|scroll|desktop)\b/.test(s));

const ACKS = ['Done, sir.', 'Sorted, boss.', 'There you go, sir.', 'Done, boss.'];
let ack = 0;
// What he says afterwards. Quiet things (volume, music, scrolling, tabs) get text only: talking over them is daft.
function reply(steps) {
  const loud = steps.some(s => !/^(?:volume|media|scroll|key|type|spotify)\b/.test(s));
  return { text: ACKS[ack++ % ACKS.length], speak: loud };
}
module.exports = { match, early, reply, percent };
