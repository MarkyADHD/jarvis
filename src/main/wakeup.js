// What he says and plays when he is woken like in the film ("wake up, daddy's home"). Fixed lines, so it is instant, costs
// nothing and works with any brain or none. The entrance itself is src/renderer/wakeup.js.
const fs = require('fs'), path = require('path'), { pathToFileURL } = require('url');
const SONG = 'Should I Stay or Should I Go The Clash';   // played from his own Spotify: no recording ships with Jarvis
const AUDIO = /\.(mp3|m4a|aac|wav|ogg|opus|flac|webm)$/i;
const LINES = ['the lights are on and nothing is on fire', 'everything is warmed up and I have touched nothing I shouldn\'t have', 'I was only resting my circuits',
  'the place has been far too quiet without you', 'all systems are up, and so am I'];
// next: the first thing in his diary, { at, text }, if it is today.
function line(now = new Date(), next = null, pick = Math.random()) {
  const h = now.getHours(), hello = h < 5 ? 'Up late, sir' : h < 12 ? 'Good morning, sir' : h < 18 ? 'Good afternoon, sir' : 'Good evening, sir';
  const at = next && new Date(next.at), today = at && at > now && at.toDateString() === now.toDateString();
  return `${hello}: ${LINES[Math.floor(pick * LINES.length) % LINES.length]}.` + (today ? ` Next up, ${String(next.text).slice(0, 80)} at ${at.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}.` : '');
}
// set: what he chose (undefined = never touched it, '' = no song). -> { file: address } | { spotify: words, own } | {}
function song(set) {
  const s = set === undefined ? SONG : String(set).trim(); if (!s) return {};
  if (!path.isAbsolute(s) && !path.win32.isAbsolute(s)) return { spotify: s, own: s !== SONG };
  if (!AUDIO.test(s) || !fs.existsSync(s)) return { error: `I can't find your wake-up song: ${s}` };
  return { file: pathToFileURL(s).href };
}
module.exports = { line, song, SONG, AUDIO };
