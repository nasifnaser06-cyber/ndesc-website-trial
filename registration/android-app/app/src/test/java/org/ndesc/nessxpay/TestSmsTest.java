package org.ndesc.nessxpay;

import static org.junit.Assert.*;

import org.junit.Test;

import java.util.Date;
import java.util.Random;

public class TestSmsTest {
    private static final Date AT = new Date(1798812000000L);

    @Test public void looksExactlyLikeBkash() {
        String s = TestSms.bkash(1200, "01712345678", "TEST123456", AT);
        assertTrue(s, s.matches("You have received Tk 1,200\\.00 from 01712345678\\. Fee Tk 0\\.00\\. Balance Tk 0\\.00\\. TrxID TEST123456 at \\d{2}/\\d{2}/\\d{4} \\d{2}:\\d{2}"));
        assertTrue(SmsFilter.isPayment("bKash", s));
        assertEquals("TEST123456", SmsFilter.trxId(s));
    }

    @Test public void onlyTheTestersPhoneWorks() {
        String b = "test 10 test123456";
        assertTrue(TestSms.convert("01712345678", "+8801712345678", b, AT).contains("Tk 10.00 from 01712345678"));
        assertNull(TestSms.convert("01712345678", "+8801812345678", b, AT));
        assertNull(TestSms.convert("", "+8801712345678", b, AT));
        assertNull(TestSms.convert("01712345678", "01712345678", "hello", AT));
        assertNull(TestSms.convert("01712345678", "01712345678", "TEST 10 SHORT", AT));
    }

    @Test public void newTrxIsValid() {
        assertTrue(TestSms.newTrx(new Random()).matches("TEST[A-Z0-9]{6}"));
    }
}
