const { world } = require('./fake-google'), { robotics, concert } = require('./events');
let pass = 0, fail = 0;
const check = (n, c, x) => { if (c) pass++; else { fail++; console.log('FAIL', n, x === undefined ? '' : JSON.stringify(x)); } };
const P = i => '017' + (10000000 + i), T = i => 'DKAAAA' + (1000 + i);
const on = (ev, o) => { const g = world(o); g.event(ev); g.reg = (i, x = {}) => g.post({ action: 'register', name: 'Person ' + i, email: `p${i}@example.com`, phone: P(i), wallet: 'bKash', trxId: T(i), sender: P(i), pass: 'Workshop', answers: { University: 'BUET', 'T-shirt size': 'M' }, ...x }); g.to = i => g.sent.filter(m => m.to === `p${i}@example.com`); return g; };
const team = (x = {}) => ({ pass: 'Line follower', answers: { University: 'BUET', 'Robot name': 'Dhrubo' }, ...x });
let g, r, t;

// --- a brand new sheet
g = world(); r = g.get();
check('a new sheet keeps registration shut', r.open === false && r.ready === false);
g.set('Registration open', 'TRUE'); check('even if someone opens it too early', g.get().open === false && g.post({ action: 'register' }).error === 'Registration is closed.');
check('and lists what to fill in', g.health('Setting up').filter(x => x[0] === 'FIX').length >= 6, g.health('Setting up'));
check('the website never sees the to-do list, the key or the alert address', !/SMS key|problems|settings/.test(JSON.stringify(g.get())));
const n0 = g.sheets.Event.data.length; g.ctx.setup(); check('running setup twice adds nothing', g.sheets.Event.data.length === n0 && g.sheets.Passes.data.length === 2);
check('every menu item has a function behind it', (g.ctx.onOpen(), g.menu.length >= 9 && g.menu.every(m => typeof g.ctx[m[1]] === 'function')));

// --- robotics contest
g = on(robotics); r = g.get();
check('robotics: open with no code change', r.open === true && r.event.name === 'Dhaka Robo Cup 2027' && r.passes.length === 3, g.health('Setting up'));
check('Bangla digits in a price', r.passes[1].price === 300);
check('nothing left to fix except the phone', g.ctx.healthRows().filter(x => x[0] === 'FIX').every(x => x[1] === 'Payment phone'), g.ctx.healthRows().filter(x => x[0] === 'FIX'));
check('the page link is made for them', /\?e=AKfycbTESTrobotics0000000000$/.test(g.health('Your registration page')[0][2]));
r = g.reg(1); check('one person registers and waits', r.status === 'Waiting', r); g.sms(P(1), 300, T(1));
check('payment: verified with their own ID', g.cell(1, 'Status') === 'Verified' && g.cell(1, 'Participant ID') === 'ROBO-10001');
let m = g.to(1)[0]; check('email carries the event, not NESS X', m && m.name === 'Example Robotics Society' && /Dhaka Robo Cup 2027/.test(m.subject) && /Gate 2/.test(m.htmlBody) && /BUET/.test(m.htmlBody) && !/ness|notre dame|summit/i.test(JSON.stringify(m)), m && m.subject);
check('dark text on a yellow header', /background:#FFC400[^"]*color:#14171A/.test(m.htmlBody));
check('an answer kept off the pass stays off', !/T-shirt/.test(m.htmlBody) && g.cell(1, 'T-shirt size') === 'M');
r = g.post({ action: 'status', phone: P(1), trxId: T(1) }); check('the website gets the pass', r.passes[0].pass === 'Workshop' && r.passes[0].details[0][1] === 'BUET' && r.passes[0].code.length === 10, r);
r = g.reg(2, { answers: { University: 'BUET', 'T-shirt size': 'XXL' } }); check('a choice that is not on the list is refused', !r.ok && /T-shirt size/.test(r.errors[0]), r);
r = g.reg(2, { answers: {} }); check('required answers are required', r.errors.length === 2, r);
r = g.reg(2, { pass: 'Old pass' }); check('a hidden pass cannot be bought', !r.ok, r);
r = g.reg(2, { pass: 'Made up' }); check('nor an invented one', !r.ok, r);

// one price for a whole team of 5
t = g.reg(10, team()); g.sms(P(10), 1500, T(10)); check('team price: the first one is verified', g.cell(2, 'Status') === 'Verified' && t.newTeam, t);
for (let i = 11; i <= 14; i++) r = g.reg(i, team({ teamCode: t.teamCode, trxId: T(10), sender: P(10) }));
check('all five share one payment', g.R.filter(x => x[g.R[0].indexOf('Team code')] === t.teamCode && x[2] === 'Verified').length === 5, r);
r = g.reg(15, team({ teamCode: t.teamCode, trxId: T(10) })); check('a sixth is refused', !r.ok && /5 members/.test(r.errors[0]), r);
r = g.reg(16, { pass: 'Quiz', teamCode: t.teamCode, answers: { University: 'X', 'T-shirt size': 'M' } }); check('a team code only works for its own pass', !r.ok, r);
r = g.reg(17, team({ trxId: T(10) })); check('a new team cannot use that payment', r.status === 'Needs review', r);
g.reg(18, team()); r = g.reg(19, team()); check('places count teams, not people', /full/.test(r.error || ''), r);
// price per person, team up to 3
g = on(robotics); g.sms(P(20), 200, T(20)); const q = { pass: 'Quiz', trxId: T(20), sender: P(20) };
t = g.reg(20, q); r = g.reg(21, { ...q, teamCode: t.teamCode }); check('price per person: 200 Tk covers two', t.status === 'Verified' && r.status === 'Verified', [t, r]);
r = g.reg(22, { ...q, teamCode: t.teamCode }); check('but not three', r.status === 'Needs review', r);
g.sms(P(30), 200, T(30)); r = g.reg(31, { pass: 'Quiz', trxId: T(30) }); check('a stranger with only the TrxID waits', r.status === 'Waiting', r);

// places, last day, price change
g = on(robotics); g.set('Free passes per mobile', '3', 'Settings');
t = g.reg(1); g.sheets.Passes.data[2][5] = '2'; g.ctx.forget(); g.reg(2); r = g.reg(3); check('a full pass is refused', !r.ok && /full/.test(r.error) && g.get().passes[1].shut === 'full', r);
g.tick(25 * 60); r = g.reg(3); check('people who never paid give their place back', r.ok === true, r);
g = on(robotics); g.t = Date.parse('2027-01-20T17:00:00Z'); check('open on the last day', g.reg(1).ok); g.t += 2 * 3600e3; check('shut the day after', /ended/.test(g.reg(2).error) && g.get().passes[1].shut === 'ended');
g = on(robotics); g.reg(1); g.sheets.Passes.data[2][2] = '500'; g.ctx.forget(); g.sms(P(1), 300, T(1)); check('raising a price never hurts someone who already registered', g.cell(1, 'Status') === 'Verified');

// the phone was off for two days
g = on(robotics); g.reg(1); g.tick(26 * 60); check('no payment after a day: review', g.cell(1, 'Status') === 'Needs review' && g.to(1).length === 1);
g.tick(); g.tick(); check('asked about once only', g.to(1).length === 1); g.tick(22 * 60); g.sms(P(1), 300, T(1)); check('the late payment still gives a pass, with nobody helping', g.cell(1, 'Status') === 'Verified' && g.to(1).length === 2, g.cell(1, 'Review reason'));
g = on(robotics); g.reg(1); g.ui.answer = `You have received Tk 300.00 from ${P(1)}. Fee Tk 0.00. Balance Tk 9.00. TrxID ${T(1)} at 18/11/2026 13:38`; g.ctx.pasteSms(); check('pasting the SMS works without the phone', g.cell(1, 'Status') === 'Verified', g.ui.says);
g.ctx.pasteSms(); check('pasting twice is harmless', /already/.test(g.ui.says[1]) && g.sheets.Payments.data.length === 2); g.ui.answer = 'hello'; g.ctx.pasteSms(); check('pasting the wrong thing says so', /not a/.test(g.ui.says[2]));

// Nagad
g = on(robotics); r = g.reg(1, { wallet: 'Nagad' }); check('Nagad is refused when the club has no Nagad number', !r.ok);
g.set('Nagad number', '01800000000'); r = g.reg(1, { wallet: 'Nagad' }); check('with one it goes to a person', r.status === 'Needs review' && /Nagad/.test(g.cell(1, 'Review reason')), r);
g.row = 2; g.ctx.approveSelectedRow(); check('who approves it', g.cell(1, 'Status') === 'Verified' && g.to(1).length === 2);

// organisers who change the sheet
g = on(robotics); g.reg(1); g.R.forEach(row => { while (row.length < g.R[0].length) row.push(''); row.reverse(); }); g.ctx.forget(); g.sms(P(1), 300, T(1)); check('columns in any order still work', g.cell(1, 'Status') === 'Verified' && g.to(1).length === 1 && /^Sent/.test(g.cell(1, 'Pass email')));
g.reg(2); check('and new people land in the right columns', g.cell(2, 'Name') === 'Person 2' && g.cell(2, 'University') === 'BUET' && g.cell(2, 'TrxID') === T(2));
g.sheets.Questions.data.push(['Meal', 'Choice', 'Veg, Non-veg', 'FALSE', '', 'FALSE', '']); g.ctx.forget(); g.reg(3, { answers: { University: 'X', 'T-shirt size': 'L', Meal: 'Veg' } }); check('a question added later gets its own column', g.cell(3, 'Meal') === 'Veg' && g.cell(1, 'University') === 'BUET');
g.R[0][g.R[0].indexOf('TrxID')] = 'Transaction'; g.ctx.forget(); check('a renamed heading shuts registration and says why', g.get().open === false && g.ctx.config().problems.some(x => /"TrxID" is missing/.test(x)) && g.health("Setting up").length === 1);

// mistakes in the tabs
const bad = (f, re) => { const w = on(robotics); f(w); w.ctx.forget(); return w.get().open === false && w.ctx.config().problems.some(x => re.test(x)); };
check('a blank price is not free', bad(w => { w.sheets.Passes.data[1][2] = ''; }, /Type 0 if it is free/));
check('a wrong number type', bad(w => w.set('bKash number', '12345'), /bKash number/));
check('a pass name typed wrong in Questions', bad(w => { w.sheets.Questions.data[2][4] = 'Line folower'; }, /no pass called/));
check('a question that clashes with a column', bad(w => { w.sheets.Questions.data[1][0] = 'Email'; }, /Use other words/));
check('a choice with no choices', bad(w => { w.sheets.Questions.data[3][2] = ''; }, /at least 2/));
check('a last day that is not a date', bad(w => { w.sheets.Passes.data[1][6] = 'soon'; }, /Last day/));
check('a Google Drive logo', bad(w => w.set('Logo link', 'https://drive.google.com/file/d/1/view'), /Drive/));

// --- free concert, in Bangla
g = on(concert); check('concert: open, with no bKash number needed', g.get().open === true, g.ctx.config().problems); check('and the phone is not asked for', g.health('Payment phone').length === 0);
const c = (i, x = {}) => g.reg(i, { pass: 'Free entry', wallet: '', trxId: '', sender: '', answers: { 'How many people are coming with you?': '২', 'Need a wheelchair space?': 'No' }, ...x });
r = c(1, { name: 'রহিম উদ্দিন', phone: '০১৭১০০০০০০১' }); check('a free pass comes at once', r.status === 'Verified' && g.cell(1, 'Participant ID') === 'BOI-10001' && g.cell(1, 'How many people are coming with you?') === '2', r);
check('Bangla names survive', /রহিম উদ্দিন/.test(g.to(1)[0].htmlBody) && /বৈশাখী সন্ধ্যা/.test(g.to(1)[0].subject) && /বৈশাখী সন্ধ্যা/.test(g.to(1)[0].htmlBody)); check('white text on maroon', /background:#7A1F3D[^"]*color:#FFFFFF/.test(g.to(1)[0].htmlBody));
r = g.post({ action: 'status', phone: P(1), email: 'p1@example.com' }); check('a free QR is not given out for a phone and email', r.ok && r.passes.length === 0, r);
r = c(2, { answers: { 'How many people are coming with you?': 'two', 'Need a wheelchair space?': 'Maybe', 'Guardian mobile': '123' } }); check('wrong kinds of answer are caught', r.errors.length === 3, r);
for (let i = 1; i <= 4; i++) r = c(5, { name: 'Kid ' + i }); check('free passes per mobile are limited', !r.ok && /3 free/.test(r.error), r);

// --- visitors up to no good
g = on(robotics); g.reg(1, { name: '=HYPERLINK("http://x","y")', answers: { University: '=1+1', 'T-shirt size': 'M' } }); const last = []; const sh = g.sheets.Registrations, ar = sh.appendRow; sh.appendRow = x => { last.push(x); ar(x); };
g.reg(2, { name: '=cmd()', answers: { University: '1-2', 'T-shirt size': 'M' } }); check('typed formulas and dates are stored as text', last[0].filter(x => typeof x === 'string' && /^[=+\-@]/.test(x)).length === 0 && last[0].includes("'1-2") && last[0].includes("'=cmd()"), last[0]);
g.reg(3, { name: '<img src=x onerror=1>', answers: { University: 'A & B "C"', 'T-shirt size': 'M' } }); g.sms(P(3), 300, T(3)); check('nothing typed becomes HTML in the email', !/<img src=x/.test(g.to(3)[0].htmlBody) && /A &amp; B &quot;C&quot;/.test(g.to(3)[0].htmlBody));
check('odd answers do not break it', g.reg(4, { answers: 'x' }).ok === false && g.reg(4, { answers: null }).ok === false && g.post(null).ok === false && g.reg(4, { answers: { University: { a: 1 }, 'T-shirt size': ['M'] } }).ok !== undefined);
check('a wrong SMS key is refused', g.post({ action: 'sms', key: 'x', text: 'You have received Tk 300.00' }).ok === false); check('pretend payments cannot be asked for from outside', g.post({ action: 'pretend', id: g.cell(1, 'Reg ID') }).ok === false);
g = on(robotics); g.set('Registrations per 10 minutes', '5', 'Settings'); for (let i = 1; i <= 6; i++) r = g.reg(i); check('a flood is stopped', !r.ok && g.R.length === 6, r);
g = on(robotics); g.ctx.startBalance(100000); g.reg(1); g.reg(2); g.sms(P(1), 300, T(1), '1,300.00'); g.sms(P(2), 300, T(2), '55.00'); check('a faked payment SMS is held', g.cell(1, 'Status') === 'Verified' && g.cell(2, 'Status') === 'Waiting' && g.health('Payments held as possibly fake')[0][0] === 'LOOK');
g.tick(20); check('then sent to a person', g.cell(2, 'Status') === 'Needs review' && /does not add up/.test(g.cell(2, 'Review reason')));

// --- test mode
g = on(robotics); g.set('Test mode', 'TRUE'); r = g.reg(1); g.ctx.pretendPaidId(r.regId); check('a pretend payment gives a pass marked TEST', g.cell(1, 'Status') === 'Verified' && /^\[TEST\]/.test(g.to(1)[0].subject) && /not a real pass/.test(g.to(1)[0].htmlBody) && g.get().test === true);
g.set('Test mode', 'FALSE'); let err = ''; r = g.reg(2); try { g.ctx.pretendPaidId(r.regId); } catch (e) { err = String(e); } check('pretend payments stop working in real use', /off/.test(err) && g.cell(2, 'Status') === 'Waiting');
check('leftover test payments are pointed out', g.health('Test mode')[0][0] === 'FIX'); check('clearing is refused while live', /Nothing was deleted/.test(g.ctx.clearTestRows()) && g.R.length === 3);
g.set('Test mode', 'TRUE'); g.ctx.clearTestData(); check('clearing empties it and IDs start again', g.R.length === 1 && g.sheets.Payments.data.length === 1); g.reg(5); g.sms(P(5), 300, T(5)); check('the first real person is number 1', g.cell(1, 'Participant ID') === 'ROBO-10001', g.cell(1, 'Participant ID'));
check('clearing is refused once a real payment is in', /real payments/.test(g.ctx.clearTestRows()) && g.R.length === 2);

// --- email queue
g = on(robotics); g.reg(1); g.down = 1; g.sms(P(1), 300, T(1)); g.tick(5); check('a mail fault keeps the pass', /^Retry 1/.test(g.cell(1, 'Pass email'))); g.down = 0; g.tick(11); check('and it goes out later', g.to(1).length === 1);
g = on(robotics, { quota: 0 }); for (let i = 1; i <= 55; i++) { g.reg(i); g.sms(P(i), 300, T(i)); } g.q = 100; for (let i = 0; i < 4; i++) g.tick(); check('55 passes wait for the next day and go once each', g.sent.length === 55 && new Set(g.sent.map(x => x.to)).size === 55, g.sent.length);
g = on(robotics); for (let i = 1; i <= 120; i++) g.reg(i); g.tick(25 * 60); for (let i = 0; i < 6; i++) g.tick(); check('120 fake TrxIDs cause at most 20 emails a day', g.sent.length === 20, g.sent.length);
g = on(robotics); g.reg(1); g.refuse = 'p1@example.com'; g.sms(P(1), 300, T(1)); check('a refused address is shown in the health check', g.health('Emails that failed')[0][0] === 'LOOK'); g.refuse = ''; g.ctx.retryFailedEmails(); g.tick(); check('and can be sent again', g.to(1).length === 1);
g = on(robotics); g.reg(1); g.sms(P(1), 300, T(1)); r = g.post({ action: 'status', phone: P(1), trxId: T(1), resend: true }); check('email my pass again', r.resent && g.to(1).length === 2); check('same form twice is one registration', g.reg(1).duplicate && g.R.length === 2);
g.ctx.updateHealth(); check('the health tab is written', g.sheets['Health check'].data.some(x => x[1] === 'Workshop' && /1 verified/.test(x[2])));
check('no trace of NESS X in the product file', !/ness ?x|notre ?dame|summit/i.test(require('fs').readFileSync(__dirname + '/../Registration.gs', 'utf8').replace(/https:\/\/nasifnaser06-cyber\.github\.io\/ndesc-website-trial\/r\//, '')));

console.log(`${pass}/${pass + fail} checks passed`);
process.exit(fail ? 1 : 0);
