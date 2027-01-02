/**
 * The rules, with no Google services in them, so they can be tested on a computer (product/tests).
 *
 * Two jobs:
 *   parseBkashSms(text)  reads a bKash "money in" SMS
 *   decide(...)          says which waiting registrations to verify and which to send to review
 */

var BALANCE_REASON = 'The bKash balance does not add up. Look for this TrxID in the bKash app';

var NO_PAYMENT = 'No payment with this TrxID after 24 hours';
var NAGAD_REASON = 'Nagad: find this TrxID in the Nagad app, then approve the row by hand';

var LOGIC = {
  TRX_RE: /^[A-Z0-9]{8,12}$/,
  PHONE_RE: /^01[3-9]\d{8}$/,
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

/**
 * Checks a registration before it is saved. Returns a list of problems (empty = fine).
 * r: {name, email, phone, wallet, trxId, sender, teamCode}, pass: the chosen row of the Passes tab,
 * asked: the questions this pass gets, answers: {question: text}
 */
function validateRegistration(r, pass, asked, answers, nagadOn) {
  var errors = [];
  if (!pass) return ['Choose a pass.'];
  if (!r.name) errors.push('Enter your full name.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(r.email)) errors.push('Enter a valid email address.');
  else if (emailTypo(r.email)) errors.push('Check your email address. Did you mean ' + emailTypo(r.email) + '?');
  if (!r.phone) errors.push('Enter your mobile number, like 01712345678.');
  asked.forEach(function (q) {
    var v = answers[q.q] || '';
    if (!v) { if (q.required) errors.push(q.q + ': please answer this.'); return; }
    if (q.type === 'Choice' && q.choices.indexOf(v) < 0) errors.push(q.q + ': choose one from the list.');
    if (q.type === 'Number' && !/^-?\d+(\.\d+)?$/.test(v)) errors.push(q.q + ': enter a number.');
    if (q.type === 'Phone' && !normPhone(v)) errors.push(q.q + ': enter an 11-digit mobile number, like 01712345678.');
    if (q.type === 'Yes or no' && ['Yes', 'No'].indexOf(v) < 0) errors.push(q.q + ': choose Yes or No.');
  });
  if (pass.price > 0) {
    if (r.wallet !== 'bKash' && !(r.wallet === 'Nagad' && nagadOn)) errors.push('Choose how you paid.');
    if (!LOGIC.TRX_RE.test(r.trxId)) errors.push('Enter the TrxID from your payment SMS (8 to 12 letters and numbers).');
    if (!r.sender) errors.push('Enter the number you paid from.');
  }
  if (r.teamCode && !/^[A-Z0-9]{6}$/.test(r.teamCode)) errors.push('A team code has 6 letters and numbers.');
  return errors;
}

/**
 * Decides what to do with every registration that is still waiting for its payment.
 *
 * regs: [{id, status, pass, price, team, perTeam, wallet, trxId, sender, teamCode, createdMs, reviewReason}]
 *       price is what this person was asked to pay when they registered, so changing a price later is safe.
 * pays: [{trxId, amount, from, kind, hold, receivedMs}]
 * Returns {verify: [{id, trxId}], review: [{id, reason}]}. Nothing is changed here.
 *
 *  - Free: verified straight away.
 *  - Paid: verified when the TrxID is in the payments, the amount is right and nobody else has used it.
 *  - Teams: one payment can cover several teammates who gave the same team code and TrxID. With a price per person
 *    the amount says how many; with a price per team it covers the whole team.
 *  - Send Money: the number it came from must be the number the person gave (for a team, one of them).
 *  - Late payment: someone sent to review only because no payment came is matched when it does arrive.
 */
function decide(regs, pays, nowMs) {
  var verify = [], review = [], payBy = {}, holders = {};
  pays.forEach(function (p) { var k = normTrx(p.trxId); if (k && !payBy[k]) payBy[k] = p; });
  regs.forEach(function (r) {
    var k = normTrx(r.trxId);
    if (r.status === 'Verified' && k) (holders[k] = holders[k] || []).push(r);
  });
  var old = function (r) { return nowMs - r.createdMs > LOGIC.NO_PAYMENT_HOURS * 3600 * 1000; };
  var late = function (r) { return r.status === 'Needs review' && r.reviewReason === NO_PAYMENT; };

  regs.filter(function (r) { return r.status === 'Waiting' || late(r); })
    .sort(function (a, b) { return a.createdMs - b.createdMs; })
    .forEach(function (r) {
      var k = normTrx(r.trxId), p = payBy[k], no = function (reason) { review.push({ id: r.id, reason: reason }); };
      if (r.price === 0) { verify.push({ id: r.id, trxId: '' }); return; }
      if (!(r.price > 0)) return no('The Price cell of this row is empty');
      if (!p) {
        if (late(r)) return;
        if (r.wallet === 'Nagad') return no(NAGAD_REASON);
        if (old(r)) no(NO_PAYMENT);
        return;
      }
      if (p.hold) { if (!late(r) && nowMs - p.receivedMs > LOGIC.HOLD_MINUTES * 60 * 1000) no(BALANCE_REASON); return; }

      var held = holders[k] || [], team = r.team || 1;
      var seats = r.perTeam ? (p.amount === r.price ? team : 0) : p.amount % r.price === 0 ? p.amount / r.price : 0;
      if (seats === 0 || seats > team) return no('Paid ' + p.amount + ' Tk, expected ' + r.price + ' Tk');
      if (seats === 1) {
        if (held.length) return no('TrxID already used by another registration');
        if (p.kind === 'received' && normPhone(p.from) !== normPhone(r.sender)) return no('Number in the SMS (' + p.from + ') is not the number given');
      } else {
        if (!r.teamCode) return no('A shared team payment needs the team code');
        if (!held.every(function (h) { return h.teamCode === r.teamCode && h.pass === r.pass; })) return no('TrxID already used by someone outside this team');
        if (held.length >= seats) return no('This payment already covers ' + seats + ' teammates');
        // Someone in the team must give the number that paid, so a stranger who only saw the TrxID can't claim it.
        var known = p.kind !== 'received' || held.length > 0 || regs.some(function (x) {
          return normTrx(x.trxId) === k && x.teamCode === r.teamCode && x.status !== 'Cancelled' && normPhone(x.sender) === normPhone(p.from);
        });
        if (!known) { if (old(r)) no('Nobody in this team gave the number that paid (' + p.from + ')'); return; }
      }
      verify.push({ id: r.id, trxId: k });
      (holders[k] = held).push(r);
    });
  return { verify: verify, review: review };
}
