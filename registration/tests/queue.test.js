// The email queue, resend, team and abuse cases from the 1 January 2027 audit. Fake Google services, no real email.
const { makeGoogle } = require('./fake-google');
let pass = 0, fail = 0;
const check = (n, c, x) => { if (c) pass++; else { fail++; console.log('FAIL', n, x === undefined ? '' : JSON.stringify(x)); } };
const MIN = 60000;
function world(quota) {
  const g = makeGoogle(); g.q = quota === undefined ? 100 : quota; g.sent = []; g.t = Date.parse('2027-01-10T06:00:00Z'); const cache = {};
  g.ctx.Date = class extends Date { constructor(...a) { if (a.length) super(...a); else super(g.t); } static now() { return g.t; } };
  g.ctx.Utilities.formatDate = (d, tz, f) => new Date(d.getTime() + 6 * 3600e3).toISOString().slice(0, f === 'yyyy-MM-dd' ? 10 : 16);
  g.ctx.CacheService.getScriptCache = () => ({ get: k => (k !== 'settings' && cache[k] && cache[k].until > g.t ? cache[k].v : null), put: (k, v, s) => { cache[k] = { v, until: g.t + s * 1000 }; }, remove: k => { delete cache[k]; } });
  g.ctx.MailApp.getRemainingDailyQuota = () => g.q;
  g.ctx.MailApp.sendEmail = (m, s) => {
    if (g.q < 1) throw new Error('Service invoked too many times for one day: email.');
    if (g.down) throw new Error('Server error occurred. Please try again.');
    if (g.refuse === m.to) throw new Error('Invalid email: ' + m.to);
    if (g.hook) { const h = g.hook; g.hook = null; h(); }
    g.q--; g.sent.push({ to: m.to || m, subject: m.subject || s }); if (g.dieAfterSend) g.dead = true;
  };
  g.ctx.console = { log() {}, error() {} };
  g.ctx.setup();
  const S = g.sheets.Settings.data; g.set = (k, v) => { S.find(r => r[0] === k)[1] = v; }; g.set('Registration open', 'TRUE');
  g.key = S.find(r => r[0] === 'SMS key')[1];
  g.R = g.sheets.Registrations.data;
  const sh = g.sheets.Registrations, real = sh.getRange;
  sh.getRange = (...a) => { const r = real(...a); return g.dead ? Object.assign({}, r, { setValue() {} }) : r; };
  g.post = b => g.ctx.doPost({ postData: { contents: JSON.stringify(b) }, parameter: {} });
  g.tick = (min) => { g.t += (min === undefined ? 5 : min) * MIN; g.ctx.runMatcher({ triggerUid: '1' }); };
  g.reg = (i, x) => g.post(Object.assign({ action: 'register', name: 'Person ' + i, email: `p${i}@example.com`, phone: '017' + (10000000 + i), institution: 'X', className: '9', category: 'S', wallet: 'bKash', consent: true, pass: 'solo', trxId: 'DKAAAA' + (1000 + i), sender: '017' + (10000000 + i) }, x || {}));
  g.pay = (i, amt) => g.post({ action: 'sms', key: g.key, text: `You have received Tk ${amt || 200}.00 from 017${10000000 + i}. Fee Tk 0.00. Balance Tk 9.00. TrxID DKAAAA${1000 + i} at 18/11/2026 13:38` });
  g.status = (i, x) => g.post(Object.assign({ action: 'status', phone: '017' + (10000000 + i), trxId: 'DKAAAA' + (1000 + i) }, x || {}));
  g.to = i => g.sent.filter(m => m.to === `p${i}@example.com`).length;
  g.mail = n => g.R[n][19];
  return g;
}
let g, r;

// --- failures and retries
g = world(); g.reg(1); g.down = 1; r = g.pay(1);
check('a mail fault does not fail the payment SMS', r.ok === true, r);
for (let i = 2; i < 12; i++) g.reg(i);
check('ten quick events use one try, not all of them', /^Retry 1 pass after/.test(g.mail(1)), g.mail(1));
g.down = 0; g.tick(5); check('not retried too early', g.to(1) === 0);
g.tick(6); check('retried after 10 minutes', g.to(1) === 1 && /^Sent/.test(g.mail(1)), g.mail(1));

g = world(); g.reg(1); g.down = 1; g.pay(1); g.tick(60); g.down = 0; g.tick(31);
check('a one hour outage is survived', g.to(1) === 1, g.mail(1));

g = world(); g.reg(1); g.down = 1; g.pay(1); for (let i = 0; i < 8; i++) g.tick(400);
check('five faults in a row end as Failed', /^Failed: 5 tries/.test(g.mail(1)), g.mail(1));
check('the participant is told the truth about a failed email', g.status(1, { resend: true }).emailStatus === 'failed');
g.down = 0; g.ctx.retryFailedEmails(); g.tick(); check('the menu sends failed emails again', g.to(1) === 1, g.mail(1));

g = world(); g.reg(1); g.reg(2); g.refuse = 'p1@example.com'; g.pay(1); g.pay(2);
check('a refused address fails at once', /^Failed: Google refused/.test(g.mail(1)), g.mail(1));
check('and the next person still gets a pass', g.to(2) === 1);

// --- interrupted and overlapping runs
g = world(); g.reg(1); g.dieAfterSend = 1; g.pay(1); g.dead = false; g.dieAfterSend = 0;
check('a run that dies after sending leaves the row claimed', /^Sending/.test(g.mail(1)), g.mail(1));
g.tick(5); check('the claim is respected for 15 minutes', g.to(1) === 1);
g.tick(16); check('then sent again: one duplicate, never a lost pass', g.to(1) === 2 && /^Sent/.test(g.mail(1)));
g = world(0); g.reg(1); g.pay(1); g.q = 100; g.hook = () => g.tick(0); g.tick(); g.tick();
check('overlapping runs send one pass', g.to(1) === 1, g.to(1));
g = world(); g.reg(1); g.pay(1); g.R[1][19] = ''; g.ctx.queueMissingPasses(); g.tick();
check('the menu repairs rows the old script left blank', g.to(1) === 2 && /^Sent/.test(g.mail(1)));

// --- daily limit
g = world(0); for (let i = 1; i <= 55; i++) { g.reg(i); g.pay(i); if (i % 50 === 0) g.t += 11 * MIN; } g.q = 100; for (let i = 0; i < 4; i++) g.tick();
check('a backlog of 55 goes out once each', g.sent.length === 55 && new Set(g.sent.map(m => m.to)).size === 55, g.sent.length);
g = world(); g.reg(1); const real = g.ctx.MailApp.getRemainingDailyQuota; g.q = 0; g.ctx.MailApp.getRemainingDailyQuota = () => 5; g.pay(1);
check('hitting the limit mid-run is not counted as a try', g.mail(1) === 'Queued', g.mail(1)); g.ctx.MailApp.getRemainingDailyQuota = real;
g = world(); for (let i = 1; i <= 110; i++) { if (i % 50 === 0) g.t += 11 * MIN; g.reg(i, { pass: 'online' }); } for (let i = 0; i < 5; i++) g.tick();
check('free passes stop at the reserve', g.q === 30, g.q);
g.reg(500); g.pay(500); check('a paid pass still goes out', g.to(500) === 1);

// --- abuse
g = world(); for (let i = 1; i <= 120; i++) { if (i % 50 === 0) g.t += 11 * MIN; g.reg(i); } g.q = 100; g.tick(25 * 60); for (let i = 0; i < 6; i++) g.tick();
check('120 fake TrxIDs cause at most 20 emails a day', g.sent.length === 20 && g.q === 80, [g.sent.length, g.q]);
g.reg(500); g.pay(500); check('and a real payer is served', g.to(500) === 1);
g.tick(24 * 60); check('the count starts again the next day', g.sent.length === 41, g.sent.length);
g = world(); g.reg(1, { pass: 'online' }); for (let i = 0; i < 150; i++) g.status(1, { email: 'p1@example.com', trxId: '', resend: true });
check('150 resend requests send one extra email', g.to(1) === 2, g.to(1));
check('lookups are limited', g.status(1, { email: 'p1@example.com', trxId: '' }).ok === false);
g = world(); g.reg(1); g.pay(1);
check('phone and email alone do not open a paid registration', g.status(1, { trxId: '', email: 'p1@example.com' }).ok === false);
g = world(); g.set('Registration open', 'FALSE'); check('closed means closed on the server', g.reg(1).ok === false && g.R.length === 1);
g = world(); for (let i = 1; i <= 4; i++) r = g.reg(1, { pass: 'online', name: 'Kid ' + i }); check('at most 3 free passes per phone', r.ok === false && g.R.length === 4);

// --- resend
g = world(); g.reg(1); g.pay(1); const id = g.R[1][17], code = g.R[1][18]; r = g.status(1, { resend: true });
check('a real resend works with the same ID and code', r.resent && r.emailStatus === 'sent' && g.to(1) === 2 && g.R[1][17] === id && g.R[1][18] === code, r);
check('asking again straight away says so', g.status(1, { resend: true }).emailStatus === 'recent');
g.t += 11 * MIN; g.q = 0; r = g.status(1, { resend: true }); check('with no allowance it says queued, not sent', r.resent === false && r.emailStatus === 'queued', r);
g = world(0); g.reg(1); g.pay(1); g.q = 100; g.status(1, { resend: true }); g.tick(); check('a resend while queued sends one email', g.to(1) === 1);

// --- teams
g = world(); g.pay(1, 900); let t = g.reg(1, { pass: 'team' });
g.reg(2, { pass: 'team', teamCode: t.teamCode, trxId: 'DKAAAA1001' }); g.reg(3, { pass: 'team', teamCode: t.teamCode, trxId: 'DKAAAA1001' });
check('three teammates, one payment: three different passes', g.sent.length === 3 && new Set(g.R.slice(1).map(x => x[18])).size === 3 && new Set(g.R.slice(1).map(x => x[17])).size === 3);
g = world(); g.pay(1, 600); t = g.reg(1, { pass: 'team' }); r = g.reg(2, { pass: 'team', teamCode: t.teamCode, trxId: 'DKAAAA1001', phone: '01710000001' });
check('teammates sharing a phone both get a pass', !r.duplicate && g.R.length === 3 && g.to(1) === 1 && g.to(2) === 1, r);
r = g.status(1, { resend: true }); check('and both can be looked up', /NESSX-10000, NESSX-10001/.test(r.participantId) && g.sent.length === 4, r);
r = g.reg(1, { pass: 'team', name: ' person  1' }); check('the same form twice is still one registration', r.duplicate === true && g.R.length === 3, r);
g = world(); g.pay(1, 900); r = g.reg(66, { pass: 'team', trxId: 'DKAAAA1001' });
check('a stranger with only the TrxID is not verified', r.status === 'Waiting', r);
t = g.reg(1, { pass: 'team' }); check('the real payer still is', t.status === 'Verified', t);
g.tick(25 * 60); check('the stranger ends in review', g.R[1][2] === 'Needs review', g.R[1]);
g = world(); g.pay(1, 600); t = g.reg(2, { pass: 'team', trxId: 'DKAAAA1001' }); g.reg(1, { pass: 'team', teamCode: t.teamCode });
check('a teammate who registers before the payer is verified once the payer does', g.R[1][2] === 'Verified' && g.R[2][2] === 'Verified', g.R.map(x => x[2]));

// --- organisers
g = world(); g.reg(1); g.pay(1); const a = g.R[1][17], b = g.R[1][18]; g.R[1][2] = 'Waiting'; g.tick();
check('checking a verified row again keeps its ID and code', g.R[1][17] === a && g.R[1][18] === b && g.R[1][2] === 'Verified');
g = world(); g.reg(1); g.pay(1, 150); g.ctx.approveSelectedRow();
check('approving by hand sends the pass and marks the payment used', /^Sent/.test(g.mail(1)) && g.sheets.Payments.data[1][7] === g.R[1][0]);
g = world(3); g.reg(1); g.pay(1, 150); check('a payment note waits when few emails are left', g.mail(1) === 'Queued review', g.mail(1));
g.q = 100; g.tick(); check('and goes out later', /^Review email sent/.test(g.mail(1)));
const d = Object.fromEntries(g.sheets.Dashboard.data.slice(1)); check('dashboard counts reviews', d['Needs review (a person must act)'] === 1, d);
r = world().reg(1, { email: 'rahim@gmial.com' }); check('an address typo is caught', r.ok === false && /gmail\.com/.test(r.errors[0]), r);
g = world(0); g.set('Alert email', 'a@example.com'); r = g.post({ action: 'sms', key: g.key, text: 'bKash new wording Tk 200 TrxID DKZZZZ1111' });
check('an unreadable SMS is kept with no email allowance', r.ok === true && g.sheets['Unread SMS'].data.length === 2, r);

console.log(`${pass}/${pass + fail} checks passed`);
process.exit(fail ? 1 : 0);
