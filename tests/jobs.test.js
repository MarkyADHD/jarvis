// Ongoing jobs. The stand-in "claude" is a script that prints what the real one would; no live Claude here.
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const { Jobs, parseMay, nextRun, prompt } = require('../src/main/jobs');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'jobs-'));
const out = (...ms) => ms.map(m => JSON.stringify(m)).join('\n');
function make(lines, opt = {}) {
  const dir = tmp(), bin = path.join(dir, 'claude');
  fs.writeFileSync(path.join(dir, 'out'), lines);
  fs.writeFileSync(bin, `#!/bin/sh\nprintf '%s\\n' "$@" > "${dir}/args"\ncat > "${dir}/prompt"\n${opt.sleep ? 'exec sleep 20\n' : ''}cat "${dir}/out"\n`, { mode: 0o755 });
  const jobs = new Jobs(path.join(dir, 'data'), path.join(dir, 'work'), { bin, busy: async () => false, ...opt });
  return { dir, jobs, done: () => new Promise(r => jobs.once('report', r)), read: f => fs.readFileSync(path.join(dir, f), 'utf8') };
}
const skip = process.platform === 'win32';   // shell-script stand-in
const until = async f => { for (let i = 0; i < 200 && !f(); i++) await new Promise(r => setTimeout(r, 20)); assert.ok(f()); };

test('when a job runs, and what it may do', () => {
  const now = new Date(2026, 11, 23, 23, 0);   // a Wednesday night
  assert.equal(+nextRun('every 3h', now), +now + 3 * 3600e3);
  assert.equal(nextRun('weekdays 9am', now).getDate(), 24); assert.equal(nextRun('daily', now).getHours(), 9);
  assert.equal(nextRun('mon,thu 7:30pm', now).getDay(), 4);
  for (const bad of ['', 'every 0h', 'sometimes', 'daily 99:00x']) assert.throws(() => nextRun(bad, now));
  assert.deepEqual(parseMay('may publish, message'), ['publish', 'message']); assert.deepEqual(parseMay('nothing'), []); assert.deepEqual(parseMay(), []);
  assert.ok(!parseMay('everything').includes('spend')); assert.ok(parseMay('everything and spend').includes('spend'));
  assert.throws(() => parseMay('hack'), /not something a job can be allowed/);
  const p = prompt({ name: 'Shop', brief: 'Look after my shop', when: 'daily 9am', may: ['publish'] }, {});
  assert.match(p, /YOU MAY, WITHOUT ASKING:.*put things live/); assert.match(p, /YOU MAY NOT:.*spend money/);
});

test('a job runs by itself, remembers, records what it really did and says when it needs him', { skip }, async () => {
  const use = (id, name, input) => ({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } });
  const { jobs, done, read } = make(out(use('1', 'WebSearch', { query: 'shop prices' }), use('2', 'Write', { file_path: '/x/plan.md' }), use('3', 'Write', { file_path: '/etc/no' }), use('4', 'WebFetch', { url: 'https://shop.example' }),
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: '4', content: 'The server returned HTTP 403 Forbidden.' }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: '3', is_error: true, content: 'denied' }] } },
    { type: 'result', result: 'Wrote a plan, sir. It is in plan.md.\n\nNEEDS YOU: which plan do you like?' }), { info: () => ({ business: 'Sells mugs', site: '/site' }) });
  const d = done(); assert.match(jobs.command('add My Shop ;; every 2h ;; Look after my mug shop'), /only research and draft/);
  const r = await d;
  assert.equal(r.report, 'Wrote a plan, sir. It is in plan.md.'); assert.equal(r.needs, 'which plan do you like?');
  assert.deepEqual(r.did, ['searched "shop prices"', 'wrote plan.md', 'tried, but it failed: wrote no', 'tried, but it failed: read https://shop.example']);
  const args = read('args'); assert.doesNotMatch(args, /Bash|PowerShell|add-dir/);   // nothing granted: no commands, no website folder
  assert.match(read('prompt'), /mug shop[\s\S]*Sells mugs[\s\S]*first run/);
  assert.ok(new Date(jobs.s.jobs[0].nextAt) - Date.now() > 7e6);
  assert.match(jobs.command('report shop'), /NEEDS HIM: which plan/);
  // his answer goes in the brief and it carries on straight away, with its notes and last report
  fs.writeFileSync(path.join(jobs.folder(jobs.s.jobs[0]), 'notes.md'), 'PLAN: sell more mugs');
  const again = done(); jobs.command('may shop ;; edit publish'); jobs.command('tell shop ;; the second one'); await again;
  assert.match(read('prompt'), /he added: the second one[\s\S]*sell more mugs[\s\S]*which plan do you like/); assert.match(read('args'), /Bash[\s\S]*add-dir\n\/site/);
  // saved: a fresh start of the app still has it
  assert.equal(new Jobs(path.dirname(jobs.file), jobs.workDir).s.jobs[0].name, 'My Shop');
});

test('stays quiet in a game, within the daily limit and while paused; run now ignores the first two', { skip }, async () => {
  let game = true; const { jobs, done } = make(out({ type: 'result', result: 'Done, sir.' }), { busy: async () => game });
  jobs.command('add A ;; daily 9am ;; x'); await until(() => jobs.busyWhy); assert.match(jobs.command('list'), /full-screen game/); assert.ok(!jobs.running);
  jobs.busy = async () => { throw new Error('no answer'); }; await jobs.tick(); assert.ok(!jobs.running); assert.match(jobs.command('list'), /can't tell/); jobs.busy = async () => game;
  let d = done(); jobs.command('run a'); let r = await d; assert.equal(r.asked, true); assert.equal(r.report, 'Done, sir.'); assert.equal(jobs.today(), 0);
  game = false; jobs.command('limit 1'); d = done(); jobs.command('tell a ;; more'); await d; assert.equal(jobs.today(), 1);
  jobs.s.jobs[0].nextAt = new Date(0).toISOString(); await jobs.tick(); assert.ok(!jobs.running); assert.match(jobs.command('list'), /limit of 1 runs is used up/);
  jobs.command('limit 9'); jobs.command('pause'); await jobs.tick(); assert.ok(!jobs.running); assert.match(jobs.command('list'), /ALL PAUSED/);
  d = done(); jobs.command('resume'); await jobs.tick(); await d;
});

test('a used-up Claude allowance holds every job until it is back, and is only mentioned once', { skip }, async () => {
  const reset = Math.floor(Date.now() / 1000) + 7200;
  const { jobs, done } = make(out({ type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: reset } }, { type: 'result', is_error: true, result: "You've hit your limit" }));
  const d = done(); jobs.command('add A ;; daily 9am ;; x'); assert.match((await d).report, /allowance is used up/);
  assert.equal(jobs.s.holdUntil, reset * 1000); await jobs.tick(); assert.ok(!jobs.running); assert.equal(jobs.today(), 0);
  jobs.on('report', () => assert.fail('said twice')); jobs.s.holdUntil = 0; await jobs.tick(); await until(() => !jobs.running); assert.equal(jobs.log().length, 1);
});

test('three failures pause a job; pause and the time limit stop one that is running', { skip }, async () => {
  const { jobs, done } = make(out({ type: 'result', is_error: true, result: 'boom' }));
  let d = done(); jobs.command('add A ;; daily 9am ;; x'); await d;
  d = done(); jobs.command('run a'); await d; d = done(); jobs.command('run a'); assert.match((await d).needs, /three times/); assert.equal(jobs.s.jobs[0].paused, true);
  const s = make('', { sleep: true }); s.jobs.command('add B ;; daily 9am ;; x'); await until(() => s.jobs.running); s.jobs.command('pause b'); await until(() => !s.jobs.running);
  assert.match(s.jobs.command('report'), /Stopped before it finished/);
  const t = make('', { sleep: true, maxMs: 200 }), e = t.done(); t.jobs.command('add C ;; daily 9am ;; x'); assert.match((await e).report, /Ran out of time/);
});

test('only a job allowed sheets gets his Google Sheets, and never the tools that delete', { skip }, async () => {
  const { jobs, done, read } = make(out({ type: 'assistant', message: { content: [{ type: 'tool_use', id: '1', name: 'mcp__claude_ai_Google_Sheets__update_values', input: { range: 'Sales!A52:F52' } }] } }, { type: 'result', result: 'Added it, sir.' }));
  let d = done(); jobs.command('add Prints ;; daily 9am ;; keep my sheet right'); await d;
  assert.match(read('args'), /strict-mcp-config/); assert.doesNotMatch(read('args'), /Google/);
  d = done(); jobs.command('may prints ;; sheets'); jobs.command('run prints'); const r = await d;
  assert.deepEqual(r.did, ['changed a Google Sheet at Sales!A52:F52']);
  assert.doesNotMatch(read('args'), /strict-mcp-config|update_spreadsheet|clear|Bash/); assert.match(read('args'), /ToolSearch[\s\S]*mcp__claude_ai_Google_Sheets__update_values/);
  assert.match(read('prompt'), /HIS GOOGLE SHEETS/); assert.ok(parseMay('everything').includes('sheets'));
});
