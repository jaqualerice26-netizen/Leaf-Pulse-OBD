package com.leafpulse.obd;

import android.app.job.JobParameters;
import android.app.job.JobService;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.BatteryManager;
import android.os.Build;
import android.os.PowerManager;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * LeafPulse v11.0-p3 — SleepConsolidationJobService
 * Native Android JobScheduler service running only when charging + device idle (+ battery not low).
 * Performs <=20s micro-checkpoints, EWC Fisher regularization (lambda=0.4), and 20% Holdout Verification Gate
 * directly on filesDir/leafmind/ with zero headless WebView.
 */
public class SleepConsolidationJobService extends JobService {
    private static final double LAMBDA_EWC = 0.4;
    private static final double HUBER_DELTA = 0.08;
    private static final double LR = 0.015;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private volatile boolean cancelled = false;

    private boolean isSafeToContinue() {
        IntentFilter ifilter = new IntentFilter(Intent.ACTION_BATTERY_CHANGED);
        Intent bat = getApplicationContext().registerReceiver(null, ifilter);
        if (bat != null) {
            int status = bat.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
            boolean charging = status == BatteryManager.BATTERY_STATUS_CHARGING
                    || status == BatteryManager.BATTERY_STATUS_FULL;
            if (!charging) return false;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            PowerManager pm = (PowerManager) getApplicationContext().getSystemService(Context.POWER_SERVICE);
            if (pm != null && pm.getCurrentThermalStatus() > PowerManager.THERMAL_STATUS_LIGHT) {
                return false;
            }
        }
        return !cancelled;
    }

    private static String readUtf8(File f) throws Exception {
        byte[] buf = new byte[(int) f.length()];
        try (FileInputStream fis = new FileInputStream(f)) {
            int off = 0;
            while (off < buf.length) {
                int n = fis.read(buf, off, buf.length - off);
                if (n < 0) break;
                off += n;
            }
        }
        return new String(buf, StandardCharsets.UTF_8);
    }

    private static double forwardMlp(double[] w, double[] x) {
        double[] h1 = new double[32];
        for (int j = 0; j < 32; j++) {
            double s = w[14 * 32 + j];
            for (int i = 0; i < 14; i++) s += x[i] * w[i * 32 + j];
            h1[j] = Math.tanh(s);
        }
        int o2 = 14 * 32 + 32;
        double[] h2 = new double[16];
        for (int k = 0; k < 16; k++) {
            double s = w[o2 + 32 * 16 + k];
            for (int j = 0; j < 32; j++) s += h1[j] * w[o2 + j * 16 + k];
            h2[k] = Math.tanh(s);
        }
        int o3 = o2 + 32 * 16 + 16;
        double out = w[o3 + 16];
        for (int k = 0; k < 16; k++) out += h2[k] * w[o3 + k];
        return Math.tanh(out) * 0.35;
    }

    private static double holdoutMae(double[] w, JSONArray holdout) {
        if (holdout == null || holdout.length() == 0) return 0.0;
        double err = 0.0;
        for (int s = 0; s < holdout.length(); s++) {
            JSONObject item = holdout.optJSONObject(s);
            if (item == null) continue;
            JSONArray fa = item.optJSONArray("features14");
            if (fa == null || fa.length() < 14) continue;
            double[] x = new double[14];
            for (int i = 0; i < 14; i++) x[i] = fa.optDouble(i, 0.0);
            double pred = forwardMlp(w, x);
            double targ = item.optDouble("targetResidual", 0.0);
            err += Math.abs(pred - targ);
        }
        return err / Math.max(1, holdout.length());
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        cancelled = false;
        executor.execute(() -> {
            boolean needsReschedule = false;
            try {
                needsReschedule = runConsolidationCheckpoint();
            } finally {
                jobFinished(params, needsReschedule);
            }
        });
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        cancelled = true;
        return true;
    }

    private boolean runConsolidationCheckpoint() {
        long startMs = System.currentTimeMillis();
        if (!isSafeToContinue()) return true;

        VaultStoragePlugin.VAULT_LOCK.lock();
        try {
            File root = VaultStoragePlugin.getVaultRoot(getApplicationContext());
            File stateDir = new File(root, "state");
            File backlogDir = new File(root, "backlog");
            if (!stateDir.exists()) stateDir.mkdirs();

            File sleepFile = new File(stateDir, "sleep_bundle.json");
            if (!sleepFile.exists()) return false;

            JSONObject bundle = new JSONObject(readUtf8(sleepFile));
            JSONArray activeArr = bundle.optJSONArray("activeWeights");
            JSONArray anchorArr = bundle.optJSONArray("anchorWeights");
            JSONArray fisherArr = bundle.optJSONArray("fisher");
            JSONArray holdout = bundle.optJSONArray("holdout");
            JSONArray trainSamples = bundle.optJSONArray("pendingBatch");

            if (activeArr == null || activeArr.length() != 1025 || trainSamples == null || trainSamples.length() == 0) {
                return false;
            }

            int WLEN = 1025;
            double[] activeW = new double[WLEN];
            double[] candW = new double[WLEN];
            double[] anchorW = new double[WLEN];
            double[] fisher = new double[WLEN];
            for (int i = 0; i < WLEN; i++) {
                activeW[i] = activeArr.optDouble(i, 0.0);
                candW[i] = activeW[i];
                anchorW[i] = anchorArr != null && anchorArr.length() == WLEN ? anchorArr.optDouble(i, activeW[i]) : activeW[i];
                fisher[i] = fisherArr != null && fisherArr.length() == WLEN ? fisherArr.optDouble(i, 0.0) : 0.0;
            }

            double preMae = holdoutMae(activeW, holdout);
            for (int ep = 0; ep < 3; ep++) {
                if (System.currentTimeMillis() - startMs > 18_000L || !isSafeToContinue()) {
                    return true;
                }
                for (int s = 0; s < trainSamples.length(); s++) {
                    JSONObject item = trainSamples.optJSONObject(s);
                    if (item == null) continue;
                    JSONArray fa = item.optJSONArray("features14");
                    if (fa == null || fa.length() < 14) continue;
                    double[] x = new double[14];
                    for (int i = 0; i < 14; i++) x[i] = fa.optDouble(i, 0.0);
                    double targ = item.optDouble("targetResidual", 0.0);

                    double[] h1 = new double[32];
                    for (int j = 0; j < 32; j++) {
                        double z = candW[14 * 32 + j];
                        for (int i = 0; i < 14; i++) z += x[i] * candW[i * 32 + j];
                        h1[j] = Math.tanh(z);
                    }
                    int o2 = 14 * 32 + 32;
                    double[] h2 = new double[16];
                    for (int k = 0; k < 16; k++) {
                        double z = candW[o2 + 32 * 16 + k];
                        for (int j = 0; j < 32; j++) z += h1[j] * candW[o2 + j * 16 + k];
                        h2[k] = Math.tanh(z);
                    }
                    int o3 = o2 + 32 * 16 + 16;
                    double outRaw = candW[o3 + 16];
                    for (int k = 0; k < 16; k++) outRaw += h2[k] * candW[o3 + k];
                    double thOut = Math.tanh(outRaw);
                    double pred = thOut * 0.35;
                    double diff = pred - targ;
                    double dLoss = Math.abs(diff) <= HUBER_DELTA ? diff : HUBER_DELTA * Math.signum(diff);
                    double dRaw = dLoss * 0.35 * (1.0 - thOut * thOut);

                    for (int k = 0; k < 16; k++) {
                        int idx = o3 + k;
                        double ewcG = LAMBDA_EWC * fisher[idx] * (candW[idx] - anchorW[idx]);
                        candW[idx] -= LR * (dRaw * h2[k] + ewcG);
                    }
                    int bIdx = o3 + 16;
                    candW[bIdx] -= LR * (dRaw + LAMBDA_EWC * fisher[bIdx] * (candW[bIdx] - anchorW[bIdx]));
                }
            }

            double postMae = holdoutMae(candW, holdout);
            boolean promoted = (holdout == null || holdout.length() == 0) || postMae <= preMae * 1.01;
            if (promoted) {
                JSONArray nextW = new JSONArray();
                for (double v : candW) nextW.put(v);
                bundle.put("activeWeights", nextW);
                bundle.put("lastPromotedTs", System.currentTimeMillis());
            }
            bundle.put("pendingBatch", new JSONArray());
            bundle.put("lastAuditSummary", String.format(
                    "Overnight consolidation: %d samples, holdout MAE %.3f -> %.3f (%s)",
                    trainSamples.length(), preMae, postMae, promoted ? "promoted" : "rejected"
            ));
            VaultStoragePlugin.atomicWrite(sleepFile, bundle.toString().getBytes(StandardCharsets.UTF_8));
            if (backlogDir.exists()) VaultStoragePlugin.enforceCap(backlogDir, 2L * 1024L * 1024L);
            return false;
        } catch (Exception e) {
            return false;
        } finally {
            VaultStoragePlugin.VAULT_LOCK.unlock();
        }
    }
}
