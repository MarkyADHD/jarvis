// What he is called. Jarvis unless somebody picks another name in Settings > Behaviour (or by voice, pc.js personality name).
// Every rule about what is said to him is written for "Jarvis", so swap() trades the two names: rules see "Jarvis" where the
// new name was said, and the new name where "Jarvis" was (so the old one stops calling him). Swapping again puts it all back.
// Shared: the HUD, overlay and wall load this file as well, and the phone gets it through phone.js.
const His = (() => {
  const WAS = 'Jarvis', L = '\\p{L}\\p{N}', plain = s => s.normalize('NFD').replace(/\p{M}/gu, '');
  // Words he listens for as orders, or that are in every other sentence: calling him that would break one or the other.
  const TAKEN = new Set('stop pause play skip next mute unmute resume cancel yes no ok okay hey hi hello yo you me it the and so a an i he she we they sir boss mate please wait quiet enough louder quieter lights music what now right'.split(' '));
  const spec = n => n.split(/[\s.-]+/).filter(Boolean).map(w => w.replace(/['’]/g, "['’]?")).join('[\\s.-]+');
  const his = { name: WAS };   // name: as he typed it

  // What was typed -> the name to save ('' = Jarvis). Throws, in words for the person, when it can't be used.
  his.clean = raw => {
    const n = String(raw ?? '').normalize('NFC').replace(/\s+/g, ' ').trim(), word = said(n);
    if (!n || /^jarvis$/i.test(word)) return '';
    if (n.length > 24) throw new Error('That name is too long. 24 letters at most.');
    if (!/^[\p{L}\p{M}\p{N} .'’-]+$/u.test(n) || (word.match(/\p{L}/gu) || []).length < 2) throw new Error('A name needs at least two letters, and no symbols.');
    if (TAKEN.has(word.toLowerCase())) throw new Error(`"${n}" is a word I listen for. Pick another name.`);
    return n;
  };
  const said = n => /^(?:\p{L}\.){2,}\p{L}?$/u.test(n) ? n.replace(/\./g, '') : n;   // F.R.I.D.A.Y. is spoken, and heard, as Friday

  let word, any, lead, tail;
  his.set = raw => {
    let n = ''; try { n = his.clean(raw); } catch {}   // a hand-edited settings file must not stop him starting
    his.name = n || WAS; his.renamed = !!n; word = said(his.name);
    const forms = [...new Set([word, plain(word)])].map(spec).join('|');
    any = new RegExp(`(?<![${L}])(?:(${forms})|jarvis)(?![${L}])`, 'giu');
    lead = new RegExp(`^\\s*(?:(?:hey|ok|okay|yo)[\\s,]+)?(?:${forms})(?![${L}'’])[\\s,.!?:-]*`, 'iu');
    tail = new RegExp(`,\\s*(?:${forms})[\\s.!?]*$`, 'iu');
    // On the screen: the big letters in the reactor, and how much smaller a long name has to be to fit there.
    his.mark = n ? n.toUpperCase() : 'J.A.R.V.I.S.'; his.fit = Math.min(1, 9 / his.mark.replace(/\./g, '').length);
    paint();
  };
  his.swap = t => his.renamed && typeof t === 'string' ? t.replace(any, (_m, n) => n ? WAS : word) : t;
  // "Friday, open Spotify" and "turn it up, Friday" without the name. Only where it can't be part of what he wants ("remind me Friday").
  his.strip = t => String(t).replace(lead, '').replace(tail, '');

  // Speech recognition spells a name its own way ("Karin", "Geeves"). Put right where it can only be a name: at the start, before
  // a comma or after "hey", one or two letters out and the same consonants. Short names have too many neighbours (Tim, Tom).
  // ponytail: sound-alikes by spelling; if real names still get missed, let him record his name and compare the sound.
  const bones = w => plain(w).toLowerCase().replace(/ph/g, 'f').replace(/x/g, 'ks').replace(/[ckq]/g, 'k').replace(/z/g, 's').replace(/[gj]/g, 'j').replace(/d/g, 't').replace(/b/g, 'p').replace(/v/g, 'f').replace(/[aeiouhwy'’]/g, '').replace(/(.)\1+/g, '$1');
  const apart = his.apart = (a, b) => { let row = [...Array(b.length + 1).keys()]; for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next.push(Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1]))); row = next; } return row.at(-1); };
  his.heard = t => !his.renamed || word.length < 5 || /[^\p{L}]/u.test(word) ? t : t.replace(/^((?:hey|ok|okay|yo)[\s,]+)?([\p{L}'’]+)(?=([,.!?]|$)?)/iu, (m, hey = '', w, end, at, all) => {
    const alone = end !== undefined && (end || !all.slice(m.length));
    return (hey || alone) && bones(w) === bones(word) && apart(plain(w).toLowerCase(), plain(word).toLowerCase()) <= (word.length > 6 ? 2 : 1) ? hey + word : m;
  });

  // Everything on the page that says Jarvis, found once, before there is any chat on it.
  const spots = [];
  if (typeof document !== 'undefined') {
    const w = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    for (let n; (n = w.nextNode());) {
      if ((n.closest ? n : n.parentNode).closest('[data-was]')) continue;   // the setting itself explains what the old name was
      if (n.nodeType === 3) { if (/Jarvis/.test(n.data) && !/^(?:SCRIPT|STYLE)$/.test(n.parentNode.nodeName)) { const was = n.data; spots.push(() => { n.data = was.replace(/Jarvis/g, () => his.name); }); } }
      else for (const a of ['title', 'aria-label', 'placeholder']) { const was = n.getAttribute(a); if (was?.includes('Jarvis')) spots.push(() => n.setAttribute(a, was.replace(/Jarvis/g, () => his.name))); }
    }
  }
  const paint = () => spots.forEach(f => f());

  let saved = ''; try { saved = localStorage.getItem('jarvis.name') || ''; } catch {}
  his.set(saved);
  if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('storage', e => { if (e.key === 'jarvis.name') his.set(e.newValue); });   // the overlay and the wall follow the HUD
  return his;
})();
if (typeof module !== 'undefined') module.exports = globalThis.His = His;
