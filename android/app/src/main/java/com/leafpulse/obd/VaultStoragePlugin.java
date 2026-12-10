package com.leafpulse.obd;

import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.os.Build;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.locks.ReentrantLock;

/**
 * LeafPulse v11.0-p3 — VaultStoragePlugin
 * Atomic, ReentrantLock-synchronized persistent storage under filesDir/leafmind/
 * with hard per-compartment dynamic caps, 2-generation backup ring, and JobScheduler Sleep trigger.
 */
@CapacitorPlugin(name = "VaultStorage")
public class VaultStoragePlugin extends Plugin {
    static final ReentrantLock VAULT_LOCK = new ReentrantLock(true);
    private static final int SLEEP_JOB_ID = 1103;
    private static final Map<String, Long> CAPS = new HashMap<>();

    static {
        CAPS.put("backlog", 2L * 1024L * 1024L);
        CAPS.put("reflections", 2L * 1024L * 1024L);
        CAPS.put("state", 5L * 1024L * 1024L);
        CAPS.put("history", 15L * 1024L * 1024L);
    }

    static File getVaultRoot(Context ctx) {
        File dir = new File(ctx.getFilesDir(), "leafmind");
        if (!dir.exists()) dir.mkdirs();
        return dir;
    }

    private static String sanitizeSeg(String s) {
        return s == null ? "" : s.replaceAll("[^a-zA-Z0-9._-]", "_");
    }

    static void atomicWrite(File target, byte[] data) throws Exception {
        File parent = target.getParentFile();
        if (parent != null && !parent.exists()) parent.mkdirs();

        if (target.exists()) {
            File bak1 = new File(target.getAbsolutePath() + ".bak1");
            File bak2 = new File(target.getAbsolutePath() + ".bak2");
            if (bak1.exists()) {
                if (bak2.exists()) bak2.delete();
                bak1.renameTo(bak2);
            }
            copyFile(target, bak1);
        }

        File tmp = new File(target.getAbsolutePath() + ".tmp");
        try (FileOutputStream fos = new FileOutputStream(tmp)) {
            fos.write(data);
            fos.flush();
            fos.getFD().sync();
        }
        if (target.exists()) target.delete();
        if (!tmp.renameTo(target)) {
            copyFile(tmp, target);
            tmp.delete();
        }
    }

    private static void copyFile(File src, File dst) throws Exception {
        try (FileInputStream in = new FileInputStream(src);
             FileOutputStream out = new FileOutputStream(dst)) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) >= 0) out.write(buf, 0, n);
            out.flush();
        }
    }

    static long dirSize(File dir) {
        if (!dir.exists()) return 0L;
        long total = 0L;
        File[] files = dir.listFiles();
        if (files == null) return 0L;
        for (File f : files) {
            if (f.isFile() && !f.getName().endsWith(".tmp")) total += f.length();
        }
        return total;
    }

    static void enforceCap(File compDir, long maxBytes) {
        File[] files = compDir.listFiles();
        if (files == null) return;
        Arrays.sort(files, Comparator.comparingLong(File::lastModified));
        long total = dirSize(compDir);
        for (File f : files) {
            if (total <= maxBytes) break;
            if (f.isFile() && !f.getName().endsWith(".bak1") && !f.getName().endsWith(".bak2")) {
                long len = f.length();
                if (f.delete()) total -= len;
            }
        }
    }

    @PluginMethod
    public void put(PluginCall call) {
        String comp = call.getString("compartment", "state");
        String key = sanitizeSeg(call.getString("key", ""));
        String value = call.getString("value", "");
        if (!CAPS.containsKey(comp) || key.isEmpty()) {
            call.reject("Invalid compartment or key");
            return;
        }
        VAULT_LOCK.lock();
        try {
            File compDir = new File(getVaultRoot(getContext()), comp);
            if (!compDir.exists()) compDir.mkdirs();
            File target = new File(compDir, key + ".json");
            byte[] bytes = value.getBytes(StandardCharsets.UTF_8);
            atomicWrite(target, bytes);
            enforceCap(compDir, CAPS.get(comp));
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("bytes", bytes.length);
            ret.put("compartmentBytes", dirSize(compDir));
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Vault put failed: " + e.getMessage());
        } finally {
            VAULT_LOCK.unlock();
        }
    }

    @PluginMethod
    public void get(PluginCall call) {
        String comp = call.getString("compartment", "state");
        String key = sanitizeSeg(call.getString("key", ""));
        if (!CAPS.containsKey(comp) || key.isEmpty()) {
            call.reject("Invalid compartment or key");
            return;
        }
        VAULT_LOCK.lock();
        try {
            File compDir = new File(getVaultRoot(getContext()), comp);
            File target = new File(compDir, key + ".json");
            if (!target.exists()) target = new File(compDir, key + ".json.bak1");
            if (!target.exists()) {
                JSObject ret = new JSObject();
                ret.put("found", false);
                ret.put("value", (String) null);
                call.resolve(ret);
                return;
            }
            byte[] data = new byte[(int) target.length()];
            try (FileInputStream fis = new FileInputStream(target)) {
                int off = 0;
                while (off < data.length) {
                    int n = fis.read(data, off, data.length - off);
                    if (n < 0) break;
                    off += n;
                }
            }
            JSObject ret = new JSObject();
            ret.put("found", true);
            ret.put("value", new String(data, StandardCharsets.UTF_8));
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Vault get failed: " + e.getMessage());
        } finally {
            VAULT_LOCK.unlock();
        }
    }

    @PluginMethod
    public void stats(PluginCall call) {
        VAULT_LOCK.lock();
        try {
            File root = getVaultRoot(getContext());
            JSObject ret = new JSObject();
            for (String comp : CAPS.keySet()) {
                ret.put(comp + "Bytes", dirSize(new File(root, comp)));
                ret.put(comp + "CapBytes", CAPS.get(comp));
            }
            call.resolve(ret);
        } catch (Throwable t) {
            call.reject("Vault stats failed: " + t.getMessage());
        } finally {
            VAULT_LOCK.unlock();
        }
    }

    @PluginMethod
    public void scheduleSleepConsolidation(PluginCall call) {
        String cadence = call.getString("cadence", "auto");
        JobScheduler scheduler = (JobScheduler) getContext().getSystemService(Context.JOB_SCHEDULER_SERVICE);
        if (scheduler == null) {
            JSObject ret = new JSObject();
            ret.put("scheduled", false);
            call.resolve(ret);
            return;
        }
        if ("paused".equals(cadence)) {
            scheduler.cancel(SLEEP_JOB_ID);
            JSObject ret = new JSObject();
            ret.put("scheduled", false);
            ret.put("cadence", "paused");
            call.resolve(ret);
            return;
        }

        ComponentName cn = new ComponentName(getContext(), SleepConsolidationJobService.class);
        JobInfo.Builder jb = new JobInfo.Builder(SLEEP_JOB_ID, cn)
                .setRequiresCharging(true)
                .setRequiresDeviceIdle(true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            jb.setRequiresBatteryNotLow(true);
        }
        long delayMs = 0L;
        if ("1h".equals(cadence)) delayMs = 3_600_000L;
        else if ("2h".equals(cadence)) delayMs = 7_200_000L;
        else if ("nightly".equals(cadence)) delayMs = 21_600_000L;
        if (delayMs > 0L) jb.setMinimumLatency(delayMs);

        int res = scheduler.schedule(jb.build());
        JSObject ret = new JSObject();
        ret.put("scheduled", res == JobScheduler.RESULT_SUCCESS);
        ret.put("cadence", cadence);
        call.resolve(ret);
    }
}
