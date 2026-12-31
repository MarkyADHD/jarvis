// Hands-free: is he talking TO Jarvis, or only about him? Plain rules on the words heard, so it is instant, costs nothing
// and works the same on every brain. A wrong yes interrupts a stream, a wrong no means saying it again, so doubt is a no.
// "Hey Jarvis" is always for him. ponytail: English rules; ask the brain about the doubtful ones if these aren't enough.
if (typeof module !== 'undefined') require('../main/name');   // His: what he is called
const NAME = /\bjarvis\b(?!['’-]\w)/gi;
// What may come before his name and still open the sentence: "right, Jarvis ...".
const OPENER = /^(?:(?:hey|hi|hello|oi|yo|ok|okay|right|write|alright|so|oh|well|now|then|um+|uh+|er+|and|but|please|no|good (?:morning|afternoon|evening)|morning|evening)[\s,.!]*)*$/i;
const HEY = /\b(?:hey|hi|hello|oi|yo)[\s,]*$/i;
// How an order or a question to him starts.
const ASK = new RegExp('^(?:(?:ok|okay|right|alright|so|oh|well|now|no|and|then|just|please|actually|quickly|quick|go on)[\\s,]+)*(?:'
  + '(?:can|could|would|will) (?:you|we|i)\\b(?! (?:believe|imagine|hear|see))|(?:do|did|are|have) you\\b|am i\\b|(?:do|did|should|have) i\\b|(?:is|are|was|were|will|does|did|has) (?:it|there|that|this|my|the|any\\w*)\\b'
  + '|(?:what|who|when|where|why|how|which)(?:[\'’]?(?:s|re|ll|d))?\\b|i (?:need|want)\\b|i[\'’]?d like\\b|let[\'’]?s\\b|don[\'’]?t\\b'
  + '|(?:turn|switch|set|put|play|pause|stop|skip|resume|unpause|next|previous|mute|unmute|open|close|quit|exit|launch|load|start|fire up|run|show|find|search|look|google|check|read|write|type|press|hit|click|scroll|minimi[sz]e|maximi[sz]e'
  + '|lock|shut|restart|remind|remember|forget|add|remove|delete|cancel|send|save|make|create|build|draft|give|tell|say|take|get|go|call|book|order|move|change|dim|brighten|pair|connect|disconnect|help|explain|translate|calculate|work out|figure out'
  + '|fix|update|clip|record|join|leave|bring|focus|wake|sleep|louder|quieter|quiet|enough|wait|hang on|hold on|never ?mind|good ?night|volume|lights)\\b)', 'i');
// "Jarvis is brilliant", "Jarvis told me": what follows makes him the subject. Only when no comma was heard after his name.
const ABOUT = /^(?:['’]s\b|(?:and|or|but|who|which|that|as|with|from|in|on|at|for|to|just|also|always|never|actually|really|basically|even|still|already|probably|keeps?|kept|said|says|told|tells|did|does|doesn['’]?t|didn['’]?t|do|had|has|hasn['’]?t|was|wasn['’]?t|is|isn['’]?t|can|can['’]?t|could|couldn['’]?t|will|won['’]?t|would|wouldn['’]?t|should|might|must|may|got|gets|goes|went|came|comes|thinks|thought|knows|knew|wants|wanted|needs|needed|uses|used|runs|ran|works|worked|makes|made|gave|gives|started|stopped|broke|crashed|talks|talked|heard|hears|sounds|looks|seems|replied|answered|yesterday|again|himself|itself|app|project|video|cartoon|thing|stuff|stream|updates?)\b|\w+ed\b.*\b(?:yesterday|last (?:night|week|time|year)|earlier|himself|itself|on me|because|when)\b)/i;
// "turned the lights off" alone stays an order: that is also how "turn the lights off" is misheard.
// ... unless it is a question: "Jarvis can you", "Jarvis is it raining", "Jarvis is the door locked?"
const TURNED = /^(?:(?:can|can['’]?t|could|will|would|won['’]?t|should|might|may|do|did|does|is|was|has|had|isn['’]?t|didn['’]?t) (?:you|i|we|they|he|she|there|any\w*)|(?:is|was|will|would|could) it|has (?:my|the|this|that|it)\b.*(?:ed|come|gone|done|been))\b/i;
// Said after his name, comma or not, these describe him to somebody else.
const HIM = /^(?:or|he|he['’](?:s|ll|d)|his|him|who['’]s (?:my|a|an|the)|the one (?:i|we|he|that|from|in)|(?:that|it)['’]s (?:what|who|how|where) (?:he|i|we|it)|which (?:is|was)|(?:he['’]s |it['’]s |that['’]s |is |was )?(?:my|our|this|an?|the|like an?)(?: [\w-]+){0,3} (?:ai|a\.i|assistant|chat ?bot|bot|butler|app|program|robot))\b/i;
// Ending on one of these, the name about to come is what the sentence was about: "I was telling my mate about ... Jarvis".
const LEADS = /\b(?:about|to|with|called|named|says?|said|saying|ask(?:ed|ing)?|told|tell(?:ing)?|like|by|for|of|my|our|the|this|is|was|and|or|from|than|use|using|used|on|in|at|as|it['’]s|that['’]s|he['’]s|i['’]m|love|hate|call|calling|meet|met|got|have|has|had|see|seen|tried|try|open|close|quit|exit|launch|start|restart|update|fix|mute|show|stop|if|when|because|not|just|them|him|her|me|you|people|everyone|get|grab|fetch|download|install|beat)[\s.,…"“']*$/i;

// Questions that "Jarvis" is the answer to.
const NAMING = /\b(?:called?|names?|named|who(?:['’]s| is| was| did| made| does)|favou?rite|which)\b/i;

// A remark that ends on his name: "At least I go to work Jarvis". It's to him, unless its last word reaches for the name
// ("I downloaded Jarvis", "my new Jarvis") or introduces him ("this is my assistant, Jarvis", "Alexa, Siri, Jarvis").
const TAKES = /(?:\b(?:new|old|own|real|actual|original|other|another|proper|first|whole|needs?|want|wants|get|gets|give|gave|given|make|makes|made|build|built|break|broke|put|bring|brought|keep|keeps|kept|run|runs|ran|beat|beats|send|sent|show|shows|shown|showing|hear|heard|know|knows|knew|think|thinks|thought|reckon|turn|let|lets|find|found|buy|bought|sell|teach|taught|trust|thank|thanks to|blame|miss|prefer|hates|loves|likes|uses|calls|asks|tells|sees|watch|play|be|been|being|are|were|does|did|do|name|word|era|without|against|between|behind|before|after|over|into|onto|via|versus|vs|but|only|even|than|where|how|why|what|who|which|download|install|support|stand|reset|mention|describe|follow|share|improve|rebuild|rewrite|test|block|ban|rate|enjoy|check|finish|explain|train|except|besides|like|check(?:ed|ing)? out|set(?:ting)? up|(?:turn|switch|shut)\w* (?:on|off|up|down)|and now)|(?<!day)['’]s|\b(?:can|can['’]?t|cannot|could|couldn['’]?t|will|won['’]?t|would|wouldn['’]?t|should|shouldn['’]?t|must|gonna|wanna|might|\w+['’]ll|never|always|(?:trying|used|easy|hard|ages|hours|days|weeks|months|years|how|love|able|want(?:ed)?|had|have|need(?:ed)?) to) (?!(?:sleep|go|wait|breathe|lose|win|eat|talk|work|cope|stay|leave|die|drive|cook|sing|dance|cry|laugh|learn|listen|change|happen|help|care|do|be|move|focus|concentrate|remember|forget|relax|stop|die)$)\w+|(?!(?:tired|bored|died|knackered|need|red|bed|indeed|speed|feed|excited|annoyed|confused|finished|ed)$)\b\w{2,}ed|(?!(?:amazing|boring|annoying|interesting|embarrassing|disgusting|depressing|charming|kidding|joking|nothing|something|anything|everything|morning|evening|king|thing|ring|spring|wedding|boxing|swimming|fishing|shopping|gaming|starving|dying|freezing|leaving|going|coming|losing|winning|trying|working|sleeping|cooking|streaming)$)\b\w{2,}ing)$/i;
const NAMED = /(?:\b(?:called|named|says?|(?<!\bwhat (?:i|he|she|we|they|you) )said|saying|is|was|and|or|like|about|with)|\b(?:ai|a\.i|assistant|chat ?bot|bot|butler|app|program|robot|name)|,\s*[\w-]+)$/i;
// "I didn't ask you Jarvis" is to him, "I'll show you Jarvis" isn't.
const TO_ONE = /\b(?:you|me|him|her|them|people|everyone)$/i, HANDS = /\b(?:show|giv|gave|get|got|bring|brought|call|nam|ma[dk]e|sell|teach|taught|introduc)\w*\b[^,]*$/i;
const remark = (t, paused) => /\w/.test(t) && !NAMED.test(t) && (paused || (TO_ONE.test(t) ? !HANDS.test(t) : !cutOff(t.replace(/\bwhat \w+ said$/i, '')) && !TAKES.test(t)));

const cutOff = text => LEADS.test(text || '');
// Straight after a bare "Jarvis": anything goes, except carrying on about him.
const stillAbout = text => HIM.test(text) || /^(?:yeah|yep|which|and|that['’]s (?:his|what|my)|it['’]s (?:my|a|an)|i (?:built|made|called|named)|we (?:built|made|call))\b/i.test(text);

// heard: one phrase. before: what was said just before it, if the pause was short. Returns { rest: what he should do }
// ('' = only his name), or null when it isn't for him.
function forMe(heard, before = '') { const w = meant(His.swap(heard), His.swap(before)); return w && { rest: His.swap(w.rest) }; }
function meant(heard, before) {   // the rules, which know him as Jarvis (main/name.js)
  const t = String(heard || '').trim();
  for (const m of t.matchAll(NAME)) {
    const lead = t.slice(0, m.index), raw = t.slice(m.index + m[0].length), rest = raw.replace(/^[\s,.!?:;…-]+/, '');
    const head = lead.split(/(?<=[.!?])\s+/).pop(), first = !lead.trim();   // head: same sentence, before his name
    if (HEY.test(head) && OPENER.test(head)) return { rest };
    const comma = /^\s*[,.!?:;-]/.test(raw), question = /^[^.!]*\?/.test(rest);
    if (OPENER.test(head)) {
      if ((first || !lead.replace(head, '').trim()) && cutOff(before)) continue;
      if (!rest) {
        if (head === lead) return { rest };
        const asked = lead.trim().split(/(?<=[.!?])\s+/).pop();   // "Who won last night? Jarvis."
        if (!head && /\?$/.test(asked) && ASK.test(asked) && !NAMING.test(asked)) return { rest: asked };
        if (!head && /\.$/.test(asked) && asked.split(/\s+/).length > 2 && remark(asked.slice(0, -1), false)) return { rest: asked };
        continue;
      }
      if (HIM.test(rest) && !(question && ASK.test(rest))) continue;
      if (!comma && ABOUT.test(rest) && !question && !TURNED.test(rest)) continue;
      if (head !== lead && !ASK.test(rest)) continue;   // after chat to somebody else it has to be a clear order
      return { rest };
    }
    // His name after the order: "turn it up, Jarvis", "what's the time, Jarvis?", "turn it up, Jarvis, I can't hear it".
    const ask = head.replace(/[\s,]+$/, ''), paused = /,\s*$/.test(head);
    const last = !rest || /^(?:please|mate|thanks|thank you|now|will you|would you)\b[\s.!?]*$/i.test(rest) || /^\s*[.!?]/.test(raw);
    if (!ASK.test(ask)) { if (last && remark(ask, paused)) return { rest: ask }; continue; }
    if (!paused && cutOff(ask)) continue;
    if (!paused && /^(?:turn|switch|shut|fire|start) (?:on|off|up|down)$/i.test(ask)) continue;   // "turn off Jarvis"
    if (last) return { rest: ask };
    if (paused && comma && !HIM.test(rest) && !ABOUT.test(rest)) return { rest: ask + ', ' + rest };
  }
  return null;
}
// Should games and music go down for what is being said? Yes for a voice (p: how sure the voice detector is, for each piece of
// sound), since his name may come last. Not all through a chat with somebody else: after two phrases in a row that weren't for
// Jarvis everything is left alone, until one is or a minute goes by without a word. Singing fools the detector too, but
// goes quiet with the music: from then on (a minute again) only something louder than the song counts.
class Ear {
  run = 0; from = 0; till = 0; peak = 0; floor = 0; strays = 0; last = 0;
  feed(p, now, waiting, loud = 1) {   // waiting: "Jarvis." was just said, the order is next. loud: how loud that piece was
    if (now - this.last > 60000) this.strays = this.floor = 0;
    this.run = p > 0.5 && loud > this.floor ? this.run + 1 : 0; if (this.run < 2) return false;   // one piece alone is a cough or a key
    this.from ||= now; this.till = now; if (now - this.from < 300) this.peak = Math.max(this.peak, loud);
    return waiting || this.strays < 2;
  }
  phrase(his, now) {   // that phrase is over: was it for him?
    if (!his && this.from) { if (this.till - this.from > 500) this.strays++; else this.floor = this.peak * 1.3; this.last = now; }
    if (his) this.strays = this.floor = 0;
    this.from = this.peak = 0;
  }
}
if (typeof module !== 'undefined') module.exports = { ASK, forMe, cutOff, stillAbout, Ear };
