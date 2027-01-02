"""Makes the two one-file trial scripts from the normal ones. Run: python3 registration/trial/build.py"""
import pathlib
ROOT = pathlib.Path(__file__).resolve().parents[1]
SITE = 'https://nasifnaser06-cyber.github.io/ndesc-website-trial'

def swap(s, pairs):
    for a, b in pairs:
        assert s.count(a) == 1, (s.count(a), a)
        s = s.replace(a, b)
    return s

logic = (ROOT / 'apps-script/Logic.gs').read_text()
qr = (ROOT / 'apps-script/Qr.gs').read_text()
code = swap((ROOT / 'apps-script/Code.gs').read_text(), [
    ("['Registration open', 'FALSE',", "['Registration open', 'TRUE',"),
    ("['Solo price', '200',", "['Solo price', '10',"),
    ("['Team price', '300',", "['Team price', '20',"),
    ("['Email from name', 'NESS X Organizers',", "['Email from name', 'NESS X TRIAL',"),
    ("['Reply-to email', 'ndesc.organizers.2027@gmail.com',", "['Reply-to email', '',"),
    ("'https://ndesc.com/ness/'", "'" + SITE + "/ness/'"),
    ("var FIRST_PARTICIPANT_NUMBER = 10000;", "var FIRST_PARTICIPANT_NUMBER = 90000; // trial passes start at NESSX-90000"),
    ("var msg = { to: to, subject: subject,", "var msg = { to: to, subject: '[TRIAL] ' + subject,"),
    ("'<tr><td style=\"padding:20px 24px;font-size:15px;line-height:1.6\">' + bodyHtml +",
     "'<tr><td bgcolor=\"#fff1c9\" style=\"background:#fff1c9;padding:10px 24px;font-size:14px;color:#5c4300\"><b>This is a test.</b> It is not a real NESS X pass.</td></tr>' +\n    '<tr><td style=\"padding:20px 24px;font-size:15px;line-height:1.6\">' + bodyHtml +"),
    ("'approveSelectedRow')\n    .addSeparator()\n", "'approveSelectedRow')\n    .addSeparator()\n    .addItem('TRIAL: pretend a payment arrived', 'pretendPayment')\n    .addItem('TRIAL: pretend a FAKE payment', 'pretendFake')\n    .addItem('TRIAL: test everything (free)', 'runAllTests')\n"),
    ("var SKIP_ZERO_BALANCE = false;", "var SKIP_ZERO_BALANCE = true;"),
    ("function settings() {\n", "function settings() {\n  if (TEST) return TEST.settings;\n"),
    ("  MailApp.sendEmail(msg);\n", "  if (TEST) { if (TEST.down) throw new Error('Pretend fault'); TEST.mails.push({ to: to, html: html, qr: !!qr }); return true; }\n  MailApp.sendEmail(msg);\n"),
    (".filter(function (x) { return x.q; })", ".filter(function (x) { return x.q && isTestReg(x.r) === !!TEST; }) // a self-test never touches real rows, and the timer never touches its rows"),
])
code = code.replace('MailApp.getRemainingDailyQuota()', 'quotaLeft()')
code += (ROOT / 'trial/selftest.gs.part').read_text()
code += """
// ---------------------------------------------------------------- trial only

/** Menu: test without spending money. Goes through the same reader and matcher as a real bKash SMS. */
function pretendPayment() {
  var ui = SpreadsheetApp.getUi();
  var a = ui.prompt('Pretend a payment arrived', 'Type: amount, number that paid, TrxID\\nExample: 10, 01712345678, TEST123456', ui.ButtonSet.OK_CANCEL);
  if (a.getSelectedButton() !== ui.Button.OK) return;
  ui.alert(pretendPaymentText(a.getResponseText()));
}

/** Menu: what a cheat would send. The balance in it is a guess, so the balance check should hold it. */
function pretendFake() {
  var ui = SpreadsheetApp.getUi();
  if (!readMoves().some(function (m) { return m.state === 'OK'; })) return ui.alert('Start the balance check first: NESSX > Type the bKash balance. Any amount will do for a test.');
  var a = ui.prompt('Pretend a FAKE payment', 'Type: amount, number that paid, TrxID\\nExample: 10, 01712345678, FAKE123456', ui.ButtonSet.OK_CANCEL);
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
"""
head = "// NESS X TRIAL registration script, all in one file. Made by registration/trial/build.py.\n// For a separate trial sheet only. Never paste this into the real registration sheet.\n\n"
(ROOT / 'trial/Trial-Registration.gs').write_text(head + code + '\n\n' + logic + '\n\n' + qr)
chk = swap((ROOT / 'checkin/CheckIn.gs').read_text(), [("['Scanner page', 'https://ndesc.com/scan/', '']", "['Scanner page', '" + SITE + "/scan/', '']")])
(ROOT / 'trial/Trial-CheckIn.gs').write_text(head.replace('registration script', 'check-in script').replace('registration sheet', 'check-in sheet') + chk)
