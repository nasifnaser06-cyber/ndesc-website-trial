// Stand-ins for the Google services, with a clock and an email allowance the tests control. Nothing real is touched.
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');
function world(opt = {}) {
  const g = { sheets: {}, sent: [], q: opt.quota === undefined ? 100 : opt.quota, t: Date.parse('2027-01-10T06:00:00Z'), ui: { says: [], answer: '' } };
  const props = {}, cache = {}, strip = v => (typeof v === 'string' && v[0] === "'" ? v.slice(1) : v);
  const mk = name => {
    const d = []; let cols = 26;
    const range = (r, c, nr = 1, nc = 1) => {
      const R = { getRow: () => r,
        setValue(v) { while (d.length < r) d.push([]); while (d[r - 1].length < c) d[r - 1].push(''); d[r - 1][c - 1] = strip(v); return R; },
        getValue: () => ((d[r - 1] || [])[c - 1] ?? ''), setFormula(f) { return R.setValue(f); },
        getValues: () => Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => (d[r - 1 + i] || [])[c - 1 + j] ?? '')),
        setValues(v) { if (v.length !== nr || v.some(x => x.length !== nc)) throw new Error('size'); v.forEach((x, i) => x.forEach((y, j) => range(r + i, c + j).setValue(y))); return R; },
        clearContent() { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) if (d[r - 1 + i]) d[r - 1 + i][c - 1 + j] = ''; while (d.length && d[d.length - 1].every(x => x === '')) d.pop(); return R; } };
      for (const k of ['setFontWeight', 'setBackground', 'setBackgrounds', 'setNumberFormat', 'setDataValidation']) R[k] = () => R;
      return R;
    };
    const wide = () => Math.max(0, ...d.map(r => r.length));
    const sh = g.sheets[name] = { data: d, getName: () => name, appendRow: r => { if (r.length > cols) cols = r.length; d.push(r.map(strip)); }, getLastRow: () => d.length, getLastColumn: wide, getMaxColumns: () => cols, getMaxRows: () => 1000,
      insertColumnsAfter: (a, n) => { cols += n; }, setFrozenRows() {}, setColumnWidth: () => sh, getRange: (a, ...b) => typeof a === 'string' ? range(Number(a.replace(/\D/g, '')), 1) : range(a, ...b),
      getDataRange: () => ({ getValues: () => d.map(r => Array.from({ length: wide() }, (_, i) => r[i] ?? '')) }), getActiveRange: () => range(g.row || 2, 1) };
    return sh;
  };
  const ss = { getSheetByName: n => g.sheets[n] || null, insertSheet: mk, setSpreadsheetTimeZone() {}, toast() {}, setActiveSheet() {} };
  const menu = () => { const m = {}; for (const k of ['addItem', 'addSeparator', 'addSubMenu', 'addToUi']) m[k] = (a, b) => { if (k === 'addItem') (g.menu = g.menu || []).push([a, b]); return m; }; return m; };
  const valid = { requireValueInList: () => valid, build: () => ({}) };
  const ctx = g.ctx = { JSON, Math, String, Number, Array, Object, console: opt.loud ? console : { log() {}, error() {} },
    Date: class extends Date { constructor(...a) { if (a.length) super(...a); else super(g.t); } static now() { return g.t; } },
    SpreadsheetApp: { getActive: () => ss, flush() {}, getActiveSheet: () => g.sheets[g.tab || 'Registrations'], newDataValidation: () => valid,
      getUi: () => ({ createMenu: menu, ButtonSet: {}, Button: { OK: 1, YES: 1 }, alert: (...a) => { g.ui.says.push(a.join(' ')); return 1; }, prompt: () => ({ getSelectedButton: () => 1, getResponseText: () => g.ui.answer }) }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, tryLock: () => true, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => props[k] ?? null, setProperty: (k, v) => { props[k] = v; }, deleteProperty: k => { delete props[k]; } }) },
    CacheService: { getScriptCache: () => ({ get: k => (cache[k] && cache[k].until > g.t ? cache[k].v : null), put: (k, v, s) => { cache[k] = { v, until: g.t + s * 1000 }; }, remove: k => { delete cache[k]; } }) },
    MailApp: { getRemainingDailyQuota: () => g.q, sendEmail: (m, s, b) => { if (g.q < 1) throw new Error('Service invoked too many times for one day: email.'); if (g.down) throw new Error('Server error occurred.'); if (g.refuse === m.to) throw new Error('Invalid email: ' + m.to); g.q--; g.sent.push(typeof m === 'string' ? { to: m, subject: s, htmlBody: b } : m); } },
    Utilities: { DigestAlgorithm: { SHA_256: 'sha256' }, computeDigest: (a, s) => Array.from(new Int8Array(crypto.createHash(a).update(s).digest())), getUuid: () => crypto.randomUUID(),
      newBlob: (bytes, type, name) => ({ bytes, type, name, setName(n) { this.name = n; return this; }, copyBlob() { return { ...this }; } }),
      formatDate: (d, tz, f) => { const x = new Date(new Date(d).getTime() + 6 * 3600e3).toISOString(), M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+x.slice(5, 7) - 1];
        return { yyMMdd: x.slice(2, 10).replace(/-/g, ''), 'yyyy-MM-dd': x.slice(0, 10), 'd MMM HH:mm': `${+x.slice(8, 10)} ${M} ${x.slice(11, 16)}`, 'd MMMM yyyy': `${+x.slice(8, 10)} ${M} ${x.slice(0, 4)}`, 'dd/MM/yyyy HH:mm': `${x.slice(8, 10)}/${x.slice(5, 7)}/${x.slice(0, 4)} ${x.slice(11, 16)}` }[f]; } },
    ScriptApp: { getProjectTriggers: () => (g.trig ? [{ getHandlerFunction: () => 'runMatcher' }] : []), newTrigger: () => ({ timeBased: () => ({ everyMinutes: () => ({ create() { g.trig = 1; } }) }) }) },
    ContentService: { createTextOutput: t => ({ setMimeType: () => JSON.parse(t) }), MimeType: {} } };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../Registration.gs'), 'utf8'), ctx); // the exact file an organiser pastes
  ctx.setup();
  g.R = g.sheets.Registrations.data;
  g.set = (k, v, tab = 'Event') => { g.sheets[tab].data.find(r => r[0] === k)[1] = v; ctx.forget(); };
  g.table = (tab, rows) => { const d = g.sheets[tab].data; d.splice(1, d.length, ...rows); ctx.forget(); };
  g.event = e0 => { const e = JSON.parse(JSON.stringify(e0)); for (const k in e.event) g.set(k, e.event[k]); g.table('Passes', e.passes); g.table('Questions', e.questions); };
  g.post = b => ctx.doPost({ postData: { contents: JSON.stringify(b) }, parameter: {} });
  g.get = () => ctx.doGet();
  g.cell = (n, h) => g.R[n][g.R[0].indexOf(h)];
  g.put = (n, h, v) => { g.R[n][g.R[0].indexOf(h)] = v; };
  g.sms = (phone, amt, trx, bal = '9.00') => g.post({ action: 'sms', key: g.sheets.Settings.data.find(r => r[0] === 'SMS key')[1], text: `You have received Tk ${amt}.00 from ${phone}. Fee Tk 0.00. Balance Tk ${bal}. TrxID ${trx} at 18/11/2026 13:38` });
  g.tick = (min = 5) => { g.t += min * 60000; ctx.runMatcher({ triggerUid: '1' }); };
  g.health = what => ctx.healthRows().filter(r => r[1] === what);
  return g;
}
module.exports = { world };
