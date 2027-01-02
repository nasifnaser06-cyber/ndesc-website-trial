// NESS X TRIAL registration script, all in one file. Made by registration/trial/build.py.
// For a separate trial sheet only. Never paste this into the real registration sheet.

/**
 * NESSX registration: the Google Sheet side.
 *
 * Lives in Extensions > Apps Script of the club's registration Sheet, next to Logic.gs and Qr.gs.
 * Deployed as a web app ("Execute as: Me", "Who has access: Anyone"). The website and the
 * payment phone both send to that one web address:
 *
 *   {"action":"register", ...form fields}        from the Register page
 *   {"action":"status", "phone":..., "trxId":...} from "Check my registration"
 *   {"action":"sms", "key":..., "text":...}       from the SMS forwarder on the payment phone
 *
 * First time: run setup() once from the editor. See registration/README.md.
 */

var SHEETS = {
  REG: 'Registrations',
  PAY: 'Payments',
  REVIEW: 'Needs review',
  UNREAD: 'Unread SMS',
  SETTINGS: 'Settings',
  DASH: 'Dashboard',
  BAL: 'Balance log',
};

var REG_COLS = ['Reg ID', 'Submitted', 'Status', 'Pass', 'Name', 'Email', 'Phone', 'Institution', 'Class',
  'Category', 'Segments', 'Team code', 'Parent name', 'Parent phone', 'Wallet', 'TrxID', 'Paid from',
  'Participant ID', 'Check code', 'Pass email', 'Review reason', 'Team notes'];
var PAY_COLS = ['Received', 'Wallet', 'Kind', 'Amount', 'From', 'TrxID', 'SMS time', 'Used by', 'Balance check'];
var BAL_COLS = ['Received', 'TrxID', 'Before (code)', 'After (code)', 'State'];
/** The trial script sets this to true: its pretend SMS all say "Balance Tk 0.00". */
var SKIP_ZERO_BALANCE = true;

var DEFAULT_SETTINGS = [
  ['Registration open', 'TRUE', 'TRUE or FALSE. This is the real on/off switch: FALSE refuses every registration.'],
  ['Solo price', '10', 'Tk'],
  ['Team price', '20', 'Tk per person'],
  ['bKash number', '', 'The club number people send money to'],
  ['Nagad number', '', 'Leave blank if Nagad is not used'],
  ['SMS key', '', 'Secret. Made by setup(). The phone forwarder must send it.'],
  ['Alert email', '', 'Who hears about an SMS with a TrxID that could not be read'],
  ['Email from name', 'NESS X TRIAL', ''],
  ['Reply-to email', '', ''],
  ['Website', 'https://nasifnaser06-cyber.github.io/ndesc-website-trial/ness/', ''],
  ['Keep for paid passes', '30', 'Emails a day kept for first-time paid passes. Free passes, resends and payment notes may not use them.'],
  ['Payment notes a day', '20', 'Most "checking your payment" emails in one day, so fake forms cannot use up the allowance'],
];

// ---------------------------------------------------------------- web app

function doPost(e) {
  var body = {};
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    body = {};
  }
  // SMS forwarder apps sometimes send form fields or query parameters instead of JSON.
  var params = (e && e.parameter) || {};
  Object.keys(params).forEach(function (k) { if (body[k] === undefined) body[k] = params[k]; });

  var out;
  try {
    if (body.action === 'register') out = handleRegister(body);
    else if (body.action === 'status') out = handleStatus(body);
    else if (body.action === 'sms' || body.text) out = handleSms(body);
    else out = { ok: false, error: 'Unknown request.' };
  } catch (err) {
    console.error(err);
    out = { ok: false, error: 'Something went wrong on our side. Please try again in a minute.' };
  }
  return json(out);
}

/** The website reads this to know whether registration is open and which numbers to show. */
function doGet() {
  var s = settings();
  return json({
    ok: true,
    open: s['Registration open'] === 'TRUE',
    prices: { solo: Number(s['Solo price']), team: Number(s['Team price']), online: 0 },
    bkash: s['bKash number'] || '',
    nagad: s['Nagad number'] || '',
  });
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// ---------------------------------------------------------------- register

function handleRegister(b) {
  var s = settings();
  if (s['Registration open'] !== 'TRUE') return { ok: false, error: 'Registration is closed.' };
  // A hidden form field people never see: only bots fill it in.
  if (String(b.hp_field || '').trim()) return { ok: false, error: 'Something went wrong. Please try again.' };

  var r = {
    pass: String(b.pass || ''),
    name: clean(b.name, 80),
    email: clean(b.email, 120).toLowerCase(),
    phone: normPhone(b.phone),
    institution: clean(b.institution, 120),
    className: clean(b.className, 40),
    category: String(b.category || ''),
    segments: [],
    teamCode: clean(b.teamCode, 6).toUpperCase(),
    parentName: '',
    parentPhone: '',
    wallet: String(b.wallet || ''),
    trxId: normTrx(b.trxId),
    sender: normPhone(b.sender),
    consent: b.consent === true || b.consent === 'true',
  };
  if (r.pass === 'online') { r.wallet = ''; r.trxId = ''; r.sender = ''; }
  r.segments = [passIncludes(r.pass)];
  var errors = validateRegistration(r);
  if (errors.length) return { ok: false, errors: errors };

  // Flood guard: at most 60 new registrations in any 10 minutes, so a script can't fill the sheet or
  // use up the daily email allowance that the real pass emails need.
  var cache = CacheService.getScriptCache();
  var recent = Number(cache.get('reg-recent') || 0);
  if (recent >= 60) return { ok: false, error: 'A lot of people are registering right now. Please try again in a few minutes.' };
  cache.put('reg-recent', String(recent + 1), 600);

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = sheet(SHEETS.REG);
    var rows = readRegs();

    // Same person sending the same form twice: answer with the first one. The name must match too,
    // because teammates or siblings often share one phone number.
    var dup = rows.filter(function (x) {
      return x.status !== 'Cancelled' && x.phone === r.phone && x.pass === r.pass && sameName(x.name, r.name) &&
        (r.pass === 'online' ? x.email === r.email : x.trxId === r.trxId);
    })[0];
    if (dup) return { ok: true, regId: dup.id, status: dup.status, teamCode: dup.teamCode, duplicate: true };

    // Free passes cost the sender nothing, so one phone number can only ask for a few (siblings can share).
    if (r.pass === 'online' && rows.filter(function (x) { return x.phone === r.phone && x.pass === 'online'; }).length >= 3) {
      return { ok: false, error: 'This mobile number already has 3 free registrations. Email us if you need another.' };
    }

    // Team codes: the first teammate gets a new one, the others type it in.
    var newTeam = false;
    if (r.pass === 'team') {
      if (r.teamCode) {
        var members = rows.filter(function (x) { return x.teamCode === r.teamCode && x.status !== 'Cancelled'; });
        if (!members.length) return { ok: false, errors: ['We could not find that team code. Check it with your teammate, or leave it blank to start a new team.'] };
        if (members.length >= LOGIC.MAX_TEAM) return { ok: false, errors: ['That team already has 3 members.'] };
      } else {
        r.teamCode = newCode(6, rows.map(function (x) { return x.teamCode; }));
        newTeam = true;
      }
    } else {
      r.teamCode = '';
    }

    var id = 'R' + Utilities.formatDate(new Date(), 'Asia/Dhaka', 'yyMMdd') + '-' + newCode(5, rows.map(function (x) { return x.id; }));
    sh.appendRow([id, new Date(), 'Waiting', r.pass, r.name, r.email, "'" + r.phone, r.institution, r.className,
      r.category, r.segments.join(', '), r.teamCode, r.parentName, r.parentPhone ? "'" + r.parentPhone : '',
      r.wallet, r.trxId, r.sender ? "'" + r.sender : '', '', '', '', '', '']);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }

  runMatcher(); // pays may already be in; a free pass is verified now
  var now = readRegs().filter(function (x) { return x.id === id; })[0];
  return { ok: true, regId: id, status: now ? now.status : 'Waiting', teamCode: r.teamCode, newTeam: newTeam };
}

// ---------------------------------------------------------------- status lookup

function handleStatus(b) {
  var phone = normPhone(b.phone), trx = normTrx(b.trxId), email = clean(b.email, 120).toLowerCase(), regId = clean(b.regId, 20);
  if (!phone || (!trx && !email && !regId)) return { ok: false, error: 'Enter your phone number and your TrxID (or email for a free registration).' };
  // The page that just registered asks again every few seconds with its own Reg ID, so that has its own, higher limit.
  var cache = CacheService.getScriptCache(), lookKey = 'look-' + (regId ? 'r-' : '') + phone, looks = Number(cache.get(lookKey) || 0);
  if (looks >= (regId ? 90 : 20)) return { ok: false, error: 'Too many checks for this number. Please try again in 10 minutes.' };
  cache.put(lookKey, String(looks + 1), 600);

  // Paid: phone and TrxID. Email only works for free passes, so knowing someone's email is not enough.
  var match = readRegs().filter(function (x) {
    if (x.phone !== phone || x.status === 'Cancelled') return false;
    if (regId) return x.id === regId;
    return (x.pass === 'online' ? email && x.email === email : trx && x.trxId === trx);
  });
  if (!match.length) return { ok: false, error: 'No registration found with those details.' };

  // Teammates can share a phone and a TrxID, so there may be several people here.
  var verified = match.filter(function (x) { return x.status === 'Verified'; });
  var r = verified[0] || match[match.length - 1];
  var out = {
    ok: true,
    regId: r.id,
    status: r.status,
    participantId: verified.map(function (x) { return x.participantId; }).join(', '),
    reason: r.status === 'Needs review' ? 'Our team is checking your payment.' : '',
    pending: verified.length ? match.length - verified.length : 0,
    resent: false,
    // The pass itself, so the website can show it. Needs the Reg ID or the TrxID: for a free pass, a phone
    // number and an email are too easy to guess, so that QR only goes to the email.
    passes: verified.filter(function (x) { return regId || x.pass !== 'online'; }).map(function (x) {
      return { name: x.name, pass: x.pass, participantId: x.participantId, code: x.checkCode };
    }),
  };
  if (!b.resend || !verified.length) return out;

  var asked = verified.filter(function (x) {
    if (!/^Sent/.test(x.emailState)) return false;
    // Once every 10 minutes and 3 times in 6 hours, so this button can't use up the daily allowance.
    var n = Number(cache.get('resend-n-' + x.id) || 0);
    if (cache.get('resend-' + x.id) || n >= 3) return false;
    cache.put('resend-' + x.id, '1', 600);
    cache.put('resend-n-' + x.id, String(n + 1), 21600);
    setEmailState(x.row, x.id, QUEUE.AGAIN);
    return true;
  }).map(function (x) { return x.id; });
  if (asked.length) runEmailQueue(WEB_BATCH);

  // Say what really happened, not what we hoped for.
  var now = readRegs().filter(function (x) { return verified.some(function (v) { return v.id === x.id; }); });
  out.resent = asked.length > 0 && now.every(function (x) { return asked.indexOf(x.id) < 0 || /^Sent/.test(x.emailState); });
  out.emailStatus = out.resent ? 'sent'
    : now.some(function (x) { return /^Failed/.test(x.emailState); }) ? 'failed'
    : now.some(function (x) { return !/^Sent/.test(x.emailState); }) ? 'queued' : 'recent';
  return out;
}

// ---------------------------------------------------------------- SMS from the payment phone

function handleSms(b) {
  var s = settings();
  if (!s['SMS key'] || String(b.key || '') !== s['SMS key']) return { ok: false, error: 'Not allowed.' };
  var p = parseBkashSms(b.text);
  var props = PropertiesService.getScriptProperties();
  props.setProperty('lastSmsMs', String(Date.now()));

  if (p.ignored) {
    // Money going out also changes the balance, so the next payment still adds up.
    var out = readMove(b.text);
    if (out) noteMove(out);
    return { ok: true, ignored: true };
  }
  if (!p.ok) {
    sheet(SHEETS.UNREAD).appendRow([new Date(), asText(p.raw, 2000)]);
    sendAlert('An SMS with a TrxID could not be read', 'It is in the "Unread SMS" tab. If bKash changed its wording, the reader needs an update.\n\n' + p.raw);
    return { ok: true, unread: true };
  }
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var already = readPays().some(function (x) { return x.trxId === p.trxId; });
    if (!already) {
      sheet(SHEETS.PAY).appendRow([new Date(), p.wallet, p.kind, p.amount, "'" + p.from, p.trxId, p.time, '', '']);
      noteMove(readMove(b.text) || { trxId: p.trxId, before: null, after: null }, true);
      SpreadsheetApp.flush();
    }
  } finally {
    lock.releaseLock();
  }
  runMatcher();
  return { ok: true, trxId: p.trxId };
}

// ---------------------------------------------------------------- balance check (spots a fake bKash SMS)
//
// Every bKash SMS gives the balance after it. A real one must start where the last one ended. Somebody who
// fakes an SMS can't know the balance, so theirs won't join up and is held for a person to look at.
// The check starts when an organiser types the balance once (NESSX menu). Balances are kept only as codes.

function balanceCode(paisa) {
  if (paisa === null || paisa < 0) return '';
  var d = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, settings()['SMS key'] + '|' + paisa);
  return d.slice(0, 8).map(function (x) { return ('0' + (x & 255).toString(16)).slice(-2); }).join('').replace(/^/, 'b'); // starts with a letter, so the sheet keeps it as text
}

function readMoves() {
  var sh = sheet(SHEETS.BAL);
  if (!sh) return [];
  return sh.getDataRange().getValues().map(function (v, i) {
    return { row: i + 1, trxId: String(v[1]), before: String(v[2]), after: String(v[3]), state: String(v[4]) };
  }).slice(1).filter(function (m) { return m.trxId; });
}

/** Saves one balance change and re-checks the ones that were held. locked: the caller already has the script lock. */
function noteMove(move, locked) {
  if (SKIP_ZERO_BALANCE && move.after === 0) return;
  var lock = LockService.getScriptLock();
  if (!locked) lock.waitLock(20000);
  try {
    var moves = readMoves();
    if (!moves.some(function (m) { return m.state === 'OK'; })) return; // not started yet
    if (moves.some(function (m) { return m.trxId === move.trxId; })) return;
    var m = { trxId: move.trxId, before: balanceCode(move.before), after: balanceCode(move.after), state: 'Check' };
    sheet(SHEETS.BAL).appendRow([new Date(), m.trxId, m.before, m.after, m.state]);
    settleBalances();
  } finally {
    if (!locked) lock.releaseLock();
  }
}

/** Call with the script lock held. Writes what joined up, and the Balance check column in Payments. */
function settleBalances() {
  var moves = readMoves();
  joinBalances(moves).forEach(function (m) { sheet(SHEETS.BAL).getRange(m.row, 5).setValue('OK'); });
  var state = {};
  moves.forEach(function (m) { state[m.trxId] = m.state; });
  var c = PAY_COLS.indexOf('Balance check') + 1;
  readPays().forEach(function (p) { if (state[p.trxId] && state[p.trxId] !== p.check) sheet(SHEETS.PAY).getRange(p.row, c).setValue(state[p.trxId]); });
}

/** NESSX menu: start the check, or start it again after money moved without an SMS. */
function setBalance() {
  var ui = SpreadsheetApp.getUi();
  var a = ui.prompt('bKash balance', 'Open the bKash app on the payment phone and type the balance it shows now, for example 1250.50', ui.ButtonSet.OK_CANCEL);
  if (a.getSelectedButton() !== ui.Button.OK) return;
  var tk = Number(String(a.getResponseText()).replace(/[^\d.]/g, ''));
  if (!String(a.getResponseText()).match(/\d/) || !(tk >= 0)) return ui.alert('That is not an amount.');
  startBalance(Math.round(tk * 100));
  ui.alert('Done. A payment that does not add up is now held for you to check.');
}

function startBalance(paisa) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    sheet(SHEETS.BAL).appendRow([new Date(), 'START' + Date.now(), '', balanceCode(paisa), 'OK']);
    settleBalances();
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  runMatcher();
}

/** NESSX menu: you found the selected payment in the bKash app, so it is real. */
function acceptPayment() {
  var sh = SpreadsheetApp.getActiveSheet();
  if (sh.getName() !== SHEETS.PAY) throw new Error('Select the payment in the Payments tab first.');
  var row = sh.getActiveRange().getRow();
  var p = readPays().filter(function (x) { return x.row === row; })[0];
  if (!p || p.check !== 'Check') throw new Error('This payment is not waiting for a balance check.');
  acceptPaymentTrx(p.trxId);
}

function acceptPaymentTrx(trxId) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    readMoves().forEach(function (m) { if (m.trxId === trxId) sheet(SHEETS.BAL).getRange(m.row, 5).setValue('OK'); });
    settleBalances();
    readRegs().forEach(function (r) {
      if (r.trxId === trxId && r.status === 'Needs review' && r.reviewReason === BALANCE_REASON) sheet(SHEETS.REG).getRange(r.row, col('Status')).setValue('Waiting');
    });
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  runMatcher();
}

// ---------------------------------------------------------------- matching (also runs every 5 minutes)

function runMatcher(e) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return;
  try {
    var s = settings();
    var prices = { solo: Number(s['Solo price']), team: Number(s['Team price']), online: 0 };
    var regs = readRegs(), pays = readPays();
    var d = decide(regs, pays, prices, Date.now());
    var sh = sheet(SHEETS.REG), psh = sheet(SHEETS.PAY);
    var byId = {};
    regs.forEach(function (r) { byId[r.id] = r; });

    d.verify.forEach(function (v) {
      var r = byId[v.id];
      r.status = 'Verified';
      // A row that is checked again keeps its ID and code, so a QR already sent goes on working.
      r.participantId = r.participantId || nextParticipantId();
      r.checkCode = r.checkCode || newCode(10, []);
      sh.getRange(r.row, col('Status')).setValue('Verified');
      sh.getRange(r.row, col('Participant ID')).setValue(r.participantId);
      sh.getRange(r.row, col('Check code')).setValue(r.checkCode);
      sh.getRange(r.row, col('Review reason')).setValue('');
      if (v.trxId) markPaymentUsed(psh, pays, v.trxId, r.id);
      // Saved before anything is sent: if the run stops here, the next one still sends the pass.
      sh.getRange(r.row, col('Pass email')).setValue(QUEUE.PASS);
    });
    d.review.forEach(function (v) {
      var r = byId[v.id];
      sh.getRange(r.row, col('Status')).setValue('Needs review');
      sh.getRange(r.row, col('Review reason')).setValue(v.reason);
      sh.getRange(r.row, col('Pass email')).setValue(QUEUE.REVIEW);
    });
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  // The 5-minute timer clears the queue. A person waiting on the website only waits for a few emails.
  runEmailQueue(e && e.triggerUid ? TIMER_BATCH : WEB_BATCH);
  if (e && e.triggerUid) {
    try { updateDashboard(); } catch (err) { console.error('Dashboard: ' + err); }
  }
}

// ---------------------------------------------------------------- email queue
//
// The "Pass email" column is the queue:
//   Queued / Queued again / Queued review  waiting to be sent
//   Sending <time> <kind>                  one run has claimed it (freed after 15 minutes if that run died)
//   Retry <n> <kind> after <time>          Google had a fault: tried again after 10 min, 30 min, 2 h, 6 h
//   Sent ... / Review email sent ...       Google accepted it (a wrong address still bounces later)
//   Failed: ...                            a person must act: NESSX menu > Send failed emails again

var QUEUE = { PASS: 'Queued', AGAIN: 'Queued again', REVIEW: 'Queued review' };
var WEB_BATCH = 3, TIMER_BATCH = 40, STUCK_MS = 15 * 60 * 1000;
var RETRY_MINUTES = [10, 30, 120, 360]; // the 5th fault in a row marks it Failed

/** What an unsent row is waiting for: {kind, tries}, or null if there is nothing to send. */
function queueItem(r, nowMs) {
  var st = r.emailState, m, kind = '', tries = 0;
  if (st === QUEUE.PASS) kind = 'pass';
  else if (st === QUEUE.AGAIN) kind = 'again';
  else if (st === QUEUE.REVIEW) kind = 'review';
  else if ((m = st.match(/^Retry (\d+) (pass|again|review) after (\d+)$/)) && nowMs >= Number(m[3])) { tries = Number(m[1]); kind = m[2]; }
  else if ((m = st.match(/^Sending (\d+) (pass|again|review) (\d+)$/)) && nowMs - Number(m[1]) > STUCK_MS) { kind = m[2]; tries = Number(m[3]); }
  if (!kind) return null;
  if (kind === 'review' ? r.status !== 'Needs review' : r.status !== 'Verified') return null;
  return { kind: kind, tries: tries };
}

/** Writes the email state to the right row even if someone sorted the sheet meanwhile. */
function setEmailState(row, id, value) {
  var sh = sheet(SHEETS.REG);
  if (String(sh.getRange(row, 1).getValue()) !== id) {
    var hit = readRegs().filter(function (x) { return x.id === id; })[0];
    if (!hit) return;
    row = hit.row;
  }
  sh.getRange(row, col('Pass email')).setValue(value);
}

function runEmailQueue(max) {
  var started = Date.now(), claimed = [];
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return;
  try {
    var left = quotaLeft();
    var s = settings(), keep = Number(s['Keep for paid passes'] || 30), notesMax = Number(s['Payment notes a day'] || 20);
    var props = PropertiesService.getScriptProperties();
    var today = Utilities.formatDate(new Date(), 'Asia/Dhaka', 'yyyy-MM-dd');
    var saved = String(props.getProperty('notes_today') || '').split('|');
    var notes = saved[0] === today ? Number(saved[1]) : 0, notesBefore = notes;
    var rank = function (x) { return x.r.pass === 'online' ? 2 : x.q.kind === 'pass' ? 0 : x.q.kind === 'again' ? 1 : 3; };
    readRegs().map(function (r) { return { r: r, q: queueItem(r, started) }; })
      .filter(function (x) { return x.q && isTestReg(x.r) === !!TEST; }) // a self-test never touches real rows, and the timer never touches its rows
      .sort(function (a, b) { return rank(a) - rank(b) || a.r.createdMs - b.r.createdMs; })
      .forEach(function (x) {
        if (claimed.length >= max || left < 1) return;
        if (rank(x) > 0 && left <= keep) return; // the last ones are for first-time paid passes only
        if (x.q.kind === 'review') { if (notes >= notesMax) return; notes++; }
        setEmailState(x.r.row, x.r.id, 'Sending ' + started + ' ' + x.q.kind + ' ' + x.q.tries);
        claimed.push(x);
        left--;
      });
    if (notes !== notesBefore) props.setProperty('notes_today', today + '|' + notes);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  var limitHit = false;
  claimed.forEach(function (x) {
    var r = x.r, q = x.q, state;
    var back = q.tries ? 'Retry ' + q.tries + ' ' + q.kind + ' after ' + started : { pass: QUEUE.PASS, again: QUEUE.AGAIN, review: QUEUE.REVIEW }[q.kind];
    // Google stops a run at 6 minutes, so hand back what does not fit.
    if (limitHit || Date.now() - started > 4 * 60 * 1000) { setEmailState(r.row, r.id, back); return; }
    try {
      var sent = q.kind === 'review' ? sendReviewEmail(r) : sendPassEmail(r, q.kind === 'again');
      var when = Utilities.formatDate(new Date(), 'Asia/Dhaka', 'd MMM HH:mm');
      state = !sent ? back : (q.kind === 'review' ? 'Review email sent ' : 'Sent ') + when;
    } catch (err) {
      console.error('Email failed for ' + r.id + ': ' + err);
      var why = emailErrorKind(err);
      if (why === 'limit') { limitHit = true; state = back; } // not this person's fault: doesn't count as a try
      else if (why === 'address') state = 'Failed: Google refused this address';
      else if (q.tries >= RETRY_MINUTES.length) state = 'Failed: 5 tries, Google kept giving an error';
      else state = 'Retry ' + (q.tries + 1) + ' ' + q.kind + ' after ' + (Date.now() + RETRY_MINUTES[q.tries] * 60000);
    }
    setEmailState(r.row, r.id, state);
  });
}

/** 'limit' = daily allowance used up, 'address' = can never work, 'fault' = worth trying again. */
function emailErrorKind(err) {
  var t = String((err && err.message) || err);
  if (/too many times|limit exceeded|quota/i.test(t)) return 'limit';
  if (/invalid (email|recipient|argument: to)|no recipient/i.test(t)) return 'address';
  return 'fault';
}

/** NESSX menu: puts every Failed email back in the queue. Fix wrong addresses first. */
function retryFailedEmails() {
  requeue(function (r) { return /^Failed/.test(r.emailState); }, 'failed');
}

/** NESSX menu: Verified people whose Pass email cell is empty (left behind by the old script). */
function queueMissingPasses() {
  requeue(function (r) { return r.status === 'Verified' && !r.emailState; }, 'missing');
}

function requeue(test, word) {
  var lock = LockService.getScriptLock(), n = 0;
  lock.waitLock(30000);
  try {
    readRegs().filter(test).forEach(function (r) {
      if (r.status !== 'Verified' && r.status !== 'Needs review') return;
      setEmailState(r.row, r.id, r.status === 'Verified' ? QUEUE.PASS : QUEUE.REVIEW);
      n++;
    });
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  SpreadsheetApp.getActive().toast(n + ' ' + word + ' email(s) put in the queue. They go out within a few minutes.');
}

/** One small tab that shows if anything is stuck. It replaces alert emails. */
function updateDashboard() {
  var sh = sheet(SHEETS.DASH);
  if (!sh) return;
  var regs = readRegs();
  var count = function (f) { return regs.filter(f).length; };
  var last = Number(PropertiesService.getScriptProperties().getProperty('lastSmsMs') || 0);
  var fmt = function (ms) { return ms ? Utilities.formatDate(new Date(ms), 'Asia/Dhaka', 'd MMM HH:mm') : 'none yet'; };
  [
    ['Needs review (a person must act)', count(function (r) { return r.status === 'Needs review'; })],
    ['Payments held: the bKash balance does not add up', readPays().filter(function (p) { return p.hold; }).length],
    ['Balance check', readMoves().some(function (m) { return m.state === 'OK'; }) ? 'On' : 'Off: start it from the NESSX menu'],
    ['Emails failed (a person must act)', count(function (r) { return /^Failed/.test(r.emailState); })],
    ['Verified but no email recorded', count(function (r) { return r.status === 'Verified' && !r.emailState; })],
    ['Passes accepted by Google (not proof of delivery)', count(function (r) { return /^Sent/.test(r.emailState); })],
    ['Emails waiting in the queue', count(function (r) { return /^Queued/.test(r.emailState); })],
    ['Emails waiting to be tried again', count(function (r) { return /^Retry/.test(r.emailState); })],
    ['Emails being sent now', count(function (r) { return /^Sending/.test(r.emailState); })],
    ['Waiting for payment', count(function (r) { return r.status === 'Waiting'; })],
    ['Verified', count(function (r) { return r.status === 'Verified'; })],
    ['Emails left today (at 0, the queue waits for the reset)', quotaLeft()],
    ['Last message from the payment phone', fmt(last)],
    ['Dashboard updated', fmt(Date.now())],
  ].forEach(function (v, i) {
    sh.getRange(i + 2, 1).setValue(v[0]);
    sh.getRange(i + 2, 2).setValue(v[1]);
  });
}

function markPaymentUsed(psh, pays, trxId, regId) {
  for (var i = 0; i < pays.length; i++) {
    if (pays[i].trxId === trxId) {
      var cell = psh.getRange(pays[i].row, PAY_COLS.indexOf('Used by') + 1);
      var cur = String(cell.getValue() || '');
      if (cur.split(', ').indexOf(regId) >= 0) return;
      cell.setValue(cur ? cur + ', ' + regId : regId);
      return;
    }
  }
}

// ---------------------------------------------------------------- emails

var EMAIL = {
  INK: '#15233b', MUTED: '#5f6b7d', LINE: '#e6e4dc', NIGHT: '#0f1e36', STAR: '#e9eef6', HAZE: '#a9b7cc', SOFT: '#f1f4f8',
  CATEGORY: { P: 'Primary', J: 'Junior', S: 'Secondary', HS: 'Higher Secondary' },
  PASS: { solo: 'Solo pass', team: 'Team pass', online: 'Online segments' },
};

/** The navy NESS X header and white card every email shares. */
function emailFrame(bodyHtml) {
  var E = EMAIL;
  return '<!DOCTYPE html><html><body style="margin:0;padding:0;background:#f4f4f2">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f4f4f2"><tr><td align="center" style="padding:16px 8px">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;background:#ffffff;border:1px solid #d3d1c7;border-radius:12px;font-family:Arial,Helvetica,sans-serif;color:' + E.INK + '">' +
    '<tr><td bgcolor="' + E.NIGHT + '" style="background:' + E.NIGHT + ';padding:18px 24px;border-radius:12px 12px 0 0">' +
    '<div style="font-size:12px;letter-spacing:0.5px;color:' + E.HAZE + '">Notre Dame Eco and Space Club</div>' +
    '<div style="font-size:22px;font-weight:bold;color:' + E.STAR + ';margin-top:2px">NESS X</div>' +
    '<div style="font-size:13px;color:' + E.HAZE + '">10th National Earth and Space Summit</div>' +
    '</td></tr>' +
    '<tr><td bgcolor="#fff1c9" style="background:#fff1c9;padding:10px 24px;font-size:14px;color:#5c4300"><b>This is a test.</b> It is not a real NESS X pass.</td></tr>' +
    '<tr><td style="padding:20px 24px;font-size:15px;line-height:1.6">' + bodyHtml +
    '<p style="font-size:14px;margin:16px 0 0">See you at NESS X,<br>NESS X Organizers<br><span style="color:' + E.MUTED + '">Notre Dame Eco and Space Club</span></p>' +
    '</td></tr></table></td></tr></table></body></html>';
}

function sendReviewEmail(r) {
  var E = EMAIL;
  var body =
    '<p style="margin:0 0 10px">Hi ' + esc(r.name) + ',</p>' +
    '<p style="margin:0 0 12px">We couldn\'t match your payment automatically, so someone from our team will check it by hand, usually within a day. ' +
    'You don\'t need to do anything right now. Please don\'t pay again.</p>' +
    '<p style="margin:0 0 12px;font-size:14px;color:' + E.MUTED + '">Registration: ' + esc(r.id) + '<br>TrxID: ' + esc(r.trxId || 'none') + '</p>' +
    '<p style="margin:0">If we need anything from you, we\'ll reply to this email.</p>';
  return mail(r.email, 'We\'re checking your NESS X payment', emailFrame(body), false);
}

/** The QR picture, made here in the script (Qr.gs), so it always travels inside the email. */
function qrBlob(checkCode) {
  var signed = qrPngBytes(checkCode).map(function (b) { return b > 127 ? b - 256 : b; }); // Apps Script bytes are signed
  return Utilities.newBlob(signed, 'image/png', 'NESSX-pass-qr.png');
}

function detailRow(k, v, last) {
  var border = last ? '' : 'border-bottom:1px solid ' + EMAIL.LINE + ';';
  return '<tr><td style="padding:7px 0;color:' + EMAIL.MUTED + ';' + border + '">' + k + '</td>' +
    '<td align="right" style="padding:7px 0;text-align:right;' + border + '">' + v + '</td></tr>';
}

function sendPassEmail(r, isResend) {
  var E = EMAIL;
  var passName = E.PASS[r.pass] || 'Solo pass';
  var online = r.pass === 'online';
  var blob = qrBlob(r.checkCode);
  var qr = '<img src="cid:qr" width="200" height="200" alt="Your NESS X pass QR code" style="display:block;margin:0 auto;width:200px;height:200px">';
  var body =
    '<p style="margin:0 0 10px">Hi ' + esc(r.name) + ',</p>' +
    '<p style="margin:0 0 16px">You\'re registered for NESS X. ' + (online ? '' : 'Your payment is confirmed and ') + (online ? 'This is your entry pass.' : 'this is your entry pass.') + '</p>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid #d3d1c7;border-radius:12px"><tr><td align="center" style="padding:16px">' +
    qr +
    '<div style="font-size:13px;color:' + E.MUTED + ';margin-top:8px">Show this QR code at the registration desk</div>' +
    '</td></tr></table>' +
    '<p style="font-size:13px;color:' + E.MUTED + ';margin:8px 0 16px;text-align:center">Tip: take a screenshot now, so you have it even without internet.</p>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size:14px;margin:0 0 16px">' +
    detailRow('Name', esc(r.name)) +
    detailRow('Participant ID', '<b>' + esc(r.participantId) + '</b>') +
    detailRow('Pass', passName) +
    detailRow('Category', esc(E.CATEGORY[r.category] || r.category)) +
    detailRow('Institution', esc(r.institution), true) +
    '</table>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="' + E.SOFT + '" style="background:' + E.SOFT + ';border-radius:8px;margin:0 0 16px"><tr><td style="padding:12px 14px;font-size:14px">' +
    '<b>When and where</b><br>28 to 30 January 2027<br>Notre Dame College, Motijheel, Dhaka' +
    '</td></tr></table>' +
    '<p style="margin:0 0 4px;font-size:14px"><b>On the day</b></p>' +
    '<p style="margin:0 0 16px;font-size:14px">1. Bring your student ID card.<br>2. Show this QR code at the registration desk.<br>' +
    (online ? '3. Collect your NESS X pass at the registration desk.' : '3. Collect your NESS X pass. You only need to check in once.') + '</p>' +
    '<p style="margin:0;font-size:14px">Questions? Reply to this email.</p>';
  return mail(r.email, 'Your NESS X pass: ' + r.participantId + (isResend ? ' (sent again)' : ''), emailFrame(body), true, blob);
}

/** qr: optional PNG blob, shown in the email body and attached so it can be saved. */
function mail(to, subject, html, important, qr) {
  var s = settings();
  if (!to) return false;
  if (quotaLeft() < (important ? 1 : 5)) return false; // keep the last few for passes
  var msg = { to: to, subject: '[TRIAL] ' + subject, htmlBody: html, name: s['Email from name'] || 'NESS X Organizers', replyTo: s['Reply-to email'] || undefined };
  if (qr) {
    msg.inlineImages = { qr: qr };
    msg.attachments = [qr.copyBlob().setName('NESSX-pass-qr.png')];
  }
  if (TEST) { if (TEST.down) throw new Error('Pretend fault'); TEST.mails.push({ to: to, html: html, qr: !!qr }); return true; }
  MailApp.sendEmail(msg);
  return true;
}

// ---------------------------------------------------------------- alerts

// The "No payment SMS for 6 hours" alert was removed (Mahmud, 25 Dec 2026): no such
// emails to nasifnaser06@gmail.com or ndesc.organizers.2027@gmail.com.

function sendAlert(subject, text) {
  var to = settings()['Alert email'];
  if (!to) return;
  try {
    MailApp.sendEmail(to, 'NESSX registration alert: ' + subject, text);
  } catch (err) {
    console.error('Alert not sent: ' + err); // the message is already saved in the Unread SMS tab
  }
}

// ---------------------------------------------------------------- sheet helpers

function sheet(name) {
  return SpreadsheetApp.getActive().getSheetByName(name);
}

function col(name) {
  return REG_COLS.indexOf(name) + 1;
}

function settings() {
  if (TEST) return TEST.settings;
  var cache = CacheService.getScriptCache();
  var hit = cache.get('settings');
  if (hit) return JSON.parse(hit);
  var vals = sheet(SHEETS.SETTINGS).getDataRange().getValues();
  var s = {};
  vals.slice(1).forEach(function (v) { s[String(v[0]).trim()] = String(v[1]).trim(); });
  s['Registration open'] = String(s['Registration open']).toUpperCase();
  cache.put('settings', JSON.stringify(s), 60);
  return s;
}

/** Clears the cached settings straight after someone edits the Settings tab. */
function onEdit(e) {
  if (e && e.range && e.range.getSheet().getName() === SHEETS.SETTINGS) CacheService.getScriptCache().remove('settings');
}

function readRegs() {
  var vals = sheet(SHEETS.REG).getDataRange().getValues();
  var out = [];
  for (var i = 1; i < vals.length; i++) {
    var v = vals[i];
    if (!v[0]) continue;
    out.push({
      row: i + 1, id: String(v[0]), createdMs: new Date(v[1]).getTime(), status: String(v[2]), pass: String(v[3]),
      name: String(v[4]), email: String(v[5]), phone: normPhone(v[6]), institution: String(v[7]), className: String(v[8]),
      category: String(v[9]), segments: String(v[10]), teamCode: String(v[11]), wallet: String(v[14]),
      trxId: normTrx(v[15]), sender: normPhone(v[16]), participantId: String(v[17]), checkCode: String(v[18]),
      emailState: String(v[19]), reviewReason: String(v[20] || ''),
    });
  }
  return out;
}

function readPays() {
  var vals = sheet(SHEETS.PAY).getDataRange().getValues();
  var out = [];
  for (var i = 1; i < vals.length; i++) {
    var v = vals[i];
    if (!v[5]) continue;
    out.push({ row: i + 1, wallet: String(v[1]), kind: String(v[2]), amount: Number(v[3]), from: normPhone(v[4]), trxId: normTrx(v[5]),
      receivedMs: new Date(v[0]).getTime(), check: String(v[8] || ''), hold: String(v[8] || '') === 'Check' });
  }
  return out;
}

/**
 * Participant IDs run NESSX-10000, NESSX-10001, ... for everyone (one counter, not per category).
 * Also looks at the IDs already in the sheet, so a reset counter or copied rows never repeat a number.
 */
var FIRST_PARTICIPANT_NUMBER = 90000; // trial passes start at NESSX-90000
function nextParticipantId() {
  var props = PropertiesService.getScriptProperties();
  var n = Number(props.getProperty('participant_next') || FIRST_PARTICIPANT_NUMBER);
  readRegs().forEach(function (r) {
    var m = String(r.participantId || '').match(/^NESSX-(\d{5,})$/);
    if (m && Number(m[1]) >= n) n = Number(m[1]) + 1;
  });
  props.setProperty('participant_next', String(n + 1));
  return 'NESSX-' + n;
}

/** Random code of letters and digits, without look-alikes (0/O, 1/I). */
function newCode(len, taken) {
  var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (var tries = 0; tries < 50; tries++) {
    var c = '';
    for (var i = 0; i < len; i++) c += chars.charAt(Math.floor(Math.random() * chars.length));
    if (taken.indexOf(c) < 0) return c;
  }
  throw new Error('Could not make a unique code');
}

function sameName(a, b) {
  var n = function (s) { return String(s || '').toLowerCase().replace(/[\s.]+/g, ' ').trim(); };
  return n(a) === n(b);
}

function clean(s, max) {
  // Trim first, so " =formula" can't slip past the check, then stop text that starts with = + - @
  // (or a tab or return) from running as a spreadsheet formula.
  return String(s || '').replace(/[<>]/g, '').trim().replace(/^[=+\-@\t\r]+/, "'").slice(0, max);
}

/** A value for a sheet cell that must stay plain text (SMS text, scanned codes). */
function asText(s, max) {
  var t = String(s == null ? '' : s).slice(0, max || 2000);
  return /^[=+\-@\t\r]/.test(t) ? "'" + t : t;
}

function esc(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ---------------------------------------------------------------- one-time setup

/** Run once from the Apps Script editor. Safe to run again: it only adds what is missing. */
function setup() {
  var ss = SpreadsheetApp.getActive();
  ss.setSpreadsheetTimeZone('Asia/Dhaka');
  var make = function (name, header) {
    var sh = ss.getSheetByName(name) || ss.insertSheet(name);
    if (header && sh.getLastRow() === 0) {
      sh.appendRow(header);
      sh.setFrozenRows(1);
      sh.getRange(1, 1, 1, header.length).setFontWeight('bold').setBackground('#f3f3f3');
    }
    return sh;
  };
  make(SHEETS.REG, REG_COLS);
  make(SHEETS.PAY, PAY_COLS);
  make(SHEETS.UNREAD, ['Received', 'SMS text']);
  make(SHEETS.DASH, ['What', 'Now']);
  make(SHEETS.BAL, BAL_COLS);
  // Sheets made before the balance check have no heading for its column.
  var pay = sheet(SHEETS.PAY), c = PAY_COLS.indexOf('Balance check') + 1;
  if (!pay.getRange(1, c).getValue()) pay.getRange(1, c).setValue('Balance check').setFontWeight('bold').setBackground('#f3f3f3');
  var set = make(SHEETS.SETTINGS, ['Setting', 'Value', 'Notes']);
  var have = set.getDataRange().getValues().map(function (v) { return v[0]; });
  DEFAULT_SETTINGS.forEach(function (d) { if (have.indexOf(d[0]) < 0) set.appendRow(d); });
  // A long random secret for the phone.
  var vals = set.getDataRange().getValues();
  for (var i = 1; i < vals.length; i++) {
    if (vals[i][0] === 'SMS key' && !vals[i][1]) set.getRange(i + 1, 2).setValue(Utilities.getUuid().replace(/-/g, ''));
  }
  // Review list: a live filter of the Registrations tab, read-only.
  var rev = make(SHEETS.REVIEW, null);
  if (rev.getLastRow() === 0) {
    rev.getRange('A1').setFormula('=QUERY(Registrations!A:V, "select * where C = \'Needs review\'", 1)');
  }
  // Backup matcher every 5 minutes.
  var has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'runMatcher'; });
  if (!has) ScriptApp.newTrigger('runMatcher').timeBased().everyMinutes(5).create();
  CacheService.getScriptCache().remove('settings');
}

/**
 * For the payment team: after fixing a row in review (for example the person sent the rest of
 * the money, or typed the TrxID wrong), set its Status back to "Waiting" and the matcher will
 * try again. To verify by hand, select the row and run approveSelectedRow().
 */
function approveSelectedRow() {
  var sh = SpreadsheetApp.getActiveSheet();
  if (sh.getName() !== SHEETS.REG) throw new Error('Select a row in the Registrations tab.');
  var r = sh.getActiveRange().getRow();
  if (r < 2) return;
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
  var reg = readRegs().filter(function (x) { return x.row === r; })[0];
  if (reg.status === 'Verified' && reg.participantId) throw new Error('This row is already verified as ' + reg.participantId + '.');
  reg.status = 'Verified';
  reg.participantId = reg.participantId || nextParticipantId();
  reg.checkCode = reg.checkCode || newCode(10, []);
  if (reg.trxId) markPaymentUsed(sheet(SHEETS.PAY), readPays(), reg.trxId, reg.id);
  sh.getRange(r, col('Status')).setValue('Verified');
  sh.getRange(r, col('Participant ID')).setValue(reg.participantId);
  sh.getRange(r, col('Check code')).setValue(reg.checkCode);
  sh.getRange(r, col('Review reason')).setValue('Approved by hand ' + Utilities.formatDate(new Date(), 'Asia/Dhaka', 'd MMM HH:mm'));
  sh.getRange(r, col('Pass email')).setValue(QUEUE.PASS);
  SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  runEmailQueue(WEB_BATCH);
}

function onOpen() {
  SpreadsheetApp.getUi().createMenu('NESSX')
    .addItem('Run matching now', 'runMatcher')
    .addItem('Approve the selected row by hand', 'approveSelectedRow')
    .addSeparator()
    .addItem('TRIAL: pretend a payment arrived', 'pretendPayment')
    .addItem('TRIAL: pretend a FAKE payment', 'pretendFake')
    .addItem('TRIAL: test everything (free)', 'runAllTests')
    .addItem('Send failed emails again', 'retryFailedEmails')
    .addItem('Send passes that were never emailed', 'queueMissingPasses')
    .addSeparator()
    .addItem('Type the bKash balance (spots fake payments)', 'setBalance')
    .addItem('The selected payment is real', 'acceptPayment')
    .addToUi();
}

// ---------------------------------------------------------------- trial only: test everything with one click

/** While a self-test runs: its own settings, no real emails. Otherwise null. */
var TEST = null;
var TEST_MAIL = '@selftest.invalid';
function isTestReg(r) { return r.email.slice(-TEST_MAIL.length) === TEST_MAIL; }
function quotaLeft() { return TEST ? 100 : MailApp.getRemainingDailyQuota(); }

/** Menu. Adds pretend people and payments, checks every result, then deletes them. No money, no real email. */
function runAllTests() {
  var r = selfTest();
  SpreadsheetApp.getUi().alert(r.failed ? r.failed + ' of ' + r.total + ' checks FAILED. See the "Test results" tab.' : 'All ' + r.total + ' checks passed.');
}

function selfTest() {
  var real = settings(), results = [], run = newCode(3, []), base = 10000000 + Math.floor(Math.random() * 89000000);
  var cfg = {};
  Object.keys(real).forEach(function (k) { cfg[k] = real[k]; });
  cfg['Registration open'] = 'TRUE'; cfg['Solo price'] = '10'; cfg['Team price'] = '20'; cfg['Alert email'] = '';
  TEST = { settings: cfg, mails: [], down: false };
  CacheService.getScriptCache().remove('reg-recent');

  var phone = function (i) { return '019' + String(base + i).slice(-8); };
  var trx = function (i) { return 'ZZT' + run + ('0000' + i).slice(-4); };
  var mailTo = function (i) { return 'p' + i + run.toLowerCase() + TEST_MAIL; };
  var post = function (b) { return JSON.parse(doPost({ postData: { contents: JSON.stringify(b) }, parameter: {} }).getContent()); };
  var reg = function (i, x) {
    var b = { action: 'register', pass: 'solo', name: 'Self Test ' + i, email: mailTo(i), phone: phone(i), institution: 'Self test', className: 'Class 9', category: 'S', wallet: 'bKash', trxId: trx(i), sender: phone(i) };
    Object.keys(x || {}).forEach(function (k) { b[k] = x[k]; });
    return post(b);
  };
  var sms = function (i, amount, key) { return post({ action: 'sms', key: key || cfg['SMS key'], text: 'You have received Tk ' + amount + '.00 from ' + phone(i) + '. Fee Tk 0.00. Balance Tk 0.00. TrxID ' + trx(i) + ' at 01/01/2027 12:00' }); };
  var row = function (i) { return readRegs().filter(function (r) { return r.email === mailTo(i); })[0] || {}; };
  var mails = function (i) { return TEST.mails.filter(function (m) { return m.to === mailTo(i); }); };
  var check = function (name, test) {
    var ok = false, note = '';
    try { ok = test() === true; } catch (err) { note = String(err); }
    results.push([ok ? 'PASS' : 'FAIL', name, note]);
  };

  try {
    check('Register first: waits for the payment', function () { return reg(1).status === 'Waiting'; });
    check('Payment arrives: verified', function () { return sms(1, 10).ok && row(1).status === 'Verified'; });
    check('Pass email has the ID and a QR code', function () { var m = mails(1); return m.length === 1 && m[0].html.indexOf(row(1).participantId) > 0 && m[0].qr; });
    check('Same payment SMS twice: counted once', function () { sms(1, 10); return readPays().filter(function (p) { return p.trxId === trx(1); }).length === 1 && mails(1).length === 1; });
    check('Same form twice: one registration', function () { return reg(1).duplicate === true; });
    check('Pay first, register after: verified at once', function () { sms(2, 10); return reg(2).status === 'Verified'; });
    check('Wrong amount: needs review, and the person is told', function () { reg(3); sms(3, 5); return row(3).status === 'Needs review' && mails(3).length === 1; });
    check('Someone else uses a used TrxID: needs review', function () { return reg(4, { trxId: trx(1) }).status === 'Needs review'; });
    check('Wrong paying number: needs review', function () { sms(5, 10); return reg(5, { sender: phone(99) }).status === 'Needs review'; });
    check('Two teammates, one payment, same phone: two passes', function () {
      sms(6, 40); var t = reg(6, { pass: 'team' });
      reg(7, { pass: 'team', teamCode: t.teamCode, phone: phone(6), trxId: trx(6), sender: phone(6) });
      return row(6).status === 'Verified' && row(7).status === 'Verified' && row(6).participantId !== row(7).participantId;
    });
    check('Stranger with only a team TrxID: not verified', function () { sms(8, 40); return reg(9, { pass: 'team', trxId: trx(8) }).status === 'Waiting'; });
    check('Free online pass: verified at once', function () { return reg(10, { pass: 'online', trxId: '', sender: '', wallet: '' }).status === 'Verified'; });
    check('Email typo is caught', function () { return reg(11, { email: 'someone@gmial.com' }).ok === false; });
    check('Email my pass again: sent once, then refused for a while', function () {
      var b = { action: 'status', phone: phone(2), trxId: trx(2), resend: true };
      return post(b).emailStatus === 'sent' && post(b).emailStatus === 'recent' && mails(2).length === 2;
    });
    check('Phone and email alone cannot open a paid registration', function () { return post({ action: 'status', phone: phone(2), email: mailTo(2) }).ok === false; });
    check('A payment with the wrong SMS key is refused', function () { return sms(12, 10, 'wrong').ok === false; });
    check('An OTP message is ignored', function () { return post({ action: 'sms', key: cfg['SMS key'], text: 'Your bKash OTP is 123456' }).ignored === true; });
    check('Email fault: the pass is kept and tried again', function () { reg(13); TEST.down = true; sms(13, 10); TEST.down = false; return /^Retry 1/.test(row(13).emailState); });
    check('The website can show the pass and its QR', function () {
      var d = post({ action: 'status', regId: row(1).id, phone: phone(1) });
      return d.passes.length === 1 && d.passes[0].code === row(1).checkCode && d.passes[0].participantId === row(1).participantId;
    });
    check('Real payments add up, a fake one is held', function () {
      var bal = function (i, after) { return post({ action: 'sms', key: cfg['SMS key'], text: 'You have received Tk 10.00 from ' + phone(i) + '. Fee Tk 0.00. Balance Tk ' + after + '.00. TrxID ' + trx(i) + ' at 01/01/2027 12:00' }); };
      var start = 5000000 + Math.floor(Math.random() * 4000000);
      sheet(SHEETS.BAL).appendRow([new Date(), 'ZZT' + run + '9999', '', balanceCode(start * 100), 'OK']);
      bal(15, start + 10); bal(16, 777);
      return reg(15).status === 'Verified' && reg(16).status === 'Waiting' && !mails(16).length;
    });
    check('Registration closed: refused', function () { cfg['Registration open'] = 'FALSE'; var r = reg(14); cfg['Registration open'] = 'TRUE'; return r.ok === false && /closed/.test(r.error); });
  } finally {
    TEST = null;
    removeTestRows();
  }

  var ss = SpreadsheetApp.getActive(), out = ss.getSheetByName('Test results') || ss.insertSheet('Test results');
  out.clear();
  out.appendRow(['Result', 'Check', 'Run ' + Utilities.formatDate(new Date(), 'Asia/Dhaka', 'd MMM HH:mm')]);
  results.forEach(function (r) { out.appendRow(r); });
  return { total: results.length, failed: results.filter(function (r) { return r[0] === 'FAIL'; }).length, results: results };
}

/** Deletes only what a self-test made: its own email ending, and TrxIDs that start with ZZT. */
function removeTestRows() {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    readRegs().filter(isTestReg).reverse().forEach(function (r) { sheet(SHEETS.REG).deleteRow(r.row); });
    readPays().filter(function (p) { return /^ZZT[A-Z0-9]{3}\d{4}$/.test(p.trxId); }).reverse().forEach(function (p) { sheet(SHEETS.PAY).deleteRow(p.row); });
    readMoves().filter(function (m) { return /^ZZT[A-Z0-9]{3}\d{4}$/.test(m.trxId); }).reverse().forEach(function (m) { sheet(SHEETS.BAL).deleteRow(m.row); });
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
}

// ---------------------------------------------------------------- trial only

/** Menu: test without spending money. Goes through the same reader and matcher as a real bKash SMS. */
function pretendPayment() {
  var ui = SpreadsheetApp.getUi();
  var a = ui.prompt('Pretend a payment arrived', 'Type: amount, number that paid, TrxID\nExample: 10, 01712345678, TEST123456', ui.ButtonSet.OK_CANCEL);
  if (a.getSelectedButton() !== ui.Button.OK) return;
  ui.alert(pretendPaymentText(a.getResponseText()));
}

/** Menu: what a cheat would send. The balance in it is a guess, so the balance check should hold it. */
function pretendFake() {
  var ui = SpreadsheetApp.getUi();
  if (!readMoves().some(function (m) { return m.state === 'OK'; })) return ui.alert('Start the balance check first: NESSX > Type the bKash balance. Any amount will do for a test.');
  var a = ui.prompt('Pretend a FAKE payment', 'Type: amount, number that paid, TrxID\nExample: 10, 01712345678, FAKE123456', ui.ButtonSet.OK_CANCEL);
  if (a.getSelectedButton() !== ui.Button.OK) return;
  ui.alert(pretendPaymentText(a.getResponseText(), '98,765.43') + ' It should say "Check" in the Payments tab, and nobody gets a pass from it.');
}

function pretendPaymentText(line, balance) {
  var p = String(line).split(','), amount = Number(p[0]), from = normPhone(p[1]), trx = normTrx(p[2]);
  if (!(amount > 0) || !from || !LOGIC.TRX_RE.test(trx)) return 'Not added. Use: amount, 11-digit number, TrxID of 8 to 12 letters and numbers.';
  var when = Utilities.formatDate(new Date(), 'Asia/Dhaka', 'dd/MM/yyyy HH:mm');
  var out = handleSms({ key: settings()['SMS key'], text: 'You have received Tk ' + amount.toFixed(2) + ' from ' + from + '. Fee Tk 0.00. Balance Tk ' + (balance || '0.00') + '. TrxID ' + trx + ' at ' + when });
  return out.ok && out.trxId ? 'Added ' + amount + ' Tk with TrxID ' + trx + '.' : 'Not added: ' + (out.error || 'the SMS reader did not understand it');
}


/**
 * NESSX registration: the rules, with no Google services in them.
 * Kept separate from Code.gs so they can be tested on a computer (registration/tests).
 *
 * Two jobs:
 *   parseBkashSms(text)  reads a bKash "money in" SMS
 *   decide(...)          says which waiting registrations to verify and which to send to review
 */

var BALANCE_REASON = 'The bKash balance does not add up. Look for this TrxID in the bKash app';

var LOGIC = {
  TRX_RE: /^[A-Z0-9]{8,12}$/,
  PHONE_RE: /^01[3-9]\d{8}$/,
  CATEGORIES: ['P', 'J', 'S', 'HS'],
  PASSES: ['solo', 'team', 'online'],
  MAX_TEAM: 3,
  NO_PAYMENT_HOURS: 24,
  HOLD_MINUTES: 15,
};

/** "+880 1712-345678", "8801712345678", "01712345678" -> "01712345678" (or "" if it is not a BD mobile). */
function normPhone(s) {
  var d = String(s || '').replace(/\D/g, '');
  if (d.indexOf('880') === 0) d = d.slice(2);
  if (d.length === 10 && d.charAt(0) === '1') d = '0' + d;
  return LOGIC.PHONE_RE.test(d) ? d : '';
}

/** Upper case, letters and digits only. */
function normTrx(s) {
  return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/**
 * Reads a bKash SMS. Confirmed formats (18 Nov 2026):
 *   Cash In Tk 1,000.00 from 01XXXXXXXXX successful. Fee Tk 0.00. Balance Tk 1,035.17. TrxID DKI4MZEC1K at 18/11/2026 17:50. ...
 *   You have received Tk 1,000.00 from 01XXXXXXXXX. Fee Tk 0.00. Balance Tk 1,075.27. TrxID DK481HDVPG at 04/11/2026 13:38
 * Returns {ok:true, kind, amount, from, trxId, time} for money in,
 *         {ok:false, raw} for an unreadable message that has a TrxID (sent to review),
 *         {ok:false, ignored:true} for everything else (OTPs, offers, money going out). The balance itself is never kept: see readMove.
 */
function parseBkashSms(text) {
  var t = String(text || '').replace(/\s+/g, ' ').trim();
  var patterns = [
    { kind: 'cash_in', re: /^Cash In Tk ([\d,]+\.\d{2}) from (01\d{9}) successful\..*?TrxID ([A-Z0-9]{8,12}) at (\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})/i },
    { kind: 'received', re: /^You have received Tk ([\d,]+\.\d{2}) from (01\d{9})\..*?TrxID ([A-Z0-9]{8,12}) at (\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})/i },
  ];
  for (var i = 0; i < patterns.length; i++) {
    var m = t.match(patterns[i].re);
    if (m) {
      return {
        ok: true,
        wallet: 'bKash',
        kind: patterns[i].kind,
        amount: Number(m[1].replace(/,/g, '')),
        from: m[2],
        trxId: m[3].toUpperCase(),
        time: m[6] + '-' + m[5] + '-' + m[4] + ' ' + m[7] + ':' + m[8], // Dhaka time, as bKash writes it
      };
    }
  }
  var outgoing = /^(Cash Out|Send Money|Payment|Bill|Mobile Recharge|Recharge)/i.test(t);
  if (/TrxID/i.test(t) && !/\bOTP\b|\bPIN\b/i.test(t) && !outgoing) return { ok: false, raw: t };
  return { ok: false, ignored: true };
}

/**
 * The bKash balance before and after one SMS, in paisa, or null if it can't be read.
 * Used to spot a fake "bKash" SMS: whoever writes one can't know the real balance.
 */
function readMove(text) {
  var t = String(text || '').replace(/\s+/g, ' ').trim();
  var num = function (re) { var m = t.match(re); return m ? Math.round(Number(m[1].replace(/,/g, '')) * 100) : null; };
  var id = t.match(/TrxID:? ([A-Z0-9]{8,12})/i);
  var amount = num(/\bTk ([\d,]+(?:\.\d{1,2})?)/i), after = num(/Balance:? Tk ([\d,]+(?:\.\d{1,2})?)/i), fee = num(/Fee Tk ([\d,]+(?:\.\d{1,2})?)/i) || 0;
  if (!id || amount === null || after === null) return null;
  var moneyIn = /^(Cash In|You have received)/i.test(t);
  return { trxId: id[1].toUpperCase(), before: moneyIn ? after - amount + fee : after + amount + fee, after: after };
}

/**
 * Marks the moves that join up with a balance we already trust.
 * moves: [{before, after, state}], state 'OK' or 'Check'. Changes state in place, returns the moves that became OK.
 * SMS can arrive in the wrong order, so a move may join on either side.
 */
function joinBalances(moves) {
  var became = [], again = true;
  while (again) {
    again = false;
    moves.forEach(function (m) {
      if (m.state === 'OK' || !m.before || !m.after) return;
      var joins = moves.some(function (o) { return o.state === 'OK' && (o.after === m.before || (o.before && o.before === m.after)); });
      if (joins) { m.state = 'OK'; became.push(m); again = true; }
    });
  }
  return became;
}

/**
 * Checks a registration before it is saved. Returns a list of problems (empty = fine).
 * r: {pass, name, email, phone, institution, className, category, segments[], teamCode,
 *     parentName, parentPhone, wallet, trxId, sender, consent}
 */
/** What each pass includes. There is no segment choice: the pass decides. */
function passIncludes(pass) {
  if (pass === 'team') return 'All segments in the category (solo and team)';
  if (pass === 'online') return 'All online segments in the category';
  return 'All solo segments in the category';
}

/** Common slips in the part after the @. A pass sent there is lost without any error. */
var EMAIL_TYPOS = {
  'gmial.com': 'gmail.com', 'gmai.com': 'gmail.com', 'gmal.com': 'gmail.com', 'gmil.com': 'gmail.com', 'gamil.com': 'gmail.com',
  'gnail.com': 'gmail.com', 'gmaill.com': 'gmail.com', 'gmail.co': 'gmail.com', 'gmail.con': 'gmail.com', 'gmail.cm': 'gmail.com',
  'gmail.om': 'gmail.com', 'yaho.com': 'yahoo.com', 'yahoo.con': 'yahoo.com', 'hotmial.com': 'hotmail.com', 'hotmail.con': 'hotmail.com',
  'outlok.com': 'outlook.com', 'outlook.con': 'outlook.com',
};
function emailTypo(email) {
  var parts = String(email || '').trim().toLowerCase().split('@');
  var fix = EMAIL_TYPOS.hasOwnProperty(parts[1]) ? EMAIL_TYPOS[parts[1]] : '';
  return fix ? parts[0] + '@' + fix : '';
}

function validateRegistration(r) {
  var errors = [];
  if (LOGIC.PASSES.indexOf(r.pass) < 0) errors.push('Choose a pass.');
  if (!String(r.name || '').trim()) errors.push('Enter your full name.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(r.email || '').trim())) errors.push('Enter a valid email address.');
  else if (emailTypo(r.email)) errors.push('Check your email address. Did you mean ' + emailTypo(r.email) + '?');
  if (!normPhone(r.phone)) errors.push('Enter a Bangladeshi mobile number, like 01712345678.');
  if (!String(r.institution || '').trim()) errors.push('Enter your school or college.');
  if (LOGIC.CATEGORIES.indexOf(r.category) < 0) errors.push('Choose your category.');
  if (r.pass !== 'online') {
    if (['bKash', 'Nagad'].indexOf(r.wallet) < 0) errors.push('Choose how you paid.');
    if (!LOGIC.TRX_RE.test(normTrx(r.trxId))) errors.push('Enter the TrxID from your payment SMS (8 to 12 letters and numbers).');
    if (!normPhone(r.sender)) errors.push('Enter the number you paid from.');
  }
  if (r.teamCode && !/^[A-Z0-9]{6}$/.test(String(r.teamCode).toUpperCase())) errors.push('A team code has 6 letters and numbers.');
  return errors;
}

/**
 * Decides what to do with every registration that is still waiting for its payment.
 *
 * regs:  [{id, status, pass, trxId, sender, teamCode, createdMs}]
 *        status: 'Waiting' | 'Verified' | 'Needs review' | 'Cancelled'
 * pays:  [{trxId, amount, from, kind}]   (one row per SMS; a repeated SMS for the same TrxID is ignored)
 * prices: {solo: 200, team: 300, online: 0}
 * nowMs: current time in milliseconds
 *
 * Returns {verify: [{id, trxId}], review: [{id, reason}]}. Nothing is changed here.
 *
 * Rules:
 *  - Online-only (free) registrations are verified straight away.
 *  - A paid registration is verified when its TrxID is in the payments, the amount is the
 *    price of its pass, and no other registration has used that TrxID.
 *  - A team payment of 2 or 3 times the team price covers that many teammates who all
 *    gave the same team code and the same TrxID.
 *  - On a "received" (Send Money) SMS the number it came from must match the number the person
 *    typed. On a Cash In the number is the agent's shop, so it is not checked.
 *  - Wrong amount, a TrxID already used, or a different sender go to review straight away.
 *  - No payment found 24 hours after registering goes to review.
 *  - A payment whose bKash balance does not add up waits 15 minutes (an SMS may be late), then goes to review.
 */
function decide(regs, pays, prices, nowMs) {
  var verify = [], review = [];
  var payBy = {};
  pays.forEach(function (p) {
    var k = normTrx(p.trxId);
    if (k && !payBy[k]) payBy[k] = p;
  });
  // Who already holds each TrxID (verified earlier, or verified in this run).
  var holders = {};
  regs.forEach(function (r) {
    if (r.status === 'Verified') {
      var k = normTrx(r.trxId);
      if (k) (holders[k] = holders[k] || []).push(r);
    }
  });
  var waiting = regs.filter(function (r) { return r.status === 'Waiting'; })
    .sort(function (a, b) { return a.createdMs - b.createdMs; });

  waiting.forEach(function (r) {
    if (r.pass === 'online') { verify.push({ id: r.id, trxId: '' }); return; }
    var k = normTrx(r.trxId);
    var p = payBy[k];
    if (!p) {
      if (nowMs - r.createdMs > LOGIC.NO_PAYMENT_HOURS * 3600 * 1000) {
        review.push({ id: r.id, reason: 'No payment with this TrxID after 24 hours' });
      }
      return;
    }
    if (p.hold) {
      if (nowMs - p.receivedMs > LOGIC.HOLD_MINUTES * 60 * 1000) review.push({ id: r.id, reason: BALANCE_REASON });
      return;
    }
    var price = prices[r.pass];
    var held = holders[k] || [];
    var ok = false, reason = '';

    if (p.amount === price && held.length === 0) {
      ok = true;
    } else if (r.pass === 'team' && price > 0 && p.amount % price === 0 &&
               p.amount / price >= 2 && p.amount / price <= LOGIC.MAX_TEAM) {
      var seats = p.amount / price;
      var sameTeam = held.every(function (h) {
        return h.pass === 'team' && h.teamCode && h.teamCode === r.teamCode;
      });
      // Someone in the team must give the number that paid, so a stranger who only saw the TrxID can't claim it.
      var payerKnown = p.kind !== 'received' || held.length > 0 || regs.some(function (x) {
        return normTrx(x.trxId) === k && x.teamCode === r.teamCode && x.status !== 'Cancelled' && normPhone(x.sender) === normPhone(p.from);
      });
      if (r.teamCode && sameTeam && !payerKnown) {
        if (nowMs - r.createdMs > LOGIC.NO_PAYMENT_HOURS * 3600 * 1000) review.push({ id: r.id, reason: 'Nobody in this team gave the number that paid (' + p.from + ')' });
        return; // the teammate who paid may still be filling in the form
      }
      if (!r.teamCode) reason = 'A shared team payment needs the team code';
      else if (!sameTeam) reason = 'TrxID already used by someone outside this team';
      else if (held.length >= seats) reason = 'This payment already covers ' + seats + ' teammates';
      else ok = true;
    } else if (held.length > 0) {
      reason = 'TrxID already used by another registration';
    } else {
      reason = 'Paid ' + p.amount + ' Tk, expected ' + price + ' Tk';
    }

    // Send Money: the number must match. Only for the person who paid alone (a shared team payment came from one teammate).
    if (ok && p.kind === 'received' && p.amount === price && normPhone(p.from) !== normPhone(r.sender)) {
      ok = false;
      reason = 'Number in the SMS (' + p.from + ') is not the number given';
    }

    if (ok) {
      verify.push({ id: r.id, trxId: k });
      (holders[k] = holders[k] || []).push({ pass: r.pass, teamCode: r.teamCode, status: 'Verified' });
    } else {
      review.push({ id: r.id, reason: reason });
    }
  });
  return { verify: verify, review: review };
}

if (typeof module !== 'undefined') {
  module.exports = { LOGIC: LOGIC, passIncludes: passIncludes, normPhone: normPhone, normTrx: normTrx, parseBkashSms: parseBkashSms, readMove: readMove, joinBalances: joinBalances, BALANCE_REASON: BALANCE_REASON, validateRegistration: validateRegistration, decide: decide };
}


/**
 * Makes the pass QR code inside the script, so no outside service is needed (and none can be down).
 * Only what a pass needs: QR version 1, error correction M, up to 20 capital letters and digits.
 */

/** 21 x 21 grid of 0/1 for a short code of A-Z and 0-9. */
function qrMatrix(text) {
  var AN = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
  if (!/^[0-9A-Z]{1,20}$/.test(text)) throw new Error('QR text must be 1 to 20 capital letters and digits');
  var bits = '0010' + bin(text.length, 9), i, j;
  for (i = 0; i + 1 < text.length; i += 2) bits += bin(AN.indexOf(text[i]) * 45 + AN.indexOf(text[i + 1]), 11);
  if (i < text.length) bits += bin(AN.indexOf(text[i]), 6);
  bits += '0000'.slice(0, 128 - bits.length);
  while (bits.length % 8) bits += '0';
  var data = [];
  for (i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8), 2));
  for (i = 0; data.length < 16; i++) data.push(i % 2 ? 0x11 : 0xEC);

  // Error correction: 10 Reed-Solomon bytes over GF(256).
  var mul = function (a, b) { var r = 0; while (b) { if (b & 1) r ^= a; a <<= 1; if (a & 256) a ^= 0x11D; b >>= 1; } return r; };
  var gen = [1], root = 1;
  for (i = 0; i < 10; i++) {
    var next = gen.concat([0]);
    for (j = 0; j < gen.length; j++) next[j + 1] ^= mul(gen[j], root);
    gen = next; root = mul(root, 2);
  }
  var rem = data.concat([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  for (i = 0; i < 16; i++) { var f = rem[i]; for (j = 0; j < 11; j++) rem[i + j] ^= mul(gen[j], f); }
  var stream = data.concat(rem.slice(16)).map(function (b) { return bin(b, 8); }).join('');

  var N = 21, m = [], r, c;
  for (r = 0; r < N; r++) { m.push([]); for (c = 0; c < N; c++) m[r].push(-1); }
  [[0, 0], [0, 14], [14, 0]].forEach(function (p) { // the three corner squares with their white border
    for (r = -1; r <= 7; r++) for (c = -1; c <= 7; c++) {
      var y = p[0] + r, x = p[1] + c;
      if (y < 0 || x < 0 || y >= N || x >= N) continue;
      var d = Math.max(Math.abs(r - 3), Math.abs(c - 3));
      m[y][x] = d === 2 || d === 4 ? 0 : 1;
    }
  });
  for (i = 8; i < 13; i++) m[6][i] = m[i][6] = i % 2 ? 0 : 1;
  m[13][8] = 1;
  var fmt = '101010000010010'; // level M, mask 0
  for (i = 0; i < 15; i++) {
    var b = Number(fmt[i]);
    if (i < 6) m[8][i] = b; else if (i === 6) m[8][7] = b; else if (i === 7) m[8][8] = b; else if (i === 8) m[7][8] = b; else m[14 - i][8] = b;
    if (i < 7) m[20 - i][8] = b; else m[8][6 + i] = b;
  }
  var k = 0, up = true;
  for (c = 20; c > 0; c -= 2) {
    if (c === 6) c = 5;
    for (i = 0; i < N; i++) {
      r = up ? 20 - i : i;
      for (j = 0; j < 2; j++) if (m[r][c - j] === -1) m[r][c - j] = Number(stream[k++] || 0) ^ ((r + c - j) % 2 === 0 ? 1 : 0);
    }
    up = !up;
  }
  return m;

  function bin(n, len) { var s = n.toString(2); while (s.length < len) s = '0' + s; return s; }
}

/** The bytes of a black and white PNG, 0 to 255 each. */
function qrPngBytes(text) {
  var m = qrMatrix(text), SCALE = 14, QUIET = 4, W = (21 + 2 * QUIET) * SCALE, raw = [], r, c;
  for (r = 0; r < W; r++) {
    raw.push(0);
    for (c = 0; c < W; c += 8) {
      var byte = 0;
      for (var b = 0; b < 8; b++) {
        var y = Math.floor(r / SCALE) - QUIET, x = Math.floor((c + b) / SCALE) - QUIET;
        var dark = y >= 0 && x >= 0 && y < 21 && x < 21 && m[y][x] === 1;
        byte = (byte << 1) | (dark ? 0 : 1);
      }
      raw.push(byte);
    }
  }
  var be = function (n) { return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]; };
  var a1 = 1, a2 = 0;
  raw.forEach(function (v) { a1 = (a1 + v) % 65521; a2 = (a2 + a1) % 65521; });
  var len = raw.length; // under 65,535, so one uncompressed block is enough
  var z = [0x78, 0x01, 1, len & 255, len >> 8, ~len & 255, (~len >> 8) & 255].concat(raw, be(((a2 << 16) | a1) >>> 0));
  var chunk = function (type, body) {
    var t = type.split('').map(function (ch) { return ch.charCodeAt(0); }).concat(body), crc = -1;
    t.forEach(function (v) { crc ^= v; for (var i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xEDB88320 : 0); });
    return be(body.length).concat(t, be(~crc >>> 0));
  };
  return [137, 80, 78, 71, 13, 10, 26, 10].concat(chunk('IHDR', be(W).concat(be(W), [1, 0, 0, 0, 0])), chunk('IDAT', z), chunk('IEND', []));
}
