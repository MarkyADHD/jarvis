// Jarvis speaks up first: a rundown when he first sits down, a warning before calendar events, and jobs that are waiting
// on him. Plain code decides and writes the words, so it costs no Claude usage. main.js calls tick() once a minute.
// He holds his tongue during full-screen games and streams, conversation mode and while busy; see `quiet` in main.js.
const fs = require('fs');

const MIN = 60000, WARN = 10 * MIN, LATE = 15 * MIN, AWAY = 3 * 60 * MIN;   // LATE: still worth telling him when a game kept him quiet
const LEVELS = ['normal', 'less', 'off'];   // less = no rundown
const clock = d => { d = new Date(d); const h = d.getHours() % 12 || 12, m = d.getMinutes(); return `${h}${m ? ':' + String(m).padStart(2, '0') : ''}${d.getHours() < 12 ? 'am' : 'pm'}`; };
const list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1);
const cut = (s, n) => { s = String(s).replace(/\s+/g, ' ').trim().replace(/[.!]+$/, ''); return s.length > n ? s.slice(0, n).replace(/\s\S*$/, '') + '...' : s; };
const isDay = (d, now) => new Date(d).toDateString() === new Date(now).toDateString();
const few = a => a.length > 4 ? [...a.slice(0, 4), `${a.length - 4} more`] : a;   // read out loud, so kept short

// pc.js weather's line, said the way a person would.
function sky(line) {
  const m = /now (-?\d+)°C[^,]*, ([^,]+),.*?Today -?\d+ to (-?\d+)°C, (\d+)% rain/.exec(line || '');
  return m ? `It's ${m[1]} degrees, ${m[2].toLowerCase()}, high of ${m[3]}${m[4] >= 40 ? `, ${m[4]} percent chance of rain` : ''}.` : '';
}
const OPEN = ['here\'s the bloody state of play.', 'right, here\'s your day.', 'let\'s get this shit moving.'];
function rundown(now, { events = [], reminders = [], weather = '' }) {
  const evs = events.filter(e => isDay(e.start, now) && (e.allDay || new Date(e.start) > now)), rs = reminders.filter(r => isDay(r.at, now) && new Date(r.at) > now);
  const say = [evs.length && `On the calendar: ${list(few(evs.map(e => cut(e.title, 80) + (e.allDay ? '' : ' at ' + clock(e.start)))))}.`,
    rs.length && `Reminders: ${list(few(rs.map(r => `${cut(r.text, 80)} at ${clock(r.at)}`)))}.`, sky(weather)].filter(Boolean);
  if (!say.length) return '';
  if (!evs.length && !rs.length) say.unshift('Nothing booked in.');
  return `${new Date(now).getHours() < 12 ? 'Morning' : 'Afternoon'}, sir, ${OPEN[new Date(now).getDate() % OPEN.length]} ${say.join(' ')}`;
}
function warning(e, now) {
  const m = Math.round((new Date(e.start) - now) / MIN), t = cut(e.title, 100), n = Math.abs(m) + (Math.abs(m) === 1 ? ' minute' : ' minutes');
  return m > 0 ? `Heads up, sir: ${t} in ${n}.` : m < 0 ? `Sir, ${t} started ${n} ago. I kept my mouth shut while you were busy.` : `Sir, ${t} is starting now.`;
}
const waiting = js => js.length === 1 ? `Your ${cut(js[0].name, 60)} job is stuck on you, sir: ${cut(js[0].needs, 200)}.` : `${js.length} jobs are stuck on you, sir: ${list(js.map(j => cut(j.name, 60)))}. The details are in the chat.`;

// d: level(), present() (at the PC), busy() (mid-conversation), quiet() (game or stream, async), events(), reminders(), weather() (async), say(text), phone(text)
class SpeakUp {
  constructor(file, d) {
    this.file = file; this.d = d; this.jobs = []; this.due = new Map(); this.running = false;
    this.s = { active: 0, sat: '', done: '', told: [] };   // last seen at the PC; day he sat down; day of the last rundown; events already mentioned
    try { Object.assign(this.s, JSON.parse(fs.readFileSync(file, 'utf8'))); } catch {}
  }
  save() { this.saved = this.s.active; try { fs.writeFileSync(this.file, JSON.stringify(this.s)); } catch {} }
  hold() { for (const x of this.due.values()) x.held = true; }
  job(r) { if (this.d.level() !== 'off') this.jobs = [...this.jobs.filter(j => j.name !== r.name), { name: r.name, needs: r.needs }]; }
  async tick(now = Date.now()) {
    if (this.running) return; this.running = true;
    try { await this._tick(now); } finally { this.running = false; }
  }
  async _tick(now) {
    const d = this.d, s = this.s, day = new Date(now).toDateString(), h = new Date(now).getHours(), here = d.present();
    if (here) {
      if (now - s.active >= AWAY && h >= 5) s.sat = day;   // hours away from the PC, so he has just sat down (still up at 5am doesn't count)
      s.active = now; if (now - (this.saved || 0) > 10 * MIN) this.save();
    }
    const level = d.level();
    if (level === 'off') { this.jobs = []; this.due.clear(); return; }
    const events = await d.events();
    for (const e of events) {
      const left = new Date(e.start) - now, k = e.title + e.start;
      if (!e.allDay && left > 0 && left <= WARN && !s.told.includes(k)) this.due.set(k, this.due.get(k) || { e });
    }
    for (const [k, x] of this.due) if (now - new Date(x.e.start) > (x.held ? LATE : 0)) this.due.delete(k);
    const morning = level === 'normal' && s.sat === day && s.done !== day && h >= 5 && h < 15;
    const jobs = morning || (h >= 8 && h < 23) ? this.jobs : [];   // nothing about jobs late at night
    if (!(morning || this.due.size || jobs.length)) return;
    if (here && d.busy()) { this.hold(); return; }
    if (!here || await d.quiet()) {   // can't be told out loud: his phone, once each. Still said later if he comes back in time
      if (here) this.hold();
      const due = [...this.due.values()].filter(x => !x.sent), js = jobs.filter(j => !j.sent); for (const x of [...due, ...js]) x.sent = true;
      const text = [...due.map(x => warning(x.e, now)), js.length && waiting(js)].filter(Boolean).join(' ');
      if (text) await d.phone(text);
      return;
    }
    const due = [...this.due], text = [morning && rundown(now, { events: events.filter(e => !this.due.has(e.title + e.start)), reminders: d.reminders(), weather: await d.weather() }),
      ...due.map(([, x]) => warning(x.e, now)), jobs.length && waiting(jobs)].filter(Boolean).join(' ');
    if (d.busy()) return;   // he started talking while the weather was being fetched: next minute will do
    if (morning) s.done = day;
    for (const [k] of due) { this.due.delete(k); s.told = [...s.told, k].slice(-30); }
    this.jobs = this.jobs.filter(j => !jobs.includes(j)); this.save();
    if (text) d.say(text);
  }
}

module.exports = { SpeakUp, LEVELS, rundown, warning, waiting, sky };
