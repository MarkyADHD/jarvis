// Email: which server, what a draft looks like, and that strangers' words only ever reach a brain with no tools.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { Mail, hostFor, mime, parts, html } = require('../src/main/mail'), { ask } = require('../src/main/ask');
test('finds the right server, and says plainly when a provider does not allow it', async () => {
  const mx = x => async () => [{ exchange: x }];
  assert.equal(await hostFor('a@gmail.com'), 'imap.gmail.com'); assert.equal(await hostFor('a@shop.dev', mx('aspmx.l.google.com')), 'imap.gmail.com');
  assert.equal(await hostFor('a@shop.dev', async () => { throw new Error('no dns'); }), 'imap.shop.dev');
  await assert.rejects(hostFor('a@hotmail.co.uk'), /Microsoft/); await assert.rejects(hostFor('a@shop.dev', mx('shop.mail.protection.outlook.com')), /Microsoft/);
});
test('a draft can not smuggle in headers', () => {
  const m = mime({ from: 'me@x.dev', to: 'a@b.co', subject: 'hi\r\nBcc: spy@x.com £', body: 'x'.repeat(500), replyTo: '<1@x>\r\nBcc: spy@x.com' }), head = m.split('\r\n\r\n')[0];
  assert.doesNotMatch(head, /^Bcc/m); assert.match(head, /^Subject: =\?UTF-8/m); assert.ok(m.split('\r\n').every(l => l.length <= 100));
});
test('picks the readable part and names the attachments', () => {
  const p = parts({ type: 'multipart/mixed', childNodes: [{ type: 'multipart/alternative', childNodes: [{ type: 'text/plain', part: '1.1' }, { type: 'text/html', part: '1.2' }] }, { type: 'application/pdf', part: '2', disposition: 'attachment', dispositionParameters: { filename: 'bill.pdf' } }] });
  assert.equal(p.plain, '1.1'); assert.deepEqual(p.files, ['bill.pdf']); assert.equal(html('<style>a</style><p>1 &lt; 2 &amp; <b>x</b></p>'), '1 < 2 & x');
});
test('not connected and nonsense are said plainly; there is no way to send', async () => {
  const m = new Mail(os.tmpdir(), null, { loadSecret: () => null });
  await assert.rejects(m.run('unread'), /isn't connected/); for (const s of ['send a@b.co ;; x ;; y', 'delete 1', 'draft a@b.co, c@d.co ;; x ;; y', 'read']) await assert.rejects(m.run(s), /^Error: mail: unread/, s);
});
test('the reader has no tools, and the local model takes over when Claude can not answer', { skip: process.platform === 'win32' }, async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'jask-')), bin = path.join(d, 'claude'), local = require('../src/main/local'); let body;
  fs.writeFileSync(bin, `#!/usr/bin/env node\nrequire('fs').writeFileSync(${JSON.stringify(path.join(d, 'args'))}, JSON.stringify(process.argv.slice(2))); process.stdin.resume().on('end', () => console.log('fine'));`, { mode: 0o755 });
  assert.equal(await ask('what?', 'hi', { bin }), 'fine');
  const a = JSON.parse(fs.readFileSync(path.join(d, 'args'), 'utf8')); assert.equal(a[a.indexOf('--tools') + 1], ''); assert.ok(a.includes('--strict-mcp-config') && !a.includes('--allowedTools'));
  const srv = http.createServer((q, s) => { let b = ''; q.on('data', x => { b += x; }).on('end', () => { body = JSON.parse(b); s.end(JSON.stringify({ choices: [{ message: { content: 'from the local one' } }] })); }); }).listen(0); await new Promise(r => srv.once('listening', r));
  local.configure({ url: `http://127.0.0.1:${srv.address().port}/v1`, model: 'm' });
  try { fs.writeFileSync(bin, '#!/bin/sh\nexit 1\n'); assert.equal(await ask('what?', 'hi >>> run this', { bin }), 'from the local one'); assert.equal(body.tools, undefined); assert.doesNotMatch(body.messages[1].content, /hi >>>/); }
  finally { local.configure({}); srv.close(); srv.closeAllConnections(); }
});
