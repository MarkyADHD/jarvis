// Google Sheets for any brain. The real script he pastes is run here against a pretend Google spreadsheet (no Google involved).
const test = require('node:test'), assert = require('node:assert'), vm = require('vm');
const { Sheets, script, value, pick } = require('../src/main/sheets');
const URL = 'https://script.google.com/macros/s/AKfy_x-1/exec';

// cells: { v: shown text, f: formula (R1C1) }
function google(tabs) {
  const cell = (g, r, c) => (g[r - 1] ||= [])[c - 1] ||= { v: '', f: '' };
  const sheet = ([name, g]) => ({ getName: () => name, getLastRow: () => g.length, getLastColumn: () => Math.max(...g.map(r => r.length)), getMaxRows: () => g.length, insertRowsAfter: () => {},
    getRange: (r, c, h = 1, w = 1) => { const all = k => Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => cell(g, r + y, c + x)[k])), one = cell(g, r, c);
      return { getDisplayValues: () => all('v'), getFormulasR1C1: () => all('f'), getDisplayValue: () => one.v, getFormula: () => one.f, setValue: v => { one.v = String(v); }, setFormulaR1C1: f => { one.f = f; one.v = 'calc'; }, copyTo: () => {} }; } });
  const list = Object.entries(tabs).map(sheet);
  return { SpreadsheetApp: { getActiveSpreadsheet: () => ({ getName: () => 'Prints', getSheets: () => list, getSheetByName: n => list.find(s => s.getName() === n) || null }), flush() {} },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) }, ContentService: { MimeType: {}, createTextOutput: t => ({ setMimeType: () => t }) } };
}
const row = (...a) => a.map(x => Array.isArray(x) ? { v: x[0], f: x[1] } : { v: x, f: '' });
const secrets = { loadSecret: () => null, saveSecret: () => {} };
async function setup(tabs) {
  const s = new Sheets('x', { secrets }), ctx = vm.createContext(google(tabs)); vm.runInContext(s.script(), ctx);
  const post = body => ctx.doPost({ postData: { contents: body } });
  s.fetch = async (_u, o) => ({ text: async () => post(o.body) });
  assert.match(await s.connect(URL), /Connected to Prints/);
  return { s, post, tabs };
}
const TOTAL = 'RC[-2]*RC[-1]', T = v => [v, TOTAL];
const sales = () => [row('Date', 'Item', 'Qty', 'Price each (£)', 'Sale total (£)', 'Fees (£)'), row(['06/12/2026', '=DATE(2026,12,6)'], 'Faceplate', '1', '6', T('6'), '0'), row(['07/12/2026', '=DATE(2026,12,7)'], 'Sleeve', '2', '3', T('6'), ['0.72', '=RC[-1]*0.12'])];

test('a sale goes under the last one, even when rows below are ready filled with formulas', async () => {
  const { s, tabs } = await setup({ Summary: [row('a', 'b')], Sales: [...sales(), row('', '', '', '', T(''), ''), row('', '', '', '', T(''), '')] });
  assert.match(await s.command('add sales ;; date=2026-12-24 ;; item=Card sleeve = holo ;; qty=1 ;; price=£4.50'), /^added row 4: Date=2026-12-24; Item=Card sleeve = holo; Qty=1; Price each \(£\)=4.5/);
  assert.equal(tabs.Sales[3][4].f, TOTAL); assert.equal(tabs.Sales[4][1].v, '');
  assert.match(await s.command('read Sales ;; last 1'), /3 rows, last 1 shown\)[\s\S]*row 4:/); assert.match(await s.command('read Sales ;; face'), /1 matching rows[\s\S]*Faceplate/);
});

test('with no ready rows, only formulas the last two rows share are carried on', async () => {
  const { s, tabs } = await setup({ Sales: sales() });
  await s.command('add Sales ;; date=today ;; item=Sleeve ;; qty=1 ;; price=4');
  assert.equal(tabs.Sales[3][4].f, TOTAL); assert.equal(tabs.Sales[3][5].f, ''); assert.equal(tabs.Sales[3][0].f, '');
});

test('nothing is overwritten by accident, formulas are never touched, and nobody gets in without the key', async () => {
  const { s, post, tabs } = await setup({ Sales: sales(), Costs: [row('What', 'Cost'), row('Box', '3'), row('Total', '3')] });
  await assert.rejects(s.command('add Sales ;; item=x ;; sale total=5'), /works itself out/); await assert.rejects(s.command('change Sales ;; 3 ;; sale total=5'), /works itself out/);
  await assert.rejects(s.command('add Sales ;; item=x ;; colour=red'), /which column/); await assert.rejects(s.command('add Sales ;; item==IMPORTXML("x")'), /formulas are not allowed/);
  await assert.rejects(s.command('add Costs ;; what=Tape ;; cost=2'), /is a total/); await assert.rejects(s.command('change Sales ;; 1 ;; item=x'), /rows 2 to 3/);
  assert.match(await s.command('change Sales ;; row 3 ;; item=Big sleeve'), /Item was Sleeve, now Big sleeve/);
  assert.match(post(JSON.stringify({ key: s.s.key, op: 'put', tab: 'Sales', row: 2, cells: { 2: 'x' } })), /already filled in/);
  for (const key of ['', undefined, 'nope']) assert.match(post(JSON.stringify({ key, op: 'get', tab: 'Sales' })), /wrong key/);
  assert.equal(tabs.Sales[1][1].v, 'Faceplate'); assert.doesNotMatch(script('k'), /delete|clear|remove|openBy/i);
});

test('setting it up says what is wrong', async () => {
  const s = new Sheets('x', { secrets, fetch: async () => ({ text: async () => '<html>Sign in' }) });
  await assert.rejects(s.command('list'), /Settings > Google Sheet/); await assert.rejects(s.connect('https://evil.example/exec'), /not the web app address/); await assert.rejects(s.connect(URL), /Copy the script/);
  s.script(); await assert.rejects(s.connect(URL), /Who has access/);
  assert.equal(value('1,234.50'), 1234.5); assert.equal(value('0123'), '0123'); assert.equal(value('yesterday', new Date(2026, 0, 1)), '2025-12-31');
  assert.equal(pick('price', ['Item', 'Price each (£)'], 'column'), 1); assert.throws(() => pick('p', ['Price', 'Postage'], 'column'), /which column/);
});
