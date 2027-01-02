package org.ndesc.nessxpay;

import android.content.ComponentName;
import android.content.Context;
import android.provider.Settings;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

/**
 * Android itself keeps a notification listener connected, and starts it again if it stops. That makes it
 * the strongest way to stay awake on phones that freeze apps (Tecno, Xiaomi, Oppo). Any new notification,
 * such as the SMS one, is only used as a signal to check the SMS inbox. Its contents are never read.
 */
public class WakeService extends NotificationListenerService {
    private static long last;

    static boolean allowed(Context c) {
        String on = Settings.Secure.getString(c.getContentResolver(), "enabled_notification_listeners");
        return on != null && on.contains(c.getPackageName() + "/");
    }

    @Override
    public void onListenerConnected() {
        new Store(this).log("Notification access connected");
        ListenerService.start(this);
        Outbox.now(this, "Notification access", null);
    }

    @Override
    public void onListenerDisconnected() {
        new Store(this).log("Notification access disconnected, asking Android to reconnect");
        requestRebind(new ComponentName(this, WakeService.class));
    }

    @Override
    public void onNotificationPosted(StatusBarNotification n) {
        if (n == null || getPackageName().equals(n.getPackageName())) return;
        long now = System.currentTimeMillis();
        if (now - last < 3_000) return;
        last = now;
        Outbox.now(this, "New notification", null);
    }
}
