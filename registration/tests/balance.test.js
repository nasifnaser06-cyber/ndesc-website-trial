// The balance check against fake bKash SMS, and the pass that the website shows.
const { makeGoogle } = require('./fake-google');
const logic = { exports: {} };
new Function('module', require('fs').readFileSync(require('path').join(__dirname, '../apps-script/Logic.gs'), 'utf8'))(logic);
const { readMove } = logic.exports;
let pass = 0, fail = 0;
const check = (n, c, x) => { if (c) pass++; else { fail++; console.log('FAIL', n, x === undefined ? '' : JSON.stringify(x)); } };
function world() {
  const g = makeGoogle(); g.t = Date.parse('2027-01-10T06:00:00Z'); const cache = {};
  g.ctx.Date = class extends Date { constructor(...a) { if (a.length) super(...a); else super(g.t); } static now() { return g.t; } };
  g.ctx.CacheService.getScriptCache = () => ({ get: k => (k === 'settings' ? null : cache[k] || null), put: (k, v) => { cache[k] = v; }, remove: k => { delete cache[k]; } });
  g.ctx.setup(); const S = g.sheets.Settings.data; S.find(r => r[0] === 'Registration open')[1] = 'TRUE';
  g.key = S.find(r => r[0] === 'SMS key')[1];
  g.post = b => g.ctx.doPost({ postData: { contents: JSON.stringify(b) }, parameter: {} });
  g.sms = text => g.post({ action: 'sms', key: g.key, text });
  g.pay = (i, bal, amt) => g.sms(`You have received Tk ${amt || 200}.00 from 017${10000000 + i}. Fee Tk 0.00. Balance Tk ${bal}. TrxID DKAAAA${1000 + i} at 18/11/2026 13:38`);
  g.reg = (i, x) => g.post(Object.assign({ action: 'register', name: 'P' + i, email: `p${i}@example.com`, phone: '017' + (10000000 + i), institution: 'X', className: '9', category: 'S', wallet: 'bKash', pass: 'solo', trxId: 'DKAAAA' + (1000 + i), sender: '017' + (10000000 + i) }, x || {}));
  g.tick = min => { g.t += min * 60000; g.ctx.runMatcher({ triggerUid: '1' }); };
  g.P = g.sheets.Payments.data; g.R = g.sheets.Registrations.data;
  return g;
}
let m = readMove('You have received Tk 1,000.00 from 01730260578. Fee Tk 0.00. Balance Tk 1,075.27. TrxID DK481HDVPG at 04/11/2026 13:38');
check('reads a received SMS', m.before === 7527 && m.after === 107527, m);
m = readMove('Cash Out Tk 500.00 to 01700000000 successful. Fee Tk 9.25. Balance Tk 565.92. TrxID DKOUT12345 at 04/11/2026 14:00');
check('reads money going out', m.before === 107517 && m.after === 56592, m);
check('no balance, no move', readMove('Hello TrxID DKOUT12345') === null);

let g = world(), r;
g.pay(1, '1,200.00'); check('off until an organiser types the balance', g.reg(1).status === 'Verified' && !g.P[1][8]);
g.ctx.startBalance(120000);
check('no balance is readable in the sheet', !/1200|120000/.test(JSON.stringify(g.sheets['Balance log'].data.map(x => x.slice(1)))));
g.pay(2, '1,400.00'); check('a real payment adds up', g.P[2][8] === 'OK' && g.reg(2).status === 'Verified', g.P[2]);
g.pay(3, '9,999.00'); r = g.reg(3); check('a fake is held, not verified', g.P[3][8] === 'Check' && r.status === 'Waiting', r);
g.pay(4, '1,600.00'); check('the next real one is not affected by the fake', g.P[4][8] === 'OK' && g.reg(4).status === 'Verified');
g.tick(10); check('still waiting at 10 minutes', g.R[3][2] === 'Waiting');
g.tick(6); check('in review after 15 minutes, with the reason', g.R[3][2] === 'Needs review' && /balance/.test(g.R[3][20]), g.R[3]);
g.pay(6, '2,000.00'); check('SMS in the wrong order: second one waits', g.P[5][8] === 'Check' && g.reg(6).status === 'Waiting');
g.pay(5, '1,800.00'); check('and joins when the first arrives', g.P[5][8] === 'OK' && g.P[6][8] === 'OK' && g.R.find(x => x[4] === 'P6')[2] === 'Verified');
g.sms('Cash Out Tk 500.00 to 01700000000 successful. Fee Tk 9.25. Balance Tk 1,490.75. TrxID DKOUT12345 at 18/11/2026 14:00');
g.pay(7, '1,690.75'); check('a cash out in between still adds up', g.P[7][8] === 'OK', g.P[7]);
g.sms('Cash Out Tk 1.00 to 01700000000 successful. Fee Tk 0.00. Balance Tk 50,000.00. TrxID FAKEOUT123 at 18/11/2026 14:00');
g.pay(8, '50,200.00'); check('two fakes that match each other are still held', g.P[8][8] === 'Check');
g.pay(9, '3,000.00'); g.reg(9); g.tick(20); check('money moved without an SMS: held for a person', g.R.find(x => x[4] === 'P9')[2] === 'Needs review');
g.ctx.acceptPaymentTrx('DKAAAA1009'); check('organiser says it is real: verified', g.R.find(x => x[4] === 'P9')[2] === 'Verified' && g.P[9][8] === 'OK');
g.pay(10, '3,200.00'); check('and the chain goes on from there', g.P[10][8] === 'OK');
g.sms('You have received Tk 200.00 from 01710000011. Fee Tk 0.00. TrxID DKAAAA1011 at 18/11/2026 13:38');
check('an SMS with the balance left out is held too', g.P[11][8] === 'Check', g.P[11]);

// --- the pass on the website
g = world(); r = g.reg(1); let s = g.post({ action: 'status', regId: r.regId, phone: '01710000001' });
check('no pass before the payment', s.ok && s.status === 'Waiting' && s.passes.length === 0, s);
g.pay(1, '5.00'); s = g.post({ action: 'status', regId: r.regId, phone: '01710000001' });
check('the page gets the pass after the payment', s.passes.length === 1 && s.passes[0].code === g.R[1][18] && s.passes[0].participantId === g.R[1][17] && s.passes[0].name === 'P1', s);
check('the Reg ID alone is not enough', g.post({ action: 'status', regId: r.regId, phone: '01710000002' }).ok === false);
check('phone and TrxID also show it', g.post({ action: 'status', phone: '01710000001', trxId: 'DKAAAA1001' }).passes.length === 1);
r = g.reg(2, { pass: 'online' }); check('free pass: shown to the page that registered', g.post({ action: 'status', regId: r.regId, phone: '01710000002' }).passes.length === 1);
s = g.post({ action: 'status', phone: '01710000002', email: 'p2@example.com' });
check('free pass: phone and email show the ID but no QR', s.status === 'Verified' && s.passes.length === 0, s);
let ok = 0; for (let i = 0; i < 200; i++) if (g.post({ action: 'status', regId: r.regId, phone: '01710000002' }).ok) ok++;
check('asking again and again is limited', ok < 90 && ok > 60, ok);
console.log(`${pass}/${pass + fail} checks passed`);
process.exit(fail ? 1 : 0);
