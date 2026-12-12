package com.leafpulse.obd;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;

/**
 * LeafPulse Background Continuity Foreground Service.
 * Keeps Bluetooth LE/Classic sockets, GPS/Barometer trip capture, and JS polling alive
 * when the screen locks or the driver switches to Navigation / Media apps.
 */
public class LeafKeepAliveService extends Service {
    public static final String CHANNEL_ID = "leafpulse_continuity";
    public static final int NOTIF_ID = 4091;

    public static final String ACTION_START = "com.leafpulse.obd.KEEPALIVE_START";
    public static final String ACTION_UPDATE = "com.leafpulse.obd.KEEPALIVE_UPDATE";
    public static final String ACTION_STOP = "com.leafpulse.obd.KEEPALIVE_STOP";

    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_TEXT = "text";

    private PowerManager.WakeLock wakeLock;
    private String currentTitle = "LeafPulse Continuity Active";
    private String currentText = "Maintaining OBD link & odometer trip memory in background";

    @Override
    public void onCreate() {
        super.onCreate();
        ensureChannel();
        acquireWakeLockSafe();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : ACTION_START;
        if (ACTION_STOP.equals(action)) {
            stopSelfCleanly();
            return START_NOT_STICKY;
        }

        if (intent != null) {
            String t = intent.getStringExtra(EXTRA_TITLE);
            String b = intent.getStringExtra(EXTRA_TEXT);
            if (t != null && !t.trim().isEmpty()) currentTitle = t.trim();
            if (b != null && !b.trim().isEmpty()) currentText = b.trim();
        }

        acquireWakeLockSafe();
        Notification notif = buildNotification(currentTitle, currentText);
        if (ACTION_UPDATE.equals(action)) {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.notify(NOTIF_ID, notif);
        } else {
            startForegroundCompat(notif);
        }
        return START_STICKY;
    }

    private void startForegroundCompat(Notification notif) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            int combined = ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE
                    | ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION;
            try {
                startForeground(NOTIF_ID, notif, combined);
                return;
            } catch (SecurityException ignored) {
                // Fallback if user has not granted location permission yet
                try {
                    startForeground(NOTIF_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE);
                    return;
                } catch (SecurityException ignoredInner) {
                    // On Android 14/15, starting a typed FGS without runtime permissions throws SecurityException;
                    // stop cleanly rather than crashing the host app.
                    stopSelfCleanly();
                    return;
                } catch (Exception ignoredOther) {}
            }
        }
        try {
            startForeground(NOTIF_ID, notif);
        } catch (Exception ignored) {
            stopSelfCleanly();
        }
    }

    private void ensureChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            NotificationChannel existing = nm.getNotificationChannel(CHANNEL_ID);
            if (existing == null) {
                NotificationChannel ch = new NotificationChannel(
                        CHANNEL_ID,
                        "OBD Telemetry & Trip Continuity",
                        NotificationManager.IMPORTANCE_LOW
                );
                ch.setDescription("Keeps Bluetooth OBD connection and trip odometer tracking active in background.");
                ch.setShowBadge(false);
                ch.enableVibration(false);
                ch.setSound(null, null);
                nm.createNotificationChannel(ch);
            }
        }
    }

    private Notification buildNotification(String title, String text) {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            piFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent contentIntent = PendingIntent.getActivity(this, 0, openIntent, piFlags);

        int iconRes = getApplicationInfo().icon;
        if (iconRes == 0) iconRes = android.R.drawable.stat_sys_data_bluetooth;

        return new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(iconRes)
                .setContentTitle(title)
                .setContentText(text)
                .setContentIntent(contentIntent)
                .setOngoing(true)
                .setSilent(true)
                .setOnlyAlertOnce(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .setCategory(NotificationCompat.CATEGORY_SERVICE)
                .build();
    }

    private void acquireWakeLockSafe() {
        try {
            if (wakeLock == null) {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "leafpulse:keepalive");
                    wakeLock.setReferenceCounted(false);
                }
            }
            if (wakeLock != null && !wakeLock.isHeld()) {
                // Acquire for up to 6 hours, refreshed on status updates
                wakeLock.acquire(6L * 60L * 60L * 1000L);
            }
        } catch (Exception ignored) {}
    }

    private void stopSelfCleanly() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE);
            } else {
                stopForeground(true);
            }
        } catch (Exception ignored) {}
        releaseWakeLockSafe();
        stopSelf();
    }

    private void releaseWakeLockSafe() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Exception ignored) {}
    }

    @Override
    public void onDestroy() {
        releaseWakeLockSafe();
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
