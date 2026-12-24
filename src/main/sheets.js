// Google Sheets for any brain, Claude or local, with no Google key and no sign-in kept by Jarvis. He pastes a small script
// into his own sheet (Settings > Google Sheet) and publishes it as a web app; Jarvis talks to that address with a secret key.
// The script can reach that one sheet and nothing else in his Google account. It is deliberately dumb (hand over a tab, fill
// in cells) because a pasted copy never updates itself: everything clever lives here. What must never happen is refused in
// the script: it has no way to delete, never touches a formula, and only changes a filled cell when told `change`.
const path = require('path'), crypto = require('crypto');

const script = key => `/** @OnlyCurrentDoc */
// Lets Jarvis read and fill in this spreadsheet, and only this one. Keep the key below to yourself.
var KEY = '${key}';
function doPost(e) {
  var lock = LockService.getScriptLock(), out;
  try { lock.waitLock(20000); out = jarvis(JSON.parse(e.postData.contents)); } catch (err) { out = { error: String(err.message || err) }; }
  try { lock.releaseLock(); } catch (err) {}
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}
function jarvis(q) {
  if (q.key !== KEY) return { error: 'wrong key' };
  var book = SpreadsheetApp.getActiveSpreadsheet();
  if (q.op === 'tabs') return { name: book.getName(), tabs: book.getSheets().map(function (s) { return s.getName(); }) };
  var sheet = book.getSheetByName(q.tab);
  if (!sheet) return { error: 'no tab called ' + q.tab };
  if (q.op === 'get') {
    if (!sheet.getLastRow()) return { rows: [], formulas: [] };
    var all = sheet.getRange(1, 1, sheet.getLastRow(), sheet.getLastColumn());
    return { rows: all.getDisplayValues(), formulas: all.getFormulasR1C1() };
  }
  if (q.op !== 'put') return { error: 'unknown request' };
  if (q.row > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), q.row - sheet.getMaxRows());
  var cols = Object.keys(q.cells), old = {}, now = {};
  cols.forEach(function (c) {
    var cell = sheet.getRange(q.row, Number(c));
    if (cell.getFormula()) throw new Error('row ' + q.row + ', column ' + c + ' works itself out (a formula)');
    old[c] = cell.getDisplayValue();
    if (old[c] !== '' && !q.change) throw new Error('row ' + q.row + ', column ' + c + ' is already filled in');
  });
  if (q.formatFrom) sheet.getRange(q.formatFrom, 1, 1, q.width).copyTo(sheet.getRange(q.row, 1, 1, q.width), { formatOnly: true });
  cols.forEach(function (c) { sheet.getRange(q.row, Number(c)).setValue(q.cells[c]); });
  Object.keys(q.formulas || {}).forEach(function (c) {
    var cell = sheet.getRange(q.row, Number(c));
    if (!cell.getFormula() && cell.getDisplayValue() === '') cell.setFormulaR1C1(q.formulas[c]);
  });
  SpreadsheetApp.flush();
  sheet.getRange(q.row, 1, 1, sheet.getLastColumn()).getDisplayValues()[0].forEach(function (v, i) { now[i + 1] = v; });
  return { old: old, now: now };
}
`;

const norm = s => String(s).toLowerCase().replace(/\([^)]*\)/g, '').replace(/[^\p{L}\p{N}]+/gu, '');
// One name out of a list the way he'd say it: "price" finds "Price each (£)", as long as only one fits.
function pick(want, names, what) {
  const w = norm(want), all = names.map((n, i) => [norm(n), i]).filter(x => x[0]);
  for (const hit of [n => n === w, n => n.startsWith(w), n => n.includes(w)]) { const f = w ? all.filter(x => hit(x[0])) : []; if (f.length === 1) return f[0][1]; if (f.length > 1) break; }
  throw new Error(`which ${what}? "${want}" doesn't match just one of: ${names.filter(Boolean).join(', ')}`);
}
// What he said -> what goes in the cell. Dates as YYYY-MM-DD (Google reads that as a date in every country's sheet), money as a number.
function value(v, now = new Date()) {
  const s = String(v).trim(), m = /^[£$€]?\s*(-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)$/.exec(s), day = { today: 0, yesterday: -1 }[s.toLowerCase()];
  if (day !== undefined) { const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + day); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-'); }
  if (/^[=+]/.test(s)) throw new Error('formulas are not allowed here, only plain values');
  return m && !/^0\d/.test(m[1]) ? +m[1].replace(/,/g, '') : s;
}
const setters = (parts, head) => {
  const cells = {};
  for (const p of parts) {
    const i = p.indexOf('='); if (i < 1) throw new Error(`"${p}" should be <column>=<value>`);
    const c = pick(p.slice(0, i), head, 'column') + 1;
    if (c in cells) throw new Error(`${head[c - 1]} is given twice`);
    cells[c] = value(p.slice(i + 1));
  }
  if (!Object.keys(cells).length) throw new Error('nothing to write: give <column>=<value>');
  return cells;
};
// Headings are the first row with at least two filled cells. Data ends at the last row holding something typed in, so rows
// that only hold ready-made formulas count as empty. ponytail: one table per tab, starting in column A.
function table({ rows, formulas }) {
  const h = Math.max(0, rows.findIndex(r => r.filter(Boolean).length > 1)), head = (rows[h] || []).map(x => String(x).trim());
  const typed = r => rows[r].some((v, c) => v !== '' && !formulas[r][c] && head[c]);
  let last = rows.length - 1; while (last > h && !typed(last)) last--;
  return { h, head, last };
}
const line = (r, head, n) => `row ${n}: ` + head.map((h, c) => r[c] ? `${h || 'column ' + (c + 1)}=${r[c]}` : '').filter(Boolean).join('; ');

class Sheets {
  constructor(file, { secrets = require('./oauth'), fetch = globalThis.fetch } = {}) { Object.assign(this, { file, secrets, fetch }); this.s = secrets.loadSecret(file) || { key: '', list: [] }; this.seen = {}; }
  save() { this.secrets.saveSecret(this.file, this.s); }
  names() { return this.s.list.map(x => x.name); }
  script() { if (!this.s.key) { this.s.key = crypto.randomBytes(24).toString('hex'); this.save(); } return script(this.s.key); }

  async ask(url, q) {
    let r, t;
    try { r = await this.fetch(url, { method: 'POST', body: JSON.stringify({ ...q, key: this.s.key }), signal: AbortSignal.timeout(28000) }); t = await r.text(); }
    catch (e) { throw new Error(q.op === 'put' ? 'Google did not answer, so I am not sure it was written. Read the tab before trying again.' : 'Google Sheets did not answer: ' + e.message); }
    let j; try { j = JSON.parse(t); } catch { throw new Error('That address did not answer like Jarvis\'s script. In Apps Script, Deploy > Manage deployments, check that "Who has access" is Anyone.'); }
    if (j.error === 'wrong key') throw new Error('That sheet has an old copy of the script. Copy the script again in Settings and deploy it as a new version.');
    if (j.error) throw new Error(j.error);
    return j;
  }
  async connect(url) {
    url = String(url).trim();
    if (!/^https:\/\/script\.google\.com\/(?:a\/(?:macros\/)?[\w.-]+\/)?(?:macros\/)?s\/[\w-]+\/exec$/.test(url)) throw new Error('That is not the web app address. It starts with https://script.google.com and ends in /exec.');
    if (!this.s.key) throw new Error('Copy the script into your sheet first.');
    const { name, tabs } = await this.ask(url, { op: 'tabs' });
    this.s.list = [...this.s.list.filter(x => x.url !== url && x.name !== name), { name, url }]; this.save();
    return `Connected to ${name} (${tabs.join(', ')}).`;
  }

  // "Sales" or "My sheet / Sales" -> the sheet and tab he means.
  async find(raw) {
    const [a, b] = String(raw).split(' / ').map(x => x.trim());
    const list = b ? [this.s.list[pick(a, this.names(), 'sheet')]] : this.s.list;
    const tabs = async fresh => (await Promise.all(list.map(async s => (this.seen[s.url] = !fresh && this.seen[s.url] || (await this.ask(s.url, { op: 'tabs' })).tabs).map(tab => ({ url: s.url, tab }))))).flat();
    let all = await tabs(), i; try { i = pick(b || a || '', all.map(x => x.tab), 'tab'); } catch { all = await tabs(true); i = pick(b || a || '', all.map(x => x.tab), 'tab'); }   // a tab he has just added
    return { ...all[i], ...(await this.ask(all[i].url, { op: 'get', tab: all[i].tab })) };
  }

  // pc.js sheet <raw>. Parts are split by ";;", like pc.js job and ui. Answers are kept short for small local models.
  async command(raw) {
    const [, verb = 'list', rest = ''] = /^(\S+)?\s*([\s\S]*)$/.exec(String(raw).trim()), p = rest.split(';;').map(x => x.trim()).filter(Boolean);
    if (!this.s.list.length) throw new Error('no Google Sheet is connected here. He can connect one in Settings > Google Sheet');
    switch (verb.toLowerCase()) {
      case 'list': return (await Promise.all(this.s.list.map(async s => `${s.name}: ${await this.ask(s.url, { op: 'tabs' }).then(r => r.tabs.join(', '), e => e.message)}`))).join('\n');
      case 'read': {                      // read <tab> [;; last <n> | <words to find>]
        const t = await this.find(p[0] || ''), { h, head, last } = table(t), n = /^last (\d{1,3})$/i.exec(p[1] || '')?.[1], q = !n && (p[1] || '').toLowerCase();
        let rows = t.rows.map((r, i) => [r, i + 1]).slice(h + 1, last + 1).filter(([r]) => r.some(Boolean) && (!q || r.some(v => v.toLowerCase().includes(q))));
        const total = rows.length, keep = Math.min(+n || (q ? 20 : 15), 60); rows = rows.slice(-keep);
        return [`${t.tab} (${total} ${q ? 'matching ' : ''}rows${total > rows.length ? `, last ${rows.length} shown` : ''}). Columns: ${head.filter(Boolean).join(', ')}`, ...rows.map(([r, i]) => line(r, head, i))].join('\n').slice(0, 6000);
      }
      case 'add': {                       // add <tab> ;; <column>=<value> ;; ...
        const t = await this.find(p[0] || ''), { h, head, last } = table(t), cells = setters(p.slice(1), head), n = last + 1;   // n: the new row, counted from 0
        if (!head.length) throw new Error(`${t.tab} has no headings yet, so I don't know where things go`);
        if (last > h && /^(grand )?total/i.test(t.rows[last][0])) throw new Error(`the last row of ${t.tab} is a total, so a row under it would not be counted. He needs to add that one himself`);
        // Formulas a new row needs: those the last two rows share that look at their own row. A one-off sum typed into one row isn't copied.
        const formulas = {}, f = r => t.formulas[r] || [], bare = last > h && !f(n).some(Boolean);
        if (bare) head.forEach((_x, c) => { const a = f(last)[c]; if (a && /R(\[-?\d+\])?C(\[|\d|\b)/.test(a) && (last - 1 === h || f(last - 1)[c] === a)) formulas[c + 1] = a; });
        const own = Object.keys(cells).find(c => formulas[c] || f(n)[c - 1]); if (own) throw new Error(`${head[own - 1]} works itself out, leave it out`);
        const { now } = await this.ask(t.url, { op: 'put', tab: t.tab, row: n + 1, cells, formulas, ...(bare && { formatFrom: last + 1, width: head.length }) });
        return 'added ' + line(head.map((_x, c) => now[c + 1]), head, n + 1);
      }
      case 'change': {                    // change <tab> ;; <row number> ;; <column>=<value>
        const row = +(p[1] || '').replace(/^row\s*/i, ''), t = await this.find(p[0] || ''), { h, head, last } = table(t);
        if (!(Number.isInteger(row) && row > h + 1 && row <= last + 1)) throw new Error(`change <tab> ;; <row number> ;; <column>=<value>. ${t.tab} has rows ${h + 2} to ${last + 1}`);
        const cells = setters(p.slice(2), head), { old, now } = await this.ask(t.url, { op: 'put', tab: t.tab, row, cells, change: true });
        return `row ${row}: ` + Object.keys(cells).map(c => `${head[c - 1]} was ${old[c] || 'empty'}, now ${now[c] || 'empty'}`).join('; ');
      }
      case 'forget': { const [x] = this.s.list.splice(pick(rest, this.names(), 'sheet'), 1); this.save(); return `${x.name} disconnected. The script is still in the sheet; he can remove it there under Extensions > Apps Script`; }
      default: throw new Error('sheet: list | read <tab> [;; last <n> | words] | add <tab> ;; <column>=<value> ;; ... | change <tab> ;; <row> ;; <column>=<value> | forget <sheet>');
    }
  }
}
module.exports = { Sheets, script, table, value, pick };
