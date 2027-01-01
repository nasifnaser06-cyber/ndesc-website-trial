package org.ndesc.nessxpay;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

import java.util.Date;
import java.util.Random;

/** TRIAL APP ONLY. Makes a pretend bKash SMS, now or later, to test a locked phone without money. */
public class TestReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) {
        send(c, i.getIntExtra("amount", 10), i.getStringExtra("from"), i.getStringExtra("trx"));
    }

    /** Same path as a real SMS: the filter, the list of known payments, then the sender. */
    static void send(Context c, int amount, String from, String trx) {
        String text = TestSms.bkash(amount, from, trx, new Date());
        Store store = new Store(c);
        if (!store.enabled() || !store.configured() || !SmsFilter.isPayment("bKash", text)) return;
        long id = store.addIfNew("bKash", text);
        if (id > 0) ForwardWorker.enqueue(c, id, "bKash", text);
        ListenerService.start(c);
    }

    static void later(Context c, int minutes, int amount, String from, String trx) {
        Intent i = new Intent(c, TestReceiver.class).putExtra("amount", amount).putExtra("from", from).putExtra("trx", trx);
        PendingIntent p = PendingIntent.getBroadcast(c, new Random().nextInt(), i, PendingIntent.FLAG_IMMUTABLE);
        AlarmManager a = c.getSystemService(AlarmManager.class);
        if (a != null) a.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, System.currentTimeMillis() + minutes * 60_000L, p);
    }
}
