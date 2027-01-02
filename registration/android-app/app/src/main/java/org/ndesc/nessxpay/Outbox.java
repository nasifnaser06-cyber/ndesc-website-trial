package org.ndesc.nessxpay;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;

import org.json.JSONObject;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Looks for new payment SMS and sends everything that is waiting, right now, with the processor kept
 * awake. It does not ask Android to schedule the work, because a sleeping phone can hold that back.
 * ForwardWorker stays as the backup for when there is no internet.
 */
final class Outbox {
    private Outbox() {}
    private static final ExecutorService ONE = Executors.newSingleThreadExecutor();

    /** reason: for the log. pending: from goAsync() in a receiver, or null. */
    static void now(Context context, String reason, BroadcastReceiver.PendingResult pending) {
        Context c = context.getApplicationContext();
        PowerManager pm = c.getSystemService(PowerManager.class);
        PowerManager.WakeLock lock = pm == null ? null : pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "nessx:sending");
        if (lock != null) lock.acquire(120_000);
        AtomicBoolean told = new AtomicBoolean(pending == null);
        Runnable finish = () -> { if (told.compareAndSet(false, true)) pending.finish(); };
        // Android wants an answer from a receiver within 10 seconds. The sending goes on after that.
        if (pending != null) new Handler(Looper.getMainLooper()).postDelayed(finish, 9_000);
        ONE.execute(() -> {
            try {
                Store store = new Store(c);
                if (!store.enabled() || !store.configured()) return;
                int found = InboxScanner.scan(c);
                if (found > 0) store.log(reason + ": found " + found + " new payment SMS");
                for (JSONObject o : store.withStatus(Store.WAITING)) {
                    Sender.Result r = ForwardWorker.sendOne(c, o.optLong("id"), o.optString("from"), o.optString("text"));
                    if (r != null && !r.ok && !r.permanent) break; // no connection: ForwardWorker tries again later
                }
            } catch (RuntimeException e) {
                new Store(c).log("Problem while sending: " + e.getClass().getSimpleName());
            } finally {
                finish.run();
                if (lock != null && lock.isHeld()) lock.release();
            }
        });
    }
}
