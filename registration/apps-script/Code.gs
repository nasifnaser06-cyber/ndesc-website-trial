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
var SKIP_ZERO_BALANCE = false;

var DEFAULT_SETTINGS = [
  ['Registration open', 'FALSE', 'TRUE or FALSE. This is the real on/off switch: FALSE refuses every registration.'],
  ['Solo price', '200', 'Tk'],
  ['Team price', '300', 'Tk per person'],
  ['bKash number', '', 'The club number people send money to'],
  ['Nagad number', '', 'Leave blank if Nagad is not used'],
  ['SMS key', '', 'Secret. Made by setup(). The phone forwarder must send it.'],
  ['Alert email', '', 'Who hears about an SMS with a TrxID that could not be read'],
  ['Email from name', 'NESS X Organizers', ''],
  ['Reply-to email', 'ndesc.organizers.2027@gmail.com', ''],
  ['Website', 'https://ndesc.com/ness/', ''],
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
    var left = MailApp.getRemainingDailyQuota();
    var s = settings(), keep = Number(s['Keep for paid passes'] || 30), notesMax = Number(s['Payment notes a day'] || 20);
    var props = PropertiesService.getScriptProperties();
    var today = Utilities.formatDate(new Date(), 'Asia/Dhaka', 'yyyy-MM-dd');
    var saved = String(props.getProperty('notes_today') || '').split('|');
    var notes = saved[0] === today ? Number(saved[1]) : 0, notesBefore = notes;
    var rank = function (x) { return x.r.pass === 'online' ? 2 : x.q.kind === 'pass' ? 0 : x.q.kind === 'again' ? 1 : 3; };
    readRegs().map(function (r) { return { r: r, q: queueItem(r, started) }; })
      .filter(function (x) { return x.q; })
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
    ['Emails left today (at 0, the queue waits for the reset)', MailApp.getRemainingDailyQuota()],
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
  if (MailApp.getRemainingDailyQuota() < (important ? 1 : 5)) return false; // keep the last few for passes
  var msg = { to: to, subject: subject, htmlBody: html, name: s['Email from name'] || 'NESS X Organizers', replyTo: s['Reply-to email'] || undefined };
  if (qr) {
    msg.inlineImages = { qr: qr };
    msg.attachments = [qr.copyBlob().setName('NESSX-pass-qr.png')];
  }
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
var FIRST_PARTICIPANT_NUMBER = 10000;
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
    .addItem('Send failed emails again', 'retryFailedEmails')
    .addItem('Send passes that were never emailed', 'queueMissingPasses')
    .addSeparator()
    .addItem('Type the bKash balance (spots fake payments)', 'setBalance')
    .addItem('The selected payment is real', 'acceptPayment')
    .addToUi();
}
