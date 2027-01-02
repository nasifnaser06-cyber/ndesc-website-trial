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
