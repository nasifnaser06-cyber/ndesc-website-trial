package org.ndesc.nessxpay;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

/** An alarm every 10 minutes that wakes the phone, checks the inbox and restarts the watching if it was stopped. */
public class WatchReceiver extends BroadcastReceiver {
    private static final long EVERY = 10 * 60_000L;

    @Override
    public void onReceive(Context c, Intent i) {
        Store store = new Store(c);
        if (!store.enabled() || !store.configured()) return;
        schedule(c);
        store.noteGap("10-minute alarm");
        ListenerService.start(c);
        Outbox.now(c, "10-minute alarm", goAsync());
    }

    static void schedule(Context c) {
        at(c, System.currentTimeMillis() + EVERY, PendingIntent.getBroadcast(c, 7, new Intent(c, WatchReceiver.class),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
    }

    /** On time even in deep sleep, where the phone allows it. */
    static void at(Context c, long when, PendingIntent p) {
        AlarmManager a = c.getSystemService(AlarmManager.class);
        if (a == null) return;
        try {
            if (Build.VERSION.SDK_INT < 31 || a.canScheduleExactAlarms()) a.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when, p);
            else a.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when, p);
        } catch (SecurityException e) {
            a.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when, p);
        }
    }
}
