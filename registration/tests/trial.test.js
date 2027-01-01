// The one-file trial script: loads as a single file and runs the whole journey with pretend money.
const fs = require('fs'), path = require('path'), vm = require('vm');
const { makeGoogle } = require('./fake-google');
const g = makeGoogle(); let pass = 0, fail = 0;
const check = (n, c, x) => { if (c) pass++; else { fail++; console.log('FAIL', n, JSON.stringify(x)); } };
g.ctx.Utilities.formatDate = (d, tz, f) => f === 'dd/MM/yyyy HH:mm' ? '01/01/2027 19:30' : '010127';
vm.runInContext(fs.readFileSync(path.join(__dirname, '../trial/Trial-Registration.gs'), 'utf8'), g.ctx);
g.ctx.setup();
const r = g.ctx.doPost({ postData: { contents: JSON.stringify({ action: 'register', pass: 'solo', name: 'Test One', email: 't@example.com', phone: '01712345678', institution: 'X', className: 'Class 9', category: 'S', wallet: 'bKash', trxId: 'TEST123456', sender: '01712345678' }) } });
check('waiting first', r.ok && r.status === 'Waiting', r);
check('bad line refused', /^Not added/.test(g.ctx.pretendPaymentText('10, 123, X')));
check('pretend payment read', /^Added 10 Tk/.test(g.ctx.pretendPaymentText('10, 01712345678, TEST123456')));
const row = g.sheets.Registrations.data[1];
check('verified with a 9xxxx ID', row[2] === 'Verified' && row[17] === 'NESSX-90000', row);
check('email is marked as a test', /^\[TRIAL\]/.test(g.mails[0].subject) && /This is a test/.test(g.mails[0].htmlBody), g.mails[0] && g.mails[0].subject);
console.log(`${pass}/${pass + fail} checks passed`); process.exit(fail ? 1 : 0);
