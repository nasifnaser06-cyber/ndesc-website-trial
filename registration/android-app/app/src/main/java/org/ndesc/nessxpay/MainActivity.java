package org.ndesc.nessxpay;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.Switch;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/** The only screen: set up, see that it is on, and see every payment SMS and what happened to it. */
public class MainActivity extends Activity {
    private static final int GREEN = Color.rgb(46, 160, 67), AMBER = Color.rgb(214, 140, 20), RED = Color.rgb(207, 34, 46);

    private Store store;
    /** True while "Save and check" waits for the sheet. */
    private volatile boolean checking;
    private TextView status, checkResult, scanLine, testLine;
    private EditText url, key, tester, testAmount;
    private Switch onOff;
    private Button allowSms, allowNotes, allowBattery, allowWake, resend;
    private TextView logView;
    private LinearLayout list;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable tick = new Runnable() {
        @Override public void run() { refresh(); handler.postDelayed(this, 3000); }
    };
    private final SimpleDateFormat when = new SimpleDateFormat("d MMM, h:mm a", Locale.ENGLISH);

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        store = new Store(this);

        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        int pad = dp(20);
        col.setPadding(pad, pad, pad, pad);

        col.addView(text("NESSX Trial", 26, true));
        col.addView(text("Sends bKash payment SMS on this phone to the TRIAL registration sheet. For testing only. Nothing else leaves the phone.", 14, false));

        status = text("", 18, true);
        status.setPadding(0, dp(16), 0, dp(4));
        col.addView(status);
        checkResult = text("", 14, false);
        col.addView(checkResult);
        scanLine = text("", 13, false);
        col.addView(scanLine);

        onOff = new Switch(this);
        onOff.setText("Send payment SMS to the sheet");
        onOff.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        onOff.setPadding(0, dp(12), 0, dp(12));
        onOff.setOnCheckedChangeListener((v, on) -> {
            if (on == store.enabled()) return;
            store.setEnabled(on);
            if (on) startWatching(); else ListenerService.stop(this);
            refresh();
        });
        col.addView(onOff);

        allowSms = button("Allow reading SMS", v -> requestPermissions(SMS_PERMS, 1));
        col.addView(allowSms);
        allowNotes = button("Allow notifications", v -> {
            if (Build.VERSION.SDK_INT >= 33) requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 2);
        });
        col.addView(allowNotes);
        allowBattery = button("Allow running in the background", v -> {
            try {
                startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName())));
            } catch (Exception e) {
                startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
            }
        });
        col.addView(allowBattery);
        allowWake = button("Allow notification access (keeps the app awake)", v -> startActivity(new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)));
        col.addView(allowWake);

        col.addView(heading("Setup"));
        col.addView(text("Web app link (ends in /exec)", 14, false));
        url = field(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        url.setText(store.url());
        col.addView(row(url, button("Paste", v -> paste(url))));
        col.addView(text("SMS key (Settings tab of the sheet)", 14, false));
        key = field(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD);
        key.setText(store.key());
        col.addView(row(key, button("Paste", v -> paste(key))));
        col.addView(button("Save and check", v -> saveAndCheck()));

        col.addView(heading("Test without money"));
        col.addView(text("Your phone number (the pretend payer)", 14, false));
        tester = field(InputType.TYPE_CLASS_PHONE);
        tester.setText(store.tester());
        col.addView(tester);
        col.addView(text("Amount in Tk", 14, false));
        testAmount = field(InputType.TYPE_CLASS_NUMBER);
        testAmount.setText("10");
        col.addView(testAmount);
        col.addView(button("Send a test payment now", v -> testPayment(0)));
        col.addView(button("Send one in 10 minutes (then lock the phone)", v -> testPayment(10)));
        testLine = text("", 14, true);
        testLine.setTextIsSelectable(true);
        col.addView(testLine);
        col.addView(text("Or text this phone from that number: TEST 10 TEST123456. It costs one normal SMS and tests the real SMS path.", 13, false));

        col.addView(heading("Recent payment SMS"));
        col.addView(button("Check inbox now", v -> checkInbox()));
        resend = button("Send the failed ones again", v -> resendFailed());
        col.addView(resend);
        list = new LinearLayout(this);
        list.setOrientation(LinearLayout.VERTICAL);
        col.addView(list);

        col.addView(heading("What happened"));
        col.addView(text("For finding out why a payment was late. Newest first.", 13, false));
        col.addView(button("Copy this list", v -> getSystemService(ClipboardManager.class)
                .setPrimaryClip(ClipData.newPlainText("NESSX log", Build.MANUFACTURER + " " + Build.MODEL + ", Android " + Build.VERSION.RELEASE + "\n" + store.log()))));
        logView = text("", 12, false);
        logView.setTextIsSelectable(true);
        col.addView(logView);

        ScrollView sv = new ScrollView(this);
        sv.addView(col);
        setContentView(sv);

        if (!hasSms()) requestPermissions(SMS_PERMS, 1);
        logWhyStopped();
        startWatching();
    }

    @Override protected void onResume() { super.onResume(); handler.post(tick); }
    @Override protected void onPause() { super.onPause(); handler.removeCallbacks(tick); }
    @Override public void onRequestPermissionsResult(int c, String[] p, int[] r) { startWatching(); refresh(); }

    private static final String[] SMS_PERMS = {Manifest.permission.RECEIVE_SMS, Manifest.permission.READ_SMS};

    /** The permanent notification, the minute-by-minute inbox check and the 15-minute backup. */
    private void startWatching() {
        if (!store.configured() || !store.enabled() || !hasSms()) return;
        ListenerService.start(this);
        ScanWorker.schedule(this);
        WatchReceiver.schedule(this);
    }

    /** Android 11 and newer say why the app was last stopped, for example by the phone's battery saver. */
    private void logWhyStopped() {
        store.log("App opened");
        if (Build.VERSION.SDK_INT < 30) return;
        android.app.ActivityManager am = getSystemService(android.app.ActivityManager.class);
        for (android.app.ApplicationExitInfo x : am.getHistoricalProcessExitReasons(null, 0, 3)) {
            if (x.getTimestamp() <= store.lastExit()) continue;
            store.log("Android says the app was stopped at " + when.format(new Date(x.getTimestamp())) + ", reason " + x.getReason()
                    + (x.getDescription() == null ? "" : " (" + x.getDescription() + ")"));
        }
        store.setLastExit(System.currentTimeMillis());
    }

    private void checkInbox() {
        store.setLastCheck("Checking the inbox…");
        refresh();
        new Thread(() -> {
            int n = InboxScanner.scan(this);
            Outbox.now(this, "Check now button", null);
            store.setLastCheck(n == 0 ? "Inbox checked: nothing new (" + when.format(new Date()) + ")"
                    : "Inbox checked: found " + n + " new payment SMS, sending now (" + when.format(new Date()) + ")");
            runOnUiThread(this::refresh);
        }).start();
    }

    private void saveAndCheck() {
        String u = url.getText().toString().trim(), k = key.getText().toString().trim();
        store.save(u, k);
        checking = true;
        refresh();
        new Thread(() -> {
            Sender.Result r = Sender.check(u, k);
            String msg = (r.ok ? "✓ " : "✗ ") + r.message + "  (" + when.format(new Date()) + ")";
            store.setLastCheck(msg);
            checking = false;
            if (r.ok) runOnUiThread(() -> { startWatching(); checkInbox(); });
            else runOnUiThread(this::refresh);
        }).start();
    }

    /** Trial app only. */
    private void testPayment(int minutes) {
        String from = TestSms.phone(tester.getText().toString());
        int amount;
        try { amount = Integer.parseInt(testAmount.getText().toString().trim()); } catch (NumberFormatException e) { amount = 0; }
        if (from.isEmpty() || amount < 1) { testLine.setText("Enter an 11-digit number and an amount first."); return; }
        if (!store.configured()) { testLine.setText("Set up the link and key first."); return; }
        if (!store.enabled()) { testLine.setText("Switch sending on first."); return; }
        store.setTester(from);
        String trx = TestSms.newTrx(new java.util.Random());
        if (minutes == 0) TestReceiver.send(this, amount, from, trx, null); else TestReceiver.later(this, minutes, amount, from, trx);
        getSystemService(ClipboardManager.class).setPrimaryClip(ClipData.newPlainText("TrxID", trx));
        testLine.setText("TrxID " + trx + " (copied), " + amount + " Tk from " + from + ".\n" + (minutes == 0 ? "Sent just now."
                : "Due at " + when.format(new Date(System.currentTimeMillis() + minutes * 60_000L)) + ". Lock the phone and watch the Payments tab.")
                + "\nRegister on the trial page with this TrxID and number.");
        refresh();
    }

    private void resendFailed() {
        int n = 0;
        for (JSONObject o : store.withStatus(Store.FAILED)) {
            long id = o.optLong("id");
            store.update(id, Store.WAITING, "Sending again");
            ForwardWorker.enqueue(this, id, o.optString("from"), o.optString("text"));
            n++;
        }
        store.setLastCheck(n == 0 ? "Nothing failed." : "Sending " + n + " again.");
        refresh();
    }

    private void refresh() {
        boolean sms = hasSms();
        allowSms.setVisibility(sms ? View.GONE : View.VISIBLE);
        allowNotes.setVisibility(Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED ? View.VISIBLE : View.GONE);
        PowerManager pm = getSystemService(PowerManager.class);
        allowBattery.setVisibility(pm != null && pm.isIgnoringBatteryOptimizations(getPackageName()) ? View.GONE : View.VISIBLE);
        allowWake.setVisibility(WakeService.allowed(this) ? View.GONE : View.VISIBLE);
        if (!store.log().contentEquals(logView.getText())) logView.setText(store.log());
        if (onOff.isChecked() != store.enabled()) onOff.setChecked(store.enabled());

        if (!store.configured()) setStatus("Not set up: paste the link and the key below", AMBER);
        else if (!sms) setStatus("Off: this app can't read SMS yet", RED);
        else if (!store.enabled()) setStatus("Off: switched off", AMBER);
        else if (!WakeService.allowed(this)) setStatus("On, but this phone may delay payments. Tap Allow notification access", AMBER);
        else if (allowBattery.getVisibility() == View.VISIBLE) setStatus("On, but this phone may delay payments. Tap Allow running in the background", AMBER);
        else setStatus("On: payment SMS go to the sheet", GREEN);
        long ls = store.lastScan();
        scanLine.setText(ls == 0 ? "" : "Inbox last checked " + when.format(new Date(ls)) + ". The app checks every minute.");
        checkResult.setText(checking ? "Checking…" : store.lastCheck());

        resend.setVisibility(store.withStatus(Store.FAILED).isEmpty() ? View.GONE : View.VISIBLE);
        list.removeAllViews();
        JSONArray items = store.items();
        if (items.length() == 0) list.addView(text("None yet. They appear here as bKash payment SMS arrive.", 14, false));
        for (int i = 0; i < items.length(); i++) {
            JSONObject o = items.optJSONObject(i);
            if (o == null) continue;
            String st = o.optString("status");
            String mark = Store.SENT.equals(st) ? "✓ Sent" : Store.FAILED.equals(st) ? "✗ Not sent" : "… Waiting";
            int colr = Store.SENT.equals(st) ? GREEN : Store.FAILED.equals(st) ? RED : AMBER;
            String amount = o.optString("amount");
            TextView head = text((amount.isEmpty() ? "" : "Tk " + amount + "   ") + o.optString("trx"), 16, true);
            head.setPadding(0, dp(12), 0, 0);
            list.addView(head);
            TextView line = text(mark + "  ·  " + when.format(new Date(o.optLong("id"))) + "\n" + o.optString("msg"), 14, false);
            line.setTextColor(colr);
            list.addView(line);
        }
    }

    private boolean hasSms() {
        return checkSelfPermission(Manifest.permission.RECEIVE_SMS) == PackageManager.PERMISSION_GRANTED
                && checkSelfPermission(Manifest.permission.READ_SMS) == PackageManager.PERMISSION_GRANTED;
    }

    private void setStatus(String s, int color) { status.setText(s); status.setTextColor(color); }

    private void paste(EditText target) {
        ClipboardManager cm = getSystemService(ClipboardManager.class);
        ClipData clip = cm == null ? null : cm.getPrimaryClip();
        if (clip != null && clip.getItemCount() > 0 && clip.getItemAt(0).getText() != null) {
            target.setText(clip.getItemAt(0).getText().toString().trim());
        }
    }

    private TextView text(String s, int sp, boolean bold) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        t.setPadding(0, dp(4), 0, dp(4));
        return t;
    }

    private TextView heading(String s) {
        TextView t = text(s, 20, true);
        t.setPadding(0, dp(24), 0, dp(4));
        return t;
    }

    private Button button(String s, View.OnClickListener l) {
        Button b = new Button(this);
        b.setText(s);
        b.setAllCaps(false);
        b.setOnClickListener(l);
        return b;
    }

    private EditText field(int type) {
        EditText e = new EditText(this);
        e.setInputType(type);
        e.setSingleLine(true);
        return e;
    }

    private LinearLayout row(View main, View side) {
        LinearLayout r = new LinearLayout(this);
        r.setOrientation(LinearLayout.HORIZONTAL);
        r.setGravity(Gravity.CENTER_VERTICAL);
        r.addView(main, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        r.addView(side);
        return r;
    }

    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }
}
