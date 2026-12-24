// Finding old chats and memories by roughly what was said, and when.
const test = require('node:test'), assert = require('node:assert'), { chats, when, rank } = require('../src/main/search');
const now = new Date('2026-12-24T12:00:00'), m = (role, text, at) => ({ role, text, at: new Date(at).toISOString() });
const chat = [m('user', 'I want to sell printed mugs in the shop', '2026-12-16T10:00:00'), m('jarvis', 'Twelve quid each, boss, not a penny less.', '2026-12-16T10:00:10'),
  m('user', 'what is the weather', '2026-12-17T10:00:00'), m('jarvis', 'Bloody freezing.', '2026-12-17T10:00:05'),
  m('user', 'the overlay for my stream is broken', '2026-12-23T20:00:00'), m('jarvis', 'Fixed it.', '2026-12-23T20:01:00'), { role: 'user' }, { role: 'user', text: 'hello', at: 'rubbish' }];
test('question and answer come back together, whatever the word ending or typo', () => {
  for (const q of ['what did we say about the mug', 'selling mugs last week', 'pritned mugs']) { const r = chats(chat, q, { now }); assert.match(r, /printed mugs.*Twelve quid/, q); assert.doesNotMatch(r, /weather/, q); }
  assert.match(chats(chat, 'streaming overlays', { now }), /overlay for my stream.*Fixed it/);
  assert.equal(chats(chat, 'mugs yesterday', { now }), ''); assert.equal(chats(chat, 'submarine', { now }), '');
});
test('a time with no words lists what was talked about then', () => {
  assert.match(chats(chat, 'yesterday', { now }), /^\[Wed, 23 Dec 2026, 20:00\] Him: the overlay/); assert.equal(chats(chat, 'what did we talk about last week', { now }).split('\n').length, 2);
});
test('time words are read as local days', () => {
  const d = r => [r.from, r.to].map(x => x.toLocaleDateString('en-CA')).join(' ');
  assert.equal(d(when('x last week', now)), '2026-12-14 2026-12-21'); assert.equal(d(when('on friday', now)), '2026-12-18 2026-12-19'); assert.equal(d(when('thursday', now)), '2026-12-17 2026-12-18');
  assert.equal(d(when('last month', now)), '2026-11-01 2026-12-01'); assert.equal(d(when('since 2026-12-01', now)), '2026-12-01 2026-12-25'); assert.equal(when('mugs', now).from, undefined);
});
test('best match first, and quick on years of chat', () => {
  assert.equal(rank(['likes tea', 'his dog is called Rex', 'the dog next door barks'], 'dogs name Rex')[0].i, 1);
  const big = Array.from({ length: 40000 }, (_, i) => m(i % 2 ? 'jarvis' : 'user', `message ${i} about nothing much in particular, just the usual chatter`, '2026-01-01T00:00:00')), t0 = Date.now();
  chats([...big, ...chat], 'mugs', { now }); assert.ok(Date.now() - t0 < 3000);
});
