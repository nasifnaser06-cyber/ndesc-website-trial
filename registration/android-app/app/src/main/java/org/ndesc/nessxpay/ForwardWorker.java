package org.ndesc.nessxpay;

import android.content.Context;

import androidx.annotation.NonNull;
import androidx.work.BackoffPolicy;
import androidx.work.Constraints;
import androidx.work.Data;
import androidx.work.ExistingWorkPolicy;
import androidx.work.ForegroundInfo;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.OutOfQuotaPolicy;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import java.util.concurrent.TimeUnit;

/**
 * Sends one payment SMS to the sheet. Android runs it as soon as there is internet, and tries
 * again with growing gaps if the sheet cannot be reached. The sheet ignores a TrxID it already
 * has, so a repeat can never count a payment twice.
 */
public class ForwardWorker extends Worker {
    private static final int MAX_TRIES = 25;

    public ForwardWorker(@NonNull Context c, @NonNull WorkerParameters p) { super(c, p); }

    static void enqueue(Context c, long id, String from, String text) {
        Data data = new Data.Builder().putLong("id", id).putString("from", from).putString("text", text).build();
        OneTimeWorkRequest req = new OneTimeWorkRequest.Builder(ForwardWorker.class)
                .setInputData(data)
                // Urgent: without this a sleeping phone may hold the payment back until someone opens the app.
                .setExpedited(OutOfQuotaPolicy.RUN_AS_NON_EXPEDITED_WORK_REQUEST)
                .setConstraints(new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .build();
        WorkManager.getInstance(c).enqueueUniqueWork("sms-" + id, ExistingWorkPolicy.REPLACE, req);
    }

    private static final Object SENDING = new Object();

    private static String label(String text) {
        String amount = SmsFilter.amount(text);
        return (amount.isEmpty() ? "" : "Tk " + amount + "  ") + SmsFilter.trxId(text);
    }

    /** Sends one payment now. Returns null if it was already sent. Used by Outbox and by this worker. */
    static Sender.Result sendOne(Context c, long id, String from, String text) {
        synchronized (SENDING) {
            Store store = new Store(c);
            for (org.json.JSONObject o : store.withStatus(Store.SENT)) if (o.optLong("id") == id) return null;
            Sender.Result r = Sender.sendSms(store.url(), store.key(), from, text);
            store.log((r.ok ? "Sent " : "Could not send ") + label(text) + (r.ok ? "" : ": " + r.message));
            if (r.ok) {
                store.update(id, Store.SENT, r.message);
                Notifier.show(c, (int) (id % 100000), "Payment sent to sheet", label(text) + "\n" + r.message);
            } else if (r.permanent) {
                store.update(id, Store.FAILED, r.message);
                Notifier.show(c, (int) (id % 100000), "Payment NOT sent: open the app", label(text) + "\n" + r.message);
            }
            return r;
        }
    }

    /** Android 11 and older show this small notification while an urgent job runs. */
    @NonNull
    @Override
    public ForegroundInfo getForegroundInfo() {
        return new ForegroundInfo(2, ListenerService.note(getApplicationContext()));
    }

    @NonNull
    @Override
    public Result doWork() {
        Context c = getApplicationContext();
        Store store = new Store(c);
        long id = getInputData().getLong("id", 0);
        String from = getInputData().getString("from");
        String text = getInputData().getString("text");
        Sender.Result r = sendOne(c, id, from, text);
        if (r == null || r.ok) return Result.success();
        if (r.permanent) return Result.failure();
        if (getRunAttemptCount() + 1 >= MAX_TRIES) {
            store.update(id, Store.FAILED, r.message);
            Notifier.show(c, (int) (id % 100000), "Payment NOT sent: open the app", label(text) + "\n" + r.message);
            return Result.failure();
        }
        store.update(id, Store.WAITING, r.message + " (try " + (getRunAttemptCount() + 1) + ")");
        return Result.retry();
    }
}
