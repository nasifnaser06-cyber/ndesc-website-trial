/** Event registration. Paste this whole file into Extensions > Apps Script, save, then run setup. Made by product/build.sh: edit product/script instead. */

/**
 * Everything that differs from one event to the next. An organiser fills in three tabs and never opens this code:
 *   Event      name, organiser, dates, venue, colour, numbers, switches
 *   Passes     what people can buy, or get free
 *   Questions  what the form asks, besides name, mobile and email
 */

var PAGE = 'https://nasifnaser06-cyber.github.io/ndesc-website-trial/r/';
var TZ = 'Asia/Dhaka'; // bKash writes its times in Dhaka time

var EVENT_ROWS = [
  ['Registration open', 'FALSE', 'TRUE or FALSE. FALSE refuses every registration.'],
  ['Test mode', 'TRUE', 'TRUE while you try things out: free pretend payments work and everything says TEST. Turn it FALSE before real people register.'],
  ['Event name', '', 'For example: Inter-School Robotics Cup 2027'],
  ['Tagline', '', 'Optional. One short line under the name.'],
  ['Organiser', '', 'Your club or organisation. Emails come from this name.'],
  ['Dates', '', 'As people should read it. For example: 12 and 13 March 2027, 9 am to 5 pm'],
  ['Venue', '', 'Place and area'],
  ['On the day', 'Show this QR code at the registration desk.', 'What people should do or bring. One instruction on each line (Ctrl+Enter makes a new line).'],
  ['ID prefix', '', '2 to 8 letters or numbers. ROBO makes IDs like ROBO-10001.'],
  ['Main colour', '#1F4E5F', 'Your colour as a code, like #1F4E5F'],
  ['Logo link', '', 'Optional. A public https link that opens only the picture.'],
  ['bKash number', '', 'The personal number people send money to. Needed if any pass has a price.'],
  ['Nagad number', '', 'Optional. Nagad payments are not read automatically: you approve each one by hand.'],
  ['Reply-to email', '', 'Where answers to the emails go'],
  ['Event website', '', 'Optional'],
  ['Web app link', '', 'The address ending in /exec that you get after Deploy'],
];
var PASS_COLS = ['Pass', 'What it includes', 'Price (Tk)', 'Price is for', 'People per team', 'Places', 'Last day', 'Show'];
var PASS_EXAMPLE = ['General entry', 'Entry for one person', '100', 'Person', '1', '', '', 'TRUE'];
var Q_COLS = ['Question', 'Type', 'Choices', 'Required', 'Only for pass', 'Show on pass', 'Help text'];
var Q_EXAMPLE = ['Institution', 'Text', '', 'TRUE', '', 'TRUE', ''];
var Q_TYPES = ['Text', 'Long text', 'Choice', 'Number', 'Phone', 'Yes or no'];
var SETTING_ROWS = [
  ['SMS key', '', 'Secret. Made by setup. Only the payment phone app needs it.'],
  ['Alert email', '', 'Who hears about a payment SMS that could not be read'],
  ['Keep for paid passes', '30', 'Emails a day kept for first-time paid passes'],
  ['Payment notes a day', '20', 'Most "checking your payment" emails in one day, so fake forms cannot use up the allowance'],
  ['Free passes per mobile', '3', 'Most free registrations from one mobile number'],
  ['Registrations per 10 minutes', '200', 'Stops a script from filling the sheet'],
];

function yes(v) { return /^(true|yes|y|1)$/i.test(String(v).trim()); }
function asciiDigits(s) {
  return String(s == null ? '' : s).replace(/[\u09E6-\u09EF]/g, function (c) { return String(c.charCodeAt(0) - 0x09E6); });
}
/** '200', '1,000 Tk', '২০০' -> number. Anything else, blank included -> null, so a forgotten price is never read as free. */
function readNumber(v) {
  var t = asciiDigits(v).replace(/,|৳|tk\.?|\s/gi, '');
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : null;
}
/** Names listed in one cell: one per line, or separated by commas. */
function readList(v) {
  var t = String(v == null ? '' : v);
  return t.split(/\n/.test(t) ? /\n/ : /,/).map(function (x) { return x.trim(); }).filter(String);
}
/** A date cell or '2027-03-10' -> '2027-03-10'. Blank -> ''. Anything else -> null. */
function readDay(v) {
  if (v === '' || v == null) return '';
  if (Object.prototype.toString.call(v) === '[object Date]') return Utilities.formatDate(v, TZ, 'yyyy-MM-dd');
  var t = asciiDigits(v).trim(), m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!m) { m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); if (m) m = [0, m[3], m[2], m[1]]; }
  if (!m || Number(m[2]) > 12 || Number(m[3]) > 31) return null;
  return m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
}

/** Turns the four tabs into one object. Each argument is that tab's values, heading row included. */
function buildConfig(eventVals, passVals, qVals, settingVals) {
  var text = function (x) { return Object.prototype.toString.call(x) === '[object Date]' ? Utilities.formatDate(x, TZ, 'd MMMM yyyy') : String(x == null ? '' : x).trim(); };
  var pairs = function (vals) { var o = {}; vals.slice(1).forEach(function (v) { if (v[0]) o[String(v[0]).trim()] = text(v[1]); }); return o; };
  var table = function (vals) {
    var head = (vals[0] || []).map(function (h) { return String(h).trim(); });
    return vals.slice(1).map(function (v) { var o = {}; head.forEach(function (h, i) { o[h] = v[i] == null ? '' : v[i]; }); return o; })
      .filter(function (o) { return String(o[head[0]]).trim(); });
  };
  var e = pairs(eventVals);
  return {
    open: yes(e['Registration open']), test: yes(e['Test mode']),
    name: e['Event name'] || '', tagline: e['Tagline'] || '', organiser: e['Organiser'] || '', dates: e['Dates'] || '', venue: e['Venue'] || '',
    onTheDay: String(e['On the day'] || '').split('\n').map(function (x) { return x.trim(); }).filter(String),
    prefix: String(e['ID prefix'] || '').toUpperCase(), colour: e['Main colour'] || '#1F4E5F', logo: e['Logo link'] || '',
    bkash: normPhone(asciiDigits(e['bKash number'])), nagad: normPhone(asciiDigits(e['Nagad number'])), nagadTyped: e['Nagad number'] || '',
    replyTo: e['Reply-to email'] || '', website: e['Event website'] || '', webApp: e['Web app link'] || '',
    passes: table(passVals).map(function (p) {
      var team = String(p['People per team']).trim() === '' ? 1 : readNumber(p['People per team']);
      return {
        name: String(p['Pass']).trim(), includes: String(p['What it includes'] || '').trim(), price: readNumber(p['Price (Tk)']),
        perTeam: /^team$/i.test(String(p['Price is for']).trim()), priceFor: String(p['Price is for']).trim(), team: team,
        places: String(p['Places']).trim() === '' ? 0 : readNumber(p['Places']), lastDay: readDay(p['Last day']),
        show: String(p['Show']).trim() === '' || yes(p['Show']),
      };
    }),
    questions: table(qVals).map(function (q) {
      var type = Q_TYPES.filter(function (t) { return t.toLowerCase() === String(q['Type']).trim().toLowerCase(); })[0] || '';
      return { q: String(q['Question']).trim(), type: type, choices: readList(q['Choices']), required: yes(q['Required']),
        passes: readList(q['Only for pass']), onPass: yes(q['Show on pass']), help: String(q['Help text'] || '').trim() };
    }),
    settings: pairs(settingVals),
  };
}

/** What an organiser still has to fix, in words they can act on. Registration stays shut until this is empty. */
function configProblems(c, fixedCols) {
  var out = [], seen = {};
  var need = function (v, label) { if (!v) out.push('Event tab: fill in "' + label + '".'); };
  need(c.name, 'Event name'); need(c.organiser, 'Organiser'); need(c.dates, 'Dates'); need(c.venue, 'Venue');
  if (!/^[A-Z0-9]{2,8}$/.test(c.prefix)) out.push('Event tab: "ID prefix" needs 2 to 8 letters or numbers, like ROBO.');
  if (!/^#[0-9a-f]{6}$/i.test(c.colour)) out.push('Event tab: "Main colour" needs a code like #1F4E5F.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.replyTo)) out.push('Event tab: "Reply-to email" needs an email address.');
  if (c.logo && !/^https:\/\/[^\s"'<>]+$/.test(c.logo)) out.push('Event tab: "Logo link" must start with https://');
  if (/drive\.google\.com|docs\.google\.com/.test(c.logo)) out.push('Event tab: a Google Drive link does not work as "Logo link". Use a link that opens only the picture.');
  if (c.website && !/^https?:\/\/[^\s"'<>]+$/.test(c.website)) out.push('Event tab: "Event website" must start with https://');
  if (c.nagadTyped && !c.nagad) out.push('Event tab: "Nagad number" is not an 11-digit mobile number.');

  var shown = c.passes.filter(function (p) { return p.show; });
  if (!shown.length) out.push('Passes tab: add at least one pass with Show set to TRUE.');
  c.passes.forEach(function (p) {
    var at = 'Passes tab, "' + p.name + '": ';
    if (seen[p.name.toLowerCase()]) out.push(at + 'this name is used twice.');
    seen[p.name.toLowerCase()] = true;
    if (/,/.test(p.name)) out.push(at + 'leave commas out of the name.');
    if (p.price === null) out.push(at + 'type the price as a number. Type 0 if it is free.');
    if (p.team === null || p.team < 1 || p.team > 30 || p.team % 1) out.push(at + '"People per team" must be 1 to 30.');
    if (p.places === null || p.places % 1) out.push(at + '"Places" must be a whole number, or blank for no limit.');
    if (p.lastDay === null) out.push(at + '"Last day" must be a date like 2027-03-10, or blank.');
    if (p.priceFor && !/^(person|team)$/i.test(p.priceFor)) out.push(at + '"Price is for" must be Person or Team.');
    if (p.perTeam && p.team === 1) out.push(at + 'the price is for a team, so "People per team" must be 2 or more.');
  });
  if (shown.some(function (p) { return p.price > 0; }) && !c.bkash) out.push('Event tab: "bKash number" needs the 11-digit number people pay to.');

  seen = {};
  (fixedCols || []).forEach(function (x) { seen[x.toLowerCase()] = 'column'; });
  if (c.questions.length > 20) out.push('Questions tab: at most 20 questions.');
  c.questions.forEach(function (q) {
    var at = 'Questions tab, "' + q.q + '": ', had = seen[q.q.toLowerCase()];
    if (had) out.push(at + (had === 'column' ? 'the form already asks this or the sheet uses this name. Use other words.' : 'this question is there twice.'));
    seen[q.q.toLowerCase()] = 'question';
    if (q.q.length > 120) out.push(at + 'keep a question under 120 letters. Use Help text for the rest.');
    if (!q.type) out.push(at + 'choose a Type: ' + Q_TYPES.join(', ') + '.');
    if (q.type === 'Choice' && q.choices.length < 2) out.push(at + 'type at least 2 choices, separated by commas.');
    q.passes.forEach(function (n) { if (!c.passes.some(function (p) { return p.name === n; })) out.push(at + 'there is no pass called "' + n + '".'); });
  });
  return out;
}

/** White or near-black, whichever reads better on this colour. */
function inkOn(hex) {
  var l = [1, 3, 5].map(function (i) { var v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
  var lum = 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2];
  return 1.05 / (lum + 0.05) >= (lum + 0.05) / 0.0565 ? '#FFFFFF' : '#14171A';
}

/**
 * Event registration: the Google Sheet side. One copy per event, in Extensions > Apps Script of that event's sheet.
 * Deployed as a web app ("Execute as: Me", "Who has access: Anyone"). Event details live in the sheet (see Config.gs).
 *
 *   GET                                            the event, its passes and its questions, for the website
 *   {"action":"register", ...}                     from the form
 *   {"action":"status", "phone":..., "trxId":...}  from "Find my pass"
 *   {"action":"sms", "key":..., "text":...}        from the payment phone
 *
 * First time: run setup() once from the editor.
 */

var SHEETS = {
  EVENT: 'Event', PASSES: 'Passes', QS: 'Questions', HEALTH: 'Health check', REG: 'Registrations', REVIEW: 'Needs review',
  PAY: 'Payments', UNREAD: 'Unread SMS', BAL: 'Balance log', SETTINGS: 'Settings',
};
var CONFIG_TABS = [SHEETS.EVENT, SHEETS.PASSES, SHEETS.QS, SHEETS.SETTINGS];
/** Every question in the Questions tab adds its own column after these. Columns are found by heading, so they may be moved. */
var REG_COLS = ['Reg ID', 'Submitted', 'Status', 'Pass', 'Price', 'Name', 'Email', 'Mobile', 'Team code', 'Wallet', 'TrxID', 'Paid from',
  'Participant ID', 'Check code', 'Pass email', 'Review reason', 'Organiser notes'];
var PAY_COLS = ['Received', 'Wallet', 'Kind', 'Amount', 'From', 'TrxID', 'SMS time', 'Used by', 'Balance check'];
var BAL_COLS = ['Received', 'TrxID', 'Before (code)', 'After (code)', 'State'];
var TEST_WALLET = 'TEST'; // marks a pretend payment in the Payments tab

// ---------------------------------------------------------------- the event, as the organiser typed it

var CONFIG = null, HEADS = null; // kept for one run only

function config() {
  if (CONFIG) return CONFIG;
  var cache = CacheService.getScriptCache(), hit = cache.get('config');
  if (hit) return (CONFIG = JSON.parse(hit));
  var v = CONFIG_TABS.map(function (n) { return sheet(n).getDataRange().getValues(); });
  CONFIG = buildConfig(v[0], v[1], v[2], v[3]);
  CONFIG.problems = configProblems(CONFIG, REG_COLS);
  var gone = REG_COLS.filter(function (c) { return !heads()[c]; });
  CONFIG.broken = gone.length > 0;
  gone.forEach(function (c) { CONFIG.problems.push('Registrations tab: the heading "' + c + '" is missing. Put it back exactly.'); });
  cache.put('config', JSON.stringify(CONFIG), 60);
  return CONFIG;
}
function settings() { return config().settings; }
function forget() { CONFIG = null; HEADS = null; CacheService.getScriptCache().remove('config'); }
function passCalled(name) { return config().passes.filter(function (p) { return p.name === name; })[0]; }
function questionsFor(passName) { return config().questions.filter(function (q) { return !q.passes.length || q.passes.indexOf(passName) >= 0; }); }

/** An edit in one of the event tabs counts straight away. */
function onEdit(e) {
  if (e && e.range && CONFIG_TABS.indexOf(e.range.getSheet().getName()) >= 0) CacheService.getScriptCache().remove('config');
}

// ---------------------------------------------------------------- web app

function doPost(e) {
  CONFIG = null; HEADS = null;
  var body = {};
  try { body = JSON.parse((e && e.postData && e.postData.contents) || '{}') || {}; } catch (err) { body = {}; }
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

/** Everything the website needs to draw the page. Nothing secret, and no organiser's to-do list. */
function doGet() {
  CONFIG = null; HEADS = null;
  var c = config(), full = c.broken ? {} : taken();
  return json({
    ok: true, open: c.open && !c.problems.length, ready: !c.problems.length, test: c.test,
    event: { name: c.name, tagline: c.tagline, organiser: c.organiser, dates: c.dates, venue: c.venue, onTheDay: c.onTheDay,
      colour: /^#[0-9a-f]{6}$/i.test(c.colour) ? c.colour : '#1F4E5F', logo: /^https:\/\//.test(c.logo) ? c.logo : '', website: /^https?:\/\//.test(c.website) ? c.website : '', email: c.replyTo },
    bkash: c.bkash, nagad: c.nagad,
    passes: c.passes.filter(function (p) { return p.show; }).map(function (p) {
      return { name: p.name, includes: p.includes, price: p.price, perTeam: p.perTeam, team: p.team, lastDay: p.lastDay, shut: passShut(p, full) };
    }),
    questions: c.questions,
  });
}

/** Why nobody can take this pass now: 'full', 'ended' or ''. */
function passShut(p, full) {
  if (p.places > 0 && (full[p.name] || 0) >= p.places) return 'full';
  if (p.lastDay && Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd') > p.lastDay) return 'ended';
  return '';
}
/** Places used for each pass: people, or whole teams when the pass is for teams. Someone who never paid does not keep a place. */
function taken(rows) {
  var n = {}, teams = {};
  if (!rows && !config().passes.some(function (p) { return p.places > 0; })) return n;
  (rows || readRegs()).forEach(function (r) {
    if (r.status !== 'Verified' && r.status !== 'Waiting' && !(r.status === 'Needs review' && r.reviewReason !== NO_PAYMENT)) return;
    if (r.team > 1 && r.teamCode) { if (teams[r.teamCode]) return; teams[r.teamCode] = true; }
    n[r.pass] = (n[r.pass] || 0) + 1;
  });
  return n;
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// ---------------------------------------------------------------- register

function handleRegister(b) {
  var c = config();
  if (!c.open || c.problems.length) return { ok: false, error: 'Registration is closed.' };
  // A hidden form field people never see: only bots fill it in.
  if (String(b.hp_field || '').trim()) return { ok: false, error: 'Something went wrong. Please try again.' };

  var pass = c.passes.filter(function (p) { return p.show && p.name === String(b.pass || ''); })[0];
  var free = pass && pass.price === 0;
  var r = {
    name: clean(b.name, 80), email: clean(b.email, 120).toLowerCase(), phone: normPhone(asciiDigits(b.phone)),
    teamCode: pass && pass.team > 1 ? normTrx(b.teamCode).slice(0, 6) : '',
    wallet: free ? '' : String(b.wallet || ''), trxId: free ? '' : normTrx(asciiDigits(b.trxId)), sender: free ? '' : normPhone(asciiDigits(b.sender)),
  };
  var asked = pass ? questionsFor(pass.name) : [], given = b.answers && typeof b.answers === 'object' ? b.answers : {}, answers = {};
  asked.forEach(function (q) {
    var v = clean(given[q.q], q.type === 'Long text' ? 1000 : 200);
    if (q.type === 'Number') v = asciiDigits(v).replace(/,/g, '');
    answers[q.q] = q.type === 'Phone' ? normPhone(asciiDigits(v)) || v : v;
  });
  var errors = validateRegistration(r, pass, asked, answers, !!c.nagad);
  if (errors.length) return { ok: false, errors: errors };

  // Flood guard, so a script can't fill the sheet or use up the emails that real passes need.
  var cache = CacheService.getScriptCache(), recent = Number(cache.get('reg-recent') || 0);
  if (recent >= Number(c.settings['Registrations per 10 minutes'] || 200)) return { ok: false, error: 'A lot of people are registering right now. Please try again in a few minutes.' };
  cache.put('reg-recent', String(recent + 1), 600);

  var id, price = pass.price, newTeam = false, lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    addQuestionColumns();
    var rows = readRegs();
    // Same person sending the same form twice: answer with the first one. The name must match too,
    // because teammates or siblings often share one phone number.
    var dup = rows.filter(function (x) {
      return x.status !== 'Cancelled' && x.phone === r.phone && x.pass === pass.name && sameName(x.name, r.name) &&
        (free ? x.email === r.email : x.trxId === r.trxId);
    })[0];
    if (dup) return { ok: true, regId: dup.id, status: dup.status, teamCode: dup.teamCode, duplicate: true };

    var most = Number(c.settings['Free passes per mobile'] || 3);
    if (free && rows.filter(function (x) { return x.phone === r.phone && x.price === 0 && x.status !== 'Cancelled'; }).length >= most) {
      return { ok: false, error: 'This mobile number already has ' + most + ' free registrations. Email us if you need another.' };
    }
    var shut = passShut(pass, taken(rows));
    if (pass.team > 1) {
      if (r.teamCode) {
        var members = rows.filter(function (x) { return x.teamCode === r.teamCode && x.pass === pass.name && x.status !== 'Cancelled'; });
        if (!members.length) return { ok: false, errors: ['We could not find that team code for this pass. Check it with your teammate, or leave it blank to start a new team.'] };
        if (members.length >= pass.team) return { ok: false, errors: ['That team already has ' + pass.team + ' members.'] };
        price = members[0].price; // the whole team pays what the first one was asked
        shut = ''; // this team already has its place
      } else {
        r.teamCode = newCode(6, rows.map(function (x) { return x.teamCode; }));
        newTeam = true;
      }
    }
    if (shut) return { ok: false, error: shut === 'full' ? 'Sorry, ' + pass.name + ' is full.' + (free ? '' : ' If you have already paid, please contact the organisers.') : 'Registration for ' + pass.name + ' has ended.' };

    id = 'R' + Utilities.formatDate(new Date(), TZ, 'yyMMdd') + '-' + newCode(5, rows.map(function (x) { return x.id; }));
    var cells = { 'Reg ID': id, 'Submitted': new Date(), 'Status': 'Waiting', 'Pass': pass.name, 'Price': price, 'Name': plain(r.name), 'Email': plain(r.email),
      'Mobile': plain(r.phone), 'Team code': plain(r.teamCode), 'Wallet': r.wallet, 'TrxID': plain(r.trxId), 'Paid from': plain(r.sender) };
    asked.forEach(function (q) { cells[q.q] = plain(answers[q.q]); });
    sheet(SHEETS.REG).appendRow(rowFrom(cells));
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  runMatcher(); // the payment may already be in; a free pass is verified now
  var now = readRegs().filter(function (x) { return x.id === id; })[0];
  return { ok: true, regId: id, status: now ? now.status : 'Waiting', teamCode: r.teamCode, newTeam: newTeam };
}

// ---------------------------------------------------------------- status lookup

function handleStatus(b) {
  var phone = normPhone(asciiDigits(b.phone)), trx = normTrx(asciiDigits(b.trxId)), email = clean(b.email, 120).toLowerCase(), regId = clean(b.regId, 20);
  if (!phone || (!trx && !email && !regId)) return { ok: false, error: 'Enter your phone number and your TrxID (or email for a free registration).' };
  // The page that just registered asks again every few seconds with its own Reg ID, so that has its own, higher limit.
  var cache = CacheService.getScriptCache(), lookKey = 'look-' + (regId ? 'r-' : '') + phone, looks = Number(cache.get(lookKey) || 0);
  if (looks >= (regId ? 90 : 20)) return { ok: false, error: 'Too many checks for this number. Please try again in 10 minutes.' };
  cache.put(lookKey, String(looks + 1), 600);

  // Paid: phone and TrxID. Email only works for free passes, so knowing someone's email is not enough.
  var match = readRegs().filter(function (x) {
    if (x.phone !== phone || x.status === 'Cancelled') return false;
    if (regId) return x.id === regId;
    return (x.price === 0 ? email && x.email === email : trx && x.trxId === trx);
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
    passes: verified.filter(function (x) { return regId || x.price !== 0; }).map(function (x) {
      return { name: x.name, pass: x.pass, participantId: x.participantId, code: x.checkCode, details: passDetails(x) };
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

/** The answers an organiser wants printed on the pass: [[question, answer]]. */
function passDetails(r) {
  return questionsFor(r.pass).filter(function (q) { return q.onPass && r.answers[q.q]; }).map(function (q) { return [q.q, r.answers[q.q]]; });
}

// ---------------------------------------------------------------- SMS from the payment phone

function handleSms(b) {
  var s = settings();
  if (!s['SMS key'] || String(b.key || '') !== s['SMS key']) return { ok: false, error: 'Not allowed.' };
  PropertiesService.getScriptProperties().setProperty('lastSmsMs', String(Date.now()));
  return takeSms(String(b.text || ''), false);
}

/** pretend: a free test payment. It is marked TEST and left out of the balance check. */
function takeSms(text, pretend) {
  var p = parseBkashSms(text);
  if (p.ignored) {
    // Money going out also changes the balance, so the next payment still adds up.
    var out = readMove(text);
    if (out) noteMove(out);
    return { ok: true, ignored: true };
  }
  if (!p.ok) {
    sheet(SHEETS.UNREAD).appendRow([new Date(), plain(p.raw.slice(0, 2000))]);
    sendAlert('A payment SMS could not be read', 'It is in the "Unread SMS" tab. If bKash changed its wording, the reader needs an update.\n\n' + p.raw);
    return { ok: true, unread: true };
  }
  var already, lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    already = readPays().some(function (x) { return x.trxId === p.trxId; });
    if (!already) {
      sheet(SHEETS.PAY).appendRow([new Date(), pretend ? TEST_WALLET : p.wallet, p.kind, p.amount, plain(p.from), plain(p.trxId), plain(p.time), '', '']);
      if (!pretend) noteMove(readMove(text) || { trxId: p.trxId, before: null, after: null }, true);
      SpreadsheetApp.flush();
    }
  } finally {
    lock.releaseLock();
  }
  runMatcher();
  return { ok: true, trxId: p.trxId, already: already };
}

/** Menu: the backup for when the payment phone is broken, offline or asleep. */
function pasteSms() {
  var ui = SpreadsheetApp.getUi();
  var a = ui.prompt('Paste a bKash SMS', 'Copy the whole payment SMS from the phone and paste it here. Pasting the same one twice is safe.', ui.ButtonSet.OK_CANCEL);
  if (a.getSelectedButton() !== ui.Button.OK) return;
  var d = takeSms(String(a.getResponseText()), false);
  ui.alert(d.unread ? 'This SMS could not be read. It is saved in the Unread SMS tab.'
    : d.ignored ? 'That is not a "money received" SMS. Paste the whole message, from the first word.'
    : d.already ? 'Payment ' + d.trxId + ' was already in the sheet.' : 'Payment ' + d.trxId + ' is saved and matched.');
}

// ---------------------------------------------------------------- test mode: try everything without money

/** Menu: the selected person pays the right amount, with no money moving. */
function pretendPaid() {
  if (!config().test) throw new Error('Turn Test mode to TRUE in the Event tab first.');
  pretendPaidId(selectedReg().id);
}
function pretendPaidId(id, amount) {
  if (!config().test) throw new Error('Test mode is off.');
  var r = readRegs().filter(function (x) { return x.id === id; })[0];
  if (!r || !(r.price > 0) || !r.trxId) throw new Error('This person has nothing to pay.');
  if (readPays().some(function (p) { return p.trxId === r.trxId; })) throw new Error('There is already a payment with this TrxID.');
  var when = Utilities.formatDate(new Date(), TZ, 'dd/MM/yyyy HH:mm');
  if (!/^\d\d\/\d\d\/\d{4} \d\d:\d\d$/.test(when)) when = '01/01/2027 12:00';
  return takeSms('You have received Tk ' + Number(amount || r.price).toFixed(2) + ' from ' + r.sender + '. Fee Tk 0.00. Balance Tk 0.00. TrxID ' + r.trxId + ' at ' + when, true);
}

/** Menu: empties the sheet before real people arrive. Refuses as soon as one real payment is in it. */
function clearTestData() {
  var ui = SpreadsheetApp.getUi(), regs = readRegs().length;
  var a = ui.alert('Clear test data', 'This deletes all ' + regs + ' registrations and every pretend payment. It cannot be undone. Continue?', ui.ButtonSet.YES_NO);
  if (a === ui.Button.YES) ui.alert(clearTestRows());
}
function clearTestRows() {
  if (!config().test) return 'Nothing was deleted. Test mode is off, so these could be real people.';
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    if (readPays().some(function (p) { return p.wallet !== TEST_WALLET; })) return 'Nothing was deleted. There are real payments in the Payments tab. Delete those rows yourself first if they were only tests.';
    [SHEETS.REG, SHEETS.PAY].forEach(function (n) {
      var sh = sheet(n), last = sh.getLastRow();
      if (last > 1) sh.getRange(2, 1, last - 1, sh.getLastColumn()).clearContent();
    });
    PropertiesService.getScriptProperties().deleteProperty('participant_next');
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  return 'Done. The sheet is empty and ready.';
}

// ---------------------------------------------------------------- balance check (spots a fake bKash SMS)
//
// Every bKash SMS gives the balance after it. A real one must start where the last one ended. Somebody who
// fakes an SMS can't know the balance, so theirs won't join up and is held for a person to look at.
// The check starts when an organiser types the balance once (menu). Balances are kept only as codes.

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

/** Menu: start the check, or start it again after money moved without an SMS. */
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

/** Menu: you found the selected payment in the bKash app, so it is real. */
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
  if (e && e.triggerUid) { CONFIG = null; HEADS = null; }
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(30000)) return;
  try {
    var regs = readRegs(), pays = readPays();
    var d = decide(regs, pays, Date.now());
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
    try { updateHealth(); } catch (err) { console.error('Health check: ' + err); }
  }
}

// ---------------------------------------------------------------- email queue
//
// The "Pass email" column is the queue:
//   Queued / Queued again / Queued review  waiting to be sent
//   Sending <time> <kind>                  one run has claimed it (freed after 15 minutes if that run died)
//   Retry <n> <kind> after <time>          Google had a fault: tried again after 10 min, 30 min, 2 h, 6 h
//   Sent ... / Review email sent ...       Google accepted it (a wrong address still bounces later)
//   Failed: ...                            a person must act: menu > Send failed emails again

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
  if (String(sh.getRange(row, col('Reg ID')).getValue()) !== id) {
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
    var today = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
    var saved = String(props.getProperty('notes_today') || '').split('|');
    var notes = saved[0] === today ? Number(saved[1]) : 0, notesBefore = notes;
    var rank = function (x) { return x.r.price === 0 ? 2 : x.q.kind === 'pass' ? 0 : x.q.kind === 'again' ? 1 : 3; };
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
      var when = Utilities.formatDate(new Date(), TZ, 'd MMM HH:mm');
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

/** Menu: puts every Failed email back in the queue. Fix wrong addresses first. */
function retryFailedEmails() {
  requeue(function (r) { return /^Failed/.test(r.emailState); }, 'failed');
}

/** Menu: Verified people whose Pass email cell is empty. */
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

// ---------------------------------------------------------------- health check

/** [state, what, now]. state: FIX = registration can't work, LOOK = a person should look, OK, or '' for a plain count. */
function healthRows() {
  var c = config(), regs = c.broken ? [] : readRegs(), pays = readPays(), out = [], now = Date.now();
  var add = function (state, what, text) { out.push([state, what, text]); };
  var count = function (f) { return regs.filter(f).length; };
  var fmt = function (ms) { return Utilities.formatDate(new Date(ms), TZ, 'd MMM HH:mm'); };
  var paid = c.passes.some(function (p) { return p.show && p.price > 0; }), testPays = pays.some(function (p) { return p.wallet === TEST_WALLET; });

  c.problems.forEach(function (p) { add('FIX', 'Setting up', p); });
  if (!c.problems.length) add('OK', 'Setting up', 'The Event, Passes and Questions tabs are complete.');
  add(c.open ? (c.problems.length ? 'FIX' : 'OK') : 'LOOK', 'Registration', c.open ? (c.problems.length ? 'Shut until everything above is fixed.' : 'Open') : 'Closed. Set "Registration open" to TRUE in the Event tab when you are ready.');
  if (c.test) add('LOOK', 'Test mode', 'On. Turn it FALSE in the Event tab before real people register.');
  else if (testPays) add('FIX', 'Test mode', 'Off, but pretend payments are still in the sheet. Turn it on, use "Clear test data", then turn it off.');
  else add('OK', 'Test mode', 'Off');
  var link = pageLink();
  add(link ? 'OK' : 'FIX', 'Your registration page', link || 'Deploy the script as a web app, then paste the address ending in /exec into "Web app link" in the Event tab.');
  var timer = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'runMatcher'; });
  add(timer ? 'OK' : 'FIX', '5-minute timer', timer ? 'Running' : 'Missing. Run setup again from Extensions > Apps Script.');
  if (paid) {
    var last = Number(PropertiesService.getScriptProperties().getProperty('lastSmsMs') || 0);
    add(!last ? 'FIX' : now - last > 24 * 3600e3 ? 'LOOK' : 'OK', 'Payment phone', !last ? 'Has never sent anything. Until it does, paste each bKash SMS in from the Registration menu.' : 'Last message ' + fmt(last));
    add(readMoves().some(function (m) { return m.state === 'OK'; }) ? 'OK' : 'LOOK', 'Fake payment check', readMoves().some(function (m) { return m.state === 'OK'; }) ? 'On' : 'Off. Start it from the Registration menu by typing the bKash balance once.');
  }
  var left = MailApp.getRemainingDailyQuota(), waiting = count(function (r) { return /^(Queued|Retry|Sending)/.test(r.emailState); });
  add(left < waiting || left < 10 ? 'LOOK' : 'OK', 'Emails', left + ' left today, ' + waiting + ' waiting to go');
  var act = function (n, what, text) { add(n ? 'LOOK' : 'OK', what, n ? n + '. ' + text : 'None'); };
  act(count(function (r) { return r.status === 'Needs review'; }), 'People to check by hand', 'See the Needs review tab.');
  act(pays.filter(function (p) { return p.hold; }).length, 'Payments held as possibly fake', 'Look for each TrxID in the bKash app.');
  act(sheet(SHEETS.UNREAD).getLastRow() - 1, 'SMS that could not be read', 'See the Unread SMS tab.');
  act(count(function (r) { return /^Failed/.test(r.emailState); }), 'Emails that failed', 'Fix the address, then use the Registration menu to send again.');
  act(count(function (r) { return r.status === 'Verified' && !r.emailState; }), 'Verified with no email sent', 'Use the Registration menu to send them.');
  var full = taken(regs);
  c.passes.forEach(function (p) {
    var n = function (s) { return count(function (r) { return r.pass === p.name && r.status === s; }); };
    add('', p.name, n('Verified') + ' verified, ' + n('Waiting') + ' waiting' + (p.places > 0 ? ', ' + (full[p.name] || 0) + ' of ' + p.places + ' places used' : ''));
  });
  add('', 'Checked', fmt(now));
  return out;
}
function updateHealth() {
  var rows = healthRows(), sh = sheet(SHEETS.HEALTH), last = sh.getLastRow();
  if (last > rows.length + 1) sh.getRange(rows.length + 2, 1, last - rows.length - 1, 3).clearContent().setBackground(null);
  sh.getRange(2, 1, rows.length, 3).setValues(rows);
  sh.getRange(2, 1, rows.length, 1).setBackgrounds(rows.map(function (r) { return [{ FIX: '#f4c7c3', LOOK: '#fce8b2', OK: '#b7e1cd' }[r[0]] || null]; }));
}
/** Menu. */
function checkNow() {
  forget();
  updateHealth();
  SpreadsheetApp.getActive().setActiveSheet(sheet(SHEETS.HEALTH));
}
function pageLink() {
  var m = config().webApp.match(/^https:\/\/script\.google\.com\/(?:a\/[^\/]+\/)?macros\/s\/([\w-]{20,})\/exec$/);
  return m ? PAGE + '?e=' + m[1] : '';
}

// ---------------------------------------------------------------- emails

var EMAIL = { INK: '#1b2430', MUTED: '#5b6573', LINE: '#dfe2e6', SOFT: '#f2f4f6' };

/** The coloured header and white card every email shares. */
function emailFrame(bodyHtml) {
  var E = EMAIL, c = config(), ink = inkOn(c.colour);
  return '<!DOCTYPE html><html><body style="margin:0;padding:0;background:#f2f4f6">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f2f4f6"><tr><td align="center" style="padding:16px 8px">' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;background:#ffffff;border:1px solid ' + E.LINE + ';border-radius:12px;font-family:Arial,Helvetica,sans-serif;color:' + E.INK + '">' +
    '<tr><td bgcolor="' + c.colour + '" style="background:' + c.colour + ';padding:18px 24px;border-radius:12px 12px 0 0;color:' + ink + '">' +
    (c.logo ? '<img src="' + esc(c.logo) + '" height="44" alt="" style="display:block;height:44px;margin:0 0 10px">' : '') +
    '<div style="font-size:13px">' + esc(c.organiser) + '</div>' +
    '<div style="font-size:22px;font-weight:bold;margin-top:2px">' + esc(c.name) + '</div>' +
    (c.tagline ? '<div style="font-size:13px;margin-top:2px">' + esc(c.tagline) + '</div>' : '') +
    '</td></tr><tr><td style="padding:20px 24px;font-size:15px;line-height:1.6">' +
    (c.test ? '<p style="margin:0 0 12px"><b>This is a test. It is not a real pass.</b></p>' : '') + bodyHtml +
    '<p style="font-size:14px;margin:16px 0 0">' + esc(c.organiser) + '</p>' +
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
  return mail(r.email, 'We\'re checking your payment for ' + config().name, emailFrame(body), false);
}

/** The QR picture, made here in the script (Qr.gs), so it always travels inside the email. */
function qrBlob(checkCode) {
  var signed = qrPngBytes(checkCode).map(function (b) { return b > 127 ? b - 256 : b; }); // Apps Script bytes are signed
  return Utilities.newBlob(signed, 'image/png', 'pass-qr.png');
}

function detailRow(k, v, last) {
  var border = last ? '' : 'border-bottom:1px solid ' + EMAIL.LINE + ';';
  return '<tr><td style="padding:7px 0;color:' + EMAIL.MUTED + ';' + border + '">' + k + '</td>' +
    '<td align="right" style="padding:7px 0;text-align:right;' + border + '">' + v + '</td></tr>';
}

function sendPassEmail(r, isResend) {
  var E = EMAIL, c = config(), pass = passCalled(r.pass), blob = qrBlob(r.checkCode);
  var rows = [['Name', esc(r.name)], ['Participant ID', '<b>' + esc(r.participantId) + '</b>'], ['Pass', esc(r.pass)]]
    .concat(r.teamCode ? [['Team code', esc(r.teamCode)]] : [])
    .concat(passDetails(r).map(function (d) { return [esc(d[0]), esc(d[1])]; }));
  var body =
    '<p style="margin:0 0 10px">Hi ' + esc(r.name) + ',</p>' +
    '<p style="margin:0 0 16px">You\'re registered for ' + esc(c.name) + '. ' + (r.price === 0 ? 'This is your entry pass.' : 'Your payment is confirmed and this is your entry pass.') + '</p>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border:1px solid ' + E.LINE + ';border-radius:12px"><tr><td align="center" style="padding:16px">' +
    '<img src="cid:qr" width="200" height="200" alt="Your pass QR code" style="display:block;margin:0 auto;width:200px;height:200px">' +
    '<div style="font-size:13px;color:' + E.MUTED + ';margin-top:8px">Take a screenshot now, so you have it without internet.</div>' +
    '</td></tr></table>' +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size:14px;margin:16px 0">' +
    rows.map(function (x, i) { return detailRow(x[0], x[1], i === rows.length - 1); }).join('') + '</table>' +
    (pass && pass.includes ? '<p style="margin:0 0 16px;font-size:14px"><b>Your pass includes</b><br>' + esc(pass.includes) + '</p>' : '') +
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="' + E.SOFT + '" style="background:' + E.SOFT + ';border-radius:8px;margin:0 0 16px"><tr><td style="padding:12px 14px;font-size:14px">' +
    '<b>When and where</b><br>' + esc(c.dates) + '<br>' + esc(c.venue) + '</td></tr></table>' +
    (c.onTheDay.length ? '<p style="margin:0 0 16px;font-size:14px"><b>On the day</b><br>' + c.onTheDay.map(esc).join('<br>') + '</p>' : '') +
    '<p style="margin:0;font-size:14px">Questions? Reply to this email.</p>';
  return mail(r.email, 'Your pass for ' + c.name + ': ' + r.participantId + (isResend ? ' (sent again)' : ''), emailFrame(body), true, blob);
}

/** qr: optional PNG blob, shown in the email body and attached so it can be saved. */
function mail(to, subject, html, important, qr) {
  var c = config();
  if (!to) return false;
  if (MailApp.getRemainingDailyQuota() < (important ? 1 : 5)) return false; // keep the last few for passes
  var msg = { to: to, subject: (c.test ? '[TEST] ' : '') + subject, htmlBody: html, name: c.organiser, replyTo: c.replyTo || undefined };
  if (qr) {
    msg.inlineImages = { qr: qr };
    msg.attachments = [qr.copyBlob().setName('pass-qr.png')];
  }
  MailApp.sendEmail(msg);
  return true;
}

function sendAlert(subject, text) {
  var to = settings()['Alert email'];
  if (!to) return;
  try {
    MailApp.sendEmail(to, config().name + ' registration: ' + subject, text);
  } catch (err) {
    console.error('Alert not sent: ' + err); // the message is already saved in the Unread SMS tab
  }
}

// ---------------------------------------------------------------- sheet helpers

function sheet(name) { return SpreadsheetApp.getActive().getSheetByName(name); }

/** {heading: column number} of the Registrations tab. */
function heads() {
  if (HEADS) return HEADS;
  HEADS = {};
  var sh = sheet(SHEETS.REG);
  sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0].forEach(function (h, i) { h = String(h).trim(); if (h && !HEADS[h]) HEADS[h] = i + 1; });
  return HEADS;
}
function col(name) {
  if (!heads()[name]) throw new Error('The heading "' + name + '" is missing from the Registrations tab.');
  return heads()[name];
}
function rowFrom(cells) {
  var out = [], h = heads(), last = Object.keys(h).reduce(function (m, k) { return Math.max(m, h[k]); }, 0);
  for (var i = 0; i < last; i++) out.push('');
  Object.keys(cells).forEach(function (k) { if (cells[k] !== undefined) out[col(k) - 1] = cells[k]; });
  return out;
}
/** A question added later gets a column at the end. Old columns and their answers are never touched. */
function addQuestionColumns() {
  var sh = sheet(SHEETS.REG);
  config().questions.forEach(function (q) {
    if (heads()[q.q]) return;
    var at = sh.getLastColumn() + 1;
    if (at > sh.getMaxColumns()) sh.insertColumnsAfter(sh.getMaxColumns(), 5);
    sh.getRange(1, at).setValue(plain(q.q)).setFontWeight('bold').setBackground('#f3f3f3');
    HEADS = null;
  });
}

function readRegs() {
  var vals = sheet(SHEETS.REG).getDataRange().getValues(), h = heads(), out = [], c = config();
  REG_COLS.forEach(function (n) { col(n); });
  var passes = {};
  c.passes.forEach(function (p) { passes[p.name] = p; });
  for (var i = 1; i < vals.length; i++) {
    var v = vals[i], at = function (n) { var x = v[h[n] - 1]; return x == null ? '' : x; };
    if (!at('Reg ID')) continue;
    var p = passes[String(at('Pass'))] || { team: 1, perTeam: false }, answers = {};
    c.questions.forEach(function (q) { if (h[q.q]) answers[q.q] = String(at(q.q)); });
    out.push({
      row: i + 1, id: String(at('Reg ID')), createdMs: new Date(at('Submitted')).getTime(), status: String(at('Status')), pass: String(at('Pass')),
      price: at('Price') === '' ? null : Number(at('Price')), team: p.team, perTeam: p.perTeam, name: String(at('Name')), email: String(at('Email')), phone: normPhone(at('Mobile')),
      teamCode: String(at('Team code')), wallet: String(at('Wallet')), trxId: normTrx(at('TrxID')), sender: normPhone(at('Paid from')),
      participantId: String(at('Participant ID')), checkCode: String(at('Check code')), emailState: String(at('Pass email')), reviewReason: String(at('Review reason')), answers: answers,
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

/** IDs run ROBO-10001, ROBO-10002, ... Also looks at the sheet, so a reset counter or copied rows never repeat a number. */
function nextParticipantId() {
  var props = PropertiesService.getScriptProperties(), n = Number(props.getProperty('participant_next') || 10001);
  readRegs().forEach(function (r) { var m = r.participantId.match(/-(\d{5,})$/); if (m && Number(m[1]) >= n) n = Number(m[1]) + 1; });
  props.setProperty('participant_next', String(n + 1));
  return config().prefix + '-' + n;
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

function clean(s, max) { return String(s == null ? '' : s).replace(/[<>\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, max); }
/** A cell that must stay text: a formula, a date or a number typed by a visitor is never turned into one. */
function plain(s) { return s === '' || s == null ? '' : "'" + s; }

function esc(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// ---------------------------------------------------------------- one-time setup

/** Run once from the Apps Script editor. Safe to run again: it only adds what is missing. */
function setup() {
  var ss = SpreadsheetApp.getActive();
  ss.setSpreadsheetTimeZone(TZ);
  var make = function (name, header, rows) {
    var sh = ss.getSheetByName(name) || ss.insertSheet(name);
    if (header && sh.getLastRow() === 0) {
      // Plain text, or Sheets turns "12 March 2027" and a choice like "1-2" into dates.
      if (CONFIG_TABS.indexOf(name) >= 0) sh.getRange(1, 1, sh.getMaxRows(), header.length).setNumberFormat('@');
      sh.appendRow(header);
      sh.setFrozenRows(1);
      sh.getRange(1, 1, 1, header.length).setFontWeight('bold').setBackground('#f3f3f3');
      (rows || []).forEach(function (r) { sh.appendRow(r); });
    }
    return sh;
  };
  var fill = function (sh, rows) {
    var have = sh.getDataRange().getValues().map(function (v) { return v[0]; });
    rows.forEach(function (d) { if (have.indexOf(d[0]) < 0) sh.appendRow(d); });
  };
  var ev = make(SHEETS.EVENT, ['What', 'Your event', 'Help']);
  fill(ev, EVENT_ROWS);
  var ps = make(SHEETS.PASSES, PASS_COLS, [PASS_EXAMPLE]), qs = make(SHEETS.QS, Q_COLS, [Q_EXAMPLE]);
  make(SHEETS.HEALTH, ['', 'What', 'Now']);
  var reg = make(SHEETS.REG, REG_COLS), rev = make(SHEETS.REVIEW, null);
  make(SHEETS.PAY, PAY_COLS);
  make(SHEETS.UNREAD, ['Received', 'SMS text']);
  make(SHEETS.BAL, BAL_COLS);
  var set = make(SHEETS.SETTINGS, ['Setting', 'Value', 'Help']);
  fill(set, SETTING_ROWS);

  var list = function (sh, name, cols, values) {
    sh.getRange(2, cols.indexOf(name) + 1, 200, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(values, true).build());
  };
  list(ps, 'Price is for', PASS_COLS, ['Person', 'Team']);
  list(ps, 'Show', PASS_COLS, ['TRUE', 'FALSE']);
  list(qs, 'Type', Q_COLS, Q_TYPES);
  list(qs, 'Required', Q_COLS, ['TRUE', 'FALSE']);
  list(qs, 'Show on pass', Q_COLS, ['TRUE', 'FALSE']);
  [[1, 170], [2, 340], [3, 460]].forEach(function (w) { ev.setColumnWidth(w[0], w[1]); set.setColumnWidth(w[0], w[1]); });
  sheet(SHEETS.HEALTH).setColumnWidth(2, 260).setColumnWidth(3, 620);

  // A long random secret for the phone.
  set.getDataRange().getValues().forEach(function (v, i) {
    if (v[0] === 'SMS key' && !v[1]) set.getRange(i + 1, 2).setValue(Utilities.getUuid().replace(/-/g, ''));
  });
  // A live, read-only list of the people a person must check. It finds Status by its heading.
  if (reg.getMaxColumns() < 40) reg.insertColumnsAfter(reg.getMaxColumns(), 40 - reg.getMaxColumns());
  if (rev.getLastRow() === 0) {
    if (rev.getMaxColumns() < 40) rev.insertColumnsAfter(rev.getMaxColumns(), 40 - rev.getMaxColumns());
    rev.getRange('A1').setFormula('=ARRAYFORMULA(Registrations!A1:AN1)');
    rev.getRange('A2').setFormula('=IFERROR(FILTER(Registrations!A2:AN, INDEX(Registrations!A2:AN, 0, MATCH("Status", Registrations!A1:AN1, 0)) = "Needs review"), "Nobody needs a check")');
    rev.setFrozenRows(1);
  }
  var has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'runMatcher'; });
  if (!has) ScriptApp.newTrigger('runMatcher').timeBased().everyMinutes(5).create();
  forget();
  addQuestionColumns();
  updateHealth();
}

function selectedReg() {
  var sh = SpreadsheetApp.getActiveSheet();
  var r = sh.getName() === SHEETS.REG ? readRegs().filter(function (x) { return x.row === sh.getActiveRange().getRow(); })[0] : null;
  if (!r) throw new Error('Click a person in the Registrations tab first.');
  return r;
}

/**
 * Menu: approve a person by hand. After fixing a row instead (a mistyped TrxID, say), set its Status back to "Waiting"
 * and the matcher tries again.
 */
function approveSelectedRow() {
  var id = selectedReg().id, lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var reg = readRegs().filter(function (x) { return x.id === id; })[0], sh = sheet(SHEETS.REG);
    if (reg.status === 'Verified' && reg.participantId) throw new Error('This person is already verified as ' + reg.participantId + '.');
    if (reg.trxId) markPaymentUsed(sheet(SHEETS.PAY), readPays(), reg.trxId, reg.id);
    var put = { 'Status': 'Verified', 'Participant ID': reg.participantId || nextParticipantId(), 'Check code': reg.checkCode || newCode(10, []),
      'Review reason': 'Approved by hand ' + Utilities.formatDate(new Date(), TZ, 'd MMM HH:mm'), 'Pass email': QUEUE.PASS };
    Object.keys(put).forEach(function (k) { sh.getRange(reg.row, col(k)).setValue(put[k]); });
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  runEmailQueue(WEB_BATCH);
}

function onOpen() {
  var ui = SpreadsheetApp.getUi();
  ui.createMenu('Registration')
    .addItem('Check everything now', 'checkNow')
    .addItem('Approve the selected person', 'approveSelectedRow')
    .addItem('Paste a bKash SMS (if the phone missed it)', 'pasteSms')
    .addSeparator()
    .addItem('Send failed emails again', 'retryFailedEmails')
    .addItem('Send passes that were never emailed', 'queueMissingPasses')
    .addSeparator()
    .addItem('Type the bKash balance (spots fake payments)', 'setBalance')
    .addItem('The selected payment is real', 'acceptPayment')
    .addSeparator()
    .addSubMenu(ui.createMenu('Test mode')
      .addItem('Pretend the selected person paid (free)', 'pretendPaid')
      .addItem('Clear test data', 'clearTestData'))
    .addToUi();
}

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

