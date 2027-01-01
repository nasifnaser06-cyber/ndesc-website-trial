package org.ndesc.nessxpay;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.Random;
import java.util.TimeZone;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * TRIAL APP ONLY. Never copy this into the real app: it lets a chosen phone make pretend payments.
 * Turns "TEST 10 TEST123456" from the tester's phone into the SMS bKash would send. Plain Java, so it can be tested.
 */
public final class TestSms {
    private TestSms() {}
    private static final Pattern SHORT = Pattern.compile("(?i)^\\s*TEST\\s+(\\d{1,5})\\s+([A-Z0-9]{8,12})\\s*$");

    /** "+880 1712-345678" -> "01712345678", or "" if it is not a Bangladeshi mobile number. */
    static String phone(String s) {
        String d = s == null ? "" : s.replaceAll("\\D", "");
        if (d.startsWith("880")) d = d.substring(2);
        return d.matches("01[3-9]\\d{8}") ? d : "";
    }

    static String newTrx(Random r) {
        String chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
        StringBuilder b = new StringBuilder("TEST");
        for (int i = 0; i < 6; i++) b.append(chars.charAt(r.nextInt(chars.length())));
        return b.toString();
    }

    static String bkash(int amount, String from, String trx, Date at) {
        SimpleDateFormat f = new SimpleDateFormat("dd/MM/yyyy HH:mm", Locale.ENGLISH);
        f.setTimeZone(TimeZone.getTimeZone("Asia/Dhaka"));
        return "You have received Tk " + String.format(Locale.ENGLISH, "%,d.00", amount) + " from " + from
                + ". Fee Tk 0.00. Balance Tk 0.00. TrxID " + trx.toUpperCase(Locale.ROOT) + " at " + f.format(at);
    }

    /** The bKash-style text, or null when this SMS is not a test message from the tester's own phone. */
    static String convert(String tester, String sender, String body, Date at) {
        String t = phone(tester);
        if (t.isEmpty() || body == null || !t.equals(phone(sender))) return null;
        Matcher m = SHORT.matcher(body);
        return m.matches() ? bkash(Integer.parseInt(m.group(1)), t, m.group(2), at) : null;
    }
}
