// Speaking up first: what he says, and above all when he keeps quiet.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const { SpeakUp, rundown, sky } = require('../src/main/speakup');
const at = t => new Date(`2026-12-24T${t}:00`).getTime(), iso = t => new Date(at(t)).toISOString();
const SKY = 'Hull: now 6°C (feels 2°C), Overcast, wind 14 km/h, humidity 80%. Today 3 to 8°C, 60% rain. Tomorrow 1 to 5°C, fog, 0% rain.';
function rig(o = {}) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jspeak-')), 's.json'), said = [];
  const x = { level: 'normal', here: true, busy: false, quiet: false, events: [], rems: [], asked: 0, phone: [], said, file, ...o };
  const make = () => new SpeakUp(file, { level: () => x.level, present: () => x.here, busy: () => x.busy, quiet: async () => { x.asked++; return x.quiet; },
    events: async () => x.events, reminders: () => x.rems, weather: async () => SKY, say: t => said.push(t), phone: async t => { x.phone.push(t); } });
  x.up = make(); x.restart = () => { x.up = make(); }; x.go = t => x.up.tick(at(t)); return x;
}
const dentist = { title: 'Dentist', start: iso('15:00'), allDay: false };

test('the rundown comes once, when he first sits down', async () => {
  const x = rig({ here: false, events: [dentist, { title: 'Bin day', start: iso('00:00'), allDay: true }], rems: [{ at: iso('18:30'), text: 'feed the cat' }] });
  await x.go('08:00'); assert.deepEqual(x.said, []);
  x.here = true; await x.go('09:00'); assert.equal(x.said.length, 1);
  assert.match(x.said[0], /^Morning, sir, .*Dentist at 3pm and Bin day\. Reminders: feed the cat at 6:30pm\. It's 6 degrees, overcast, high of 8, 60 percent chance of rain\.$/);
  await x.go('09:01'); x.restart(); await x.go('13:00'); assert.equal(x.said.length, 1);
});
test('still up at 5am is not sitting down', async () => {
  const x = rig({ level: 'off' }); await x.go('04:50'); x.level = 'normal'; await x.go('05:01'); await x.go('05:02');
  assert.deepEqual(x.said, []);
});
test('one warning per event, ten minutes before, also after a restart', async () => {
  const x = rig({ level: 'less', events: [dentist] });
  await x.go('14:49'); assert.deepEqual(x.said, []); assert.equal(x.asked, 0, 'nothing to say, so nothing is checked');
  await x.go('14:50'); await x.go('14:51'); x.restart(); await x.go('14:52');
  assert.deepEqual(x.said, ['Heads up, sir: Dentist in 10 minutes.']);
});
test('silent in a game or stream; told afterwards only if it still matters', async () => {
  const x = rig({ level: 'less', events: [dentist], quiet: true });
  await x.go('14:50'); await x.go('15:05'); assert.deepEqual(x.said, []);
  x.quiet = false; await x.go('15:06'); assert.match(x.said[0], /Dentist started 6 minutes ago/);
  const y = rig({ level: 'less', events: [dentist], quiet: true }); await y.go('14:50'); y.quiet = false; await y.go('15:20'); assert.deepEqual(y.said, []);
});
test('an event he was away for is not brought up', async () => {
  const x = rig({ level: 'less', events: [dentist], here: false }); await x.go('14:55'); x.here = true; await x.go('15:03'); assert.deepEqual(x.said, []);
});
test('jobs stuck on him wait for a free moment and for the morning', async () => {
  const x = rig({ level: 'less', busy: true }); x.up.job({ name: 'Shop', needs: 'a price for the mugs.' });
  await x.go('21:00'); x.busy = false; await x.go('23:30'); assert.deepEqual(x.said, []);
  await x.go('22:00'); await x.go('22:01'); assert.deepEqual(x.said, ['Your Shop job is stuck on you, sir: a price for the mugs.']);
});
test('away or in a game: his phone gets it, once', async () => {
  const x = rig({ level: 'less', events: [dentist], here: false }); await x.go('14:51'); await x.go('14:52');
  assert.deepEqual(x.phone, ['Heads up, sir: Dentist in 9 minutes.']); assert.deepEqual(x.said, []);
  const y = rig({ level: 'less', quiet: true }); y.up.job({ name: 'Shop', needs: 'a price' });
  await y.go('03:00'); assert.deepEqual(y.phone, []); await y.go('09:00'); await y.go('09:01'); assert.equal(y.phone.length, 1);
});
test('off means off, and forgets what was waiting', async () => {
  const x = rig({ level: 'less', quiet: true, events: [dentist] }); x.up.job({ name: 'Shop', needs: 'a price' }); await x.go('14:51');
  x.level = 'off'; x.quiet = false; await x.go('14:52'); x.events = []; x.level = 'less'; await x.go('14:53'); assert.deepEqual(x.said, []);
});
test('nothing known, nothing said', () => { assert.equal(rundown(at('09:00'), {}), ''); assert.equal(sky('weather unavailable'), ''); });
