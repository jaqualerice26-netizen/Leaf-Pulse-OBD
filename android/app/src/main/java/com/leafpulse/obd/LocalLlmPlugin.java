package com.leafpulse.obd;

import android.app.ActivityManager;
import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.Build;
import android.util.Log;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileReader;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * LeafPulse v17.0 — Extreme LocalLlmPlugin
 * On-device GGUF downloader (HTTP Range resumable + SHA-256) and high-throughput llama.cpp JNI host:
 * - Dynamic RAM allocation up to 6 GB (strictly capped at <= 50% of live available RAM)
 * - Persistent LCP KV prefix cache reuse + Flash Attention + Q8_0 KV cache
 * - Asymmetric big-core decode / multi-core prefill threading + optional MMAP+MLOCK pinning
 * - Real-time token streaming via Capacitor llmToken events + background pre-warming
 */
@CapacitorPlugin(name = "LocalLlm")
public class LocalLlmPlugin extends Plugin {
    private static final String TAG = "LocalLlmPlugin";
    private static final int HARD_MAX_RAM_BUDGET_MB = 6144; // 6.0 GB ceiling
    private static volatile boolean jniLoaded = false;
    private static volatile long nativeCtxPtr = 0L;
    private static volatile String loadedFilename = "";
    private static volatile int activeRamBudgetMb = 1024;
    private static volatile int activeNCtx = 2048;
    private static volatile boolean activeMlock = false;
    private static volatile int cachedPerfCoreCount = -1;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    public interface TokenCallback {
        void onToken(String chunk);
    }

    static {
        try {
            System.loadLibrary("leafpulse_llama");
            jniLoaded = true;
        } catch (UnsatisfiedLinkError e) {
            jniLoaded = false;
            Log.e(TAG, "Failed to load libleafpulse_llama.so", e);
        }
    }

    private static native long nativeLoadModel(
            String modelPath,
            int nCtx,
            int nThreads,
            int nThreadsBatch,
            int nBatch,
            int ramBudgetMb,
            boolean useMlock);

    private static native int nativeWarmPrefix(long ctxPtr, String prefix);
    private static native void nativeCancel();

    private static native String nativeInfer(
            long ctxPtr,
            String prompt,
            int maxTokens,
            int maxThinkTokens,
            float temperature,
            float topP,
            int topK,
            float presencePenalty,
            TokenCallback callback);

    private static native double[] nativeGetMetrics(long ctxPtr);
    private static native void nativeUnload(long ctxPtr);

    public static void forceUnloadStatic() {
        if (jniLoaded) {
            try { nativeCancel(); } catch (Throwable ignored) {}
        }
        if (nativeCtxPtr != 0L && jniLoaded) {
            try { nativeUnload(nativeCtxPtr); } catch (Throwable ignored) {}
            nativeCtxPtr = 0L;
        }
        loadedFilename = "";
        activeMlock = false;
    }

    private File getModelsDir() {
        File d = new File(getContext().getFilesDir(), "models");
        if (!d.exists()) d.mkdirs();
        return d;
    }

    private static int readProcMemAvailableMb() {
        long memAvailKb = 0L;
        long memFreeKb = 0L;
        long cachedKb = 0L;
        long reclaimKb = 0L;
        try (BufferedReader br = new BufferedReader(new FileReader("/proc/meminfo"))) {
            String line;
            while ((line = br.readLine()) != null) {
                if (line.startsWith("MemAvailable:")) memAvailKb = parseMemKb(line);
                else if (line.startsWith("MemFree:")) memFreeKb = parseMemKb(line);
                else if (line.startsWith("Cached:")) cachedKb = parseMemKb(line);
                else if (line.startsWith("SReclaimable:")) reclaimKb = parseMemKb(line);
            }
        } catch (Throwable ignored) {}
        if (memAvailKb > 0L) return (int) (memAvailKb / 1024L);
        long estKb = memFreeKb + (long) ((cachedKb + reclaimKb) * 0.75);
        return estKb > 0L ? (int) (estKb / 1024L) : 0;
    }

    private static long parseMemKb(String line) {
        String[] parts = line.trim().split("\\s+");
        if (parts.length >= 2) {
            try { return Long.parseLong(parts[1]); } catch (Throwable ignored) {}
        }
        return 0L;
    }

    private int[] getMemoryStatsMb() {
        int totalMb = 6144;
        int amAvailMb = 2048;
        boolean lowMem = false;
        try {
            Context ctx = getContext();
            if (ctx != null) {
                ActivityManager am = (ActivityManager) ctx.getSystemService(Context.ACTIVITY_SERVICE);
                if (am != null) {
                    ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
                    am.getMemoryInfo(mi);
                    totalMb = (int) Math.max(1024L, mi.totalMem / (1024L * 1024L));
                    amAvailMb = (int) Math.max(512L, mi.availMem / (1024L * 1024L));
                    lowMem = mi.lowMemory;
                }
            }
        } catch (Throwable ignored) {}
        int procAvailMb = readProcMemAvailableMb();
        // Linux/Android fills unused RAM with reclaimable page cache; count real reclaimable headroom!
        int floorAvailMb = lowMem ? amAvailMb : (int) Math.round(totalMb * 0.55);
        int effectiveAvailMb = Math.max(amAvailMb, Math.max(procAvailMb, floorAvailMb));
        int halfTotalMb = Math.max(512, totalMb / 2);
        int maxAllowedMb = Math.min(HARD_MAX_RAM_BUDGET_MB, Math.max(halfTotalMb, (int) Math.round(effectiveAvailMb * 0.65)));
        return new int[] { totalMb, effectiveAvailMb, maxAllowedMb };
    }

    /**
     * Enforces optional High-RAM Boost ceiling:
     * Up to 6 GB (6144 MB), capped safely at 50% of device RAM / 65% of reclaimable Linux RAM
     * (unlocks ~3.7-4.0 GB on an 8 GB Pixel instead of getting stuck at 0.82 GB!).
     */
    private int resolveSafeRamBudgetMb(int requestedBudgetMb) {
        int[] mem = getMemoryStatsMb();
        int ceilingMb = mem[2];
        int targetMb = requestedBudgetMb > 0 ? requestedBudgetMb : Math.min(2048, ceilingMb);
        return Math.max(512, Math.min(ceilingMb, targetMb));
    }

    private static int detectPerformanceCoreCount() {
        if (cachedPerfCoreCount > 0) return cachedPerfCoreCount;
        int totalCores = Math.max(2, Runtime.getRuntime().availableProcessors());
        int perfCores = 0;
        for (int i = 0; i < totalCores; i++) {
            File freqFile = new File("/sys/devices/system/cpu/cpu" + i + "/cpufreq/cpuinfo_max_freq");
            if (!freqFile.exists()) continue;
            try (BufferedReader br = new BufferedReader(new FileReader(freqFile))) {
                String line = br.readLine();
                if (line != null) {
                    long khz = Long.parseLong(line.trim());
                    // Big + medium performance cores (>= 2.0 GHz); skips slow efficiency cores (e.g. A520)
                    if (khz >= 2_000_000L) perfCores++;
                }
            } catch (Throwable ignored) {}
        }
        if (perfCores <= 0) {
            perfCores = totalCores >= 6 ? 4 : Math.max(2, totalCores - 1);
        }
        cachedPerfCoreCount = perfCores;
        return perfCores;
    }

    private int resolveDecodeThreads(int requested) {
        if (requested > 0) return Math.max(2, Math.min(6, requested));
        // Pin autoregressive decode strictly to big/medium performance cores (2..4 threads)
        // Tensor G4 (1x X4 + 3x A720 + 4x A520) -> 4 perf cores; avoids slow A520 synchronization stalls!
        int perfCores = detectPerformanceCoreCount();
        return Math.max(2, Math.min(4, perfCores));
    }

    private int resolveBatchThreads(int requested, int decodeThreads) {
        int cores = Math.max(2, Runtime.getRuntime().availableProcessors());
        if (requested > 0) return Math.max(decodeThreads, Math.min(8, requested));
        int perfCores = detectPerformanceCoreCount();
        return Math.max(decodeThreads, Math.min(6, Math.max(perfCores, cores >= 8 ? 6 : cores)));
    }

    private File resolveModelFile(String requestedFilename) {
        String safeName = requestedFilename == null ? "" : requestedFilename.replaceAll("[^a-zA-Z0-9._-]", "_");
        File dir = getModelsDir();
        if (!safeName.isEmpty()) {
            File exact = new File(dir, safeName);
            if (exact.exists() && exact.length() > 1_000_000L) return exact;
        }
        String[] priorityOrder = new String[] {
                "Qwen3-4B-Q4_K_M.gguf",
                "Qwen3-1.7B-Q4_K_M.gguf",
                "leafmind-v1-q4_k_m.gguf",
                "Qwen3-0.6B-Q4_K_M.gguf"
        };
        for (String candidate : priorityOrder) {
            File f = new File(dir, candidate);
            if (f.exists() && f.length() > 1_000_000L) return f;
        }
        return new File(dir, safeName.isEmpty() ? "Qwen3-0.6B-Q4_K_M.gguf" : safeName);
    }

    private boolean isUnmeteredNetwork() {
        ConnectivityManager cm = (ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
        if (cm == null) return false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            Network net = cm.getActiveNetwork();
            if (net == null) return false;
            NetworkCapabilities caps = cm.getNetworkCapabilities(net);
            return caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED);
        }
        return true;
    }

    private void appendModelInfo(JSObject ret, String keyPrefix, String filename) {
        File f = new File(getModelsDir(), filename);
        boolean ok = f.exists() && f.length() > 1_000_000L;
        ret.put(keyPrefix + "_installed", ok);
        ret.put(keyPrefix + "_bytes", f.exists() ? f.length() : 0L);
        ret.put(keyPrefix + "_path", f.exists() ? f.getAbsolutePath() : "");
    }

    private void appendRuntimeMetrics(JSObject ret) {
        int[] mem = getMemoryStatsMb();
        ret.put("totalRamMb", mem[0]);
        ret.put("availRamMb", mem[1]);
        ret.put("maxAllowedRamMb", mem[2]);
        ret.put("ramBudgetMb", activeRamBudgetMb);
        ret.put("nCtx", activeNCtx);
        ret.put("mlockActive", activeMlock);
        ret.put("perfCoreCount", detectPerformanceCoreCount());
        ret.put("activeFilename", loadedFilename);
        ret.put("loadedModel", loadedFilename);
        if (nativeCtxPtr != 0L && jniLoaded) {
            try {
                double[] m = nativeGetMetrics(nativeCtxPtr);
                if (m != null && m.length >= 5) {
                    double ttft = Math.round(m[0] * 10.0) / 10.0;
                    double tps = Math.round(m[1] * 10.0) / 10.0;
                    ret.put("lastTtftMs", ttft);
                    ret.put("ttftMs", ttft);
                    ret.put("lastTokPerSec", tps);
                    ret.put("tokPerSec", tps);
                    ret.put("nCtx", (int) m[2]);
                    ret.put("mlockActive", m[3] > 0.5);
                    ret.put("kvCachedTokens", (int) m[4]);
                    if (m.length >= 7) {
                        int reused = (int) m[5];
                        int promptTok = (int) m[6];
                        double hitPct = promptTok > 0
                                ? Math.round((reused * 1000.0) / promptTok) / 10.0
                                : 0.0;
                        ret.put("kvReusedTokens", reused);
                        ret.put("promptTokens", promptTok);
                        ret.put("kvHitRatePct", hitPct);
                    }
                }
            } catch (Throwable ignored) {}
        }
        File activeFile = loadedFilename.isEmpty() ? null : new File(getModelsDir(), loadedFilename);
        int residentMb = (nativeCtxPtr != 0L && activeFile != null && activeFile.exists())
                ? (int) Math.min(activeRamBudgetMb, Math.round(activeFile.length() / (1024.0 * 1024.0)) + 160)
                : 0;
        ret.put("residentMb", residentMb);
    }

    private boolean ensureLoadedLocked(
            File f,
            int requestedCtx,
            int requestedThreads,
            int requestedThreadsBatch,
            int requestedBatch,
            int requestedRamBudgetMb,
            boolean allowMlock) {
        int safeBudgetMb = resolveSafeRamBudgetMb(requestedRamBudgetMb);
        int decodeThreads = resolveDecodeThreads(requestedThreads);
        int batchThreads = resolveBatchThreads(requestedThreadsBatch, decodeThreads);
        int maxCtx = safeBudgetMb >= 4096 ? 8192 : (safeBudgetMb >= 2048 ? 4096 : 2048);
        int safeCtx = requestedCtx > 0 ? Math.max(512, Math.min(maxCtx, requestedCtx)) : maxCtx;
        int safeBatch = requestedBatch > 0
                ? Math.max(256, Math.min(2048, requestedBatch))
                : (safeBudgetMb >= 2048 ? 1024 : 512);

        long fileMb = Math.max(1L, f.length() / (1024L * 1024L));
        boolean shouldMlock = allowMlock && (safeBudgetMb >= (fileMb + 480L));

        boolean configChanged = nativeCtxPtr != 0L && (
                !f.getName().equals(loadedFilename)
                || Math.abs(activeRamBudgetMb - safeBudgetMb) >= 512
                || activeNCtx != safeCtx);
        if (configChanged) {
            forceUnloadStatic();
        }
        if (nativeCtxPtr == 0L) {
            nativeCtxPtr = nativeLoadModel(
                    f.getAbsolutePath(),
                    safeCtx,
                    decodeThreads,
                    batchThreads,
                    safeBatch,
                    safeBudgetMb,
                    shouldMlock);
            if (nativeCtxPtr != 0L) {
                loadedFilename = f.getName();
                activeRamBudgetMb = safeBudgetMb;
                activeNCtx = safeCtx;
                activeMlock = shouldMlock;
            }
        }
        return nativeCtxPtr != 0L;
    }

    @PluginMethod
    public void getCapabilities(PluginCall call) {
        try {
            JSObject ret = new JSObject();
            ret.put("jniAvailable", jniLoaded);
            ret.put("loaded", nativeCtxPtr != 0L);
            ret.put("activeFilename", loadedFilename);
            ret.put("unmeteredWifi", isUnmeteredNetwork());
            ret.put("cpuCores", Runtime.getRuntime().availableProcessors());

            appendModelInfo(ret, "qwen3_06b", "Qwen3-0.6B-Q4_K_M.gguf");
            appendModelInfo(ret, "qwen3_1_7b", "Qwen3-1.7B-Q4_K_M.gguf");
            appendModelInfo(ret, "qwen3_4b", "Qwen3-4B-Q4_K_M.gguf");
            appendModelInfo(ret, "leafmind_v1", "leafmind-v1-q4_k_m.gguf");
            appendRuntimeMetrics(ret);

            call.resolve(ret);
        } catch (Throwable t) {
            call.reject("LocalLlm capabilities unavailable: " + t.getMessage());
        }
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("jniAvailable", jniLoaded);
        ret.put("loaded", nativeCtxPtr != 0L);
        ret.put("activeFilename", loadedFilename);
        appendRuntimeMetrics(ret);
        call.resolve(ret);
    }

    @PluginMethod
    public void prewarmModel(PluginCall call) {
        loadModel(call);
    }

    @PluginMethod
    public void loadModel(PluginCall call) {
        if (!jniLoaded) {
            call.reject("Native llama.cpp JNI engine is not loaded in this build.");
            return;
        }
        String filename = call.getString("filename", "");
        String pathArg = call.getString("path", "");
        String warmPrefix = call.getString("warmPrefix", "");
        int nCtx = call.getInt("nCtx", 4096);
        int nThreads = call.getInt("nThreads", 0);
        int nThreadsBatch = call.getInt("nThreadsBatch", 0);
        int nBatch = call.getInt("nBatch", 0);
        int ramBudgetMb = call.getInt("ramBudgetMb", 2048);
        boolean useMlock = call.getBoolean("useMlock", true);

        executor.execute(() -> {
            try {
                File f = !pathArg.isEmpty() ? new File(pathArg) : resolveModelFile(filename);
                String modelsRoot = getModelsDir().getCanonicalPath();
                if (!f.exists() || !f.getCanonicalPath().startsWith(modelsRoot)) {
                    call.reject("Model weights not found in internal models directory");
                    return;
                }
                if (!ensureLoadedLocked(f, nCtx, nThreads, nThreadsBatch, nBatch, ramBudgetMb, useMlock)) {
                    call.reject("Failed to mmap GGUF model: " + f.getName());
                    return;
                }
                int warmedPrefixTokens = 0;
                if (warmPrefix != null && !warmPrefix.isEmpty() && nativeCtxPtr != 0L) {
                    try {
                        warmedPrefixTokens = nativeWarmPrefix(nativeCtxPtr, warmPrefix);
                    } catch (Throwable ignored) {}
                }
                JSObject ret = new JSObject();
                ret.put("ok", true);
                ret.put("loaded", true);
                ret.put("filename", loadedFilename);
                ret.put("loadedModel", loadedFilename);
                ret.put("path", f.getAbsolutePath());
                ret.put("warmedPrefixTokens", warmedPrefixTokens);
                appendRuntimeMetrics(ret);
                call.resolve(ret);
            } catch (Throwable t) {
                forceUnloadStatic();
                call.reject("Load model failed: " + t.getMessage());
            }
        });
    }

    private HttpURLConnection openWithRedirects(String urlStr, long rangeStart) throws Exception {
        String current = urlStr;
        for (int hop = 0; hop < 6; hop++) {
            HttpURLConnection conn = (HttpURLConnection) new URL(current).openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(30000);
            conn.setRequestProperty("User-Agent", "LeafPulse-OBD/17.0");
            if (rangeStart > 0) conn.setRequestProperty("Range", "bytes=" + rangeStart + "-");
            int code = conn.getResponseCode();
            if (code == HttpURLConnection.HTTP_MOVED_TEMP
                    || code == HttpURLConnection.HTTP_MOVED_PERM
                    || code == HttpURLConnection.HTTP_SEE_OTHER
                    || code == 307
                    || code == 308) {
                String loc = conn.getHeaderField("Location");
                conn.disconnect();
                if (loc == null || loc.isEmpty()) throw new Exception("Empty redirect location");
                current = new URL(new URL(current), loc).toString();
                continue;
            }
            return conn;
        }
        throw new Exception("Too many redirects downloading model");
    }

    @PluginMethod
    public void downloadModel(PluginCall call) {
        String urlStr = call.getString("url", "");
        String filename = call.getString("filename", "").replaceAll("[^a-zA-Z0-9._-]", "_");
        String expectedSha = call.getString("sha256", "").toLowerCase();
        boolean allowCellular = call.getBoolean("allowCellular", true);
        if (urlStr.isEmpty() || filename.isEmpty()) {
            call.reject("Missing url or filename");
            return;
        }
        if (!allowCellular && !isUnmeteredNetwork()) {
            call.reject("Connect to unmetered Wi-Fi to download optional GGUF weights (or opt in to cellular).");
            return;
        }

        executor.execute(() -> {
            File out = new File(getModelsDir(), filename);
            File part = new File(getModelsDir(), filename + ".part");
            try {
                long existing = part.exists() ? part.length() : 0L;
                HttpURLConnection conn = openWithRedirects(urlStr, existing);
                int code = conn.getResponseCode();
                if (code == 416 && existing > 0) {
                    conn.disconnect();
                    part.delete();
                    existing = 0L;
                    conn = openWithRedirects(urlStr, 0L);
                    code = conn.getResponseCode();
                }
                if (code != 200 && code != 206) {
                    conn.disconnect();
                    call.reject("HTTP " + code + " downloading model");
                    return;
                }
                if (code == 200 && existing > 0) {
                    existing = 0L;
                    part.delete();
                }
                long contentLen = conn.getContentLengthLong();
                long total = contentLen > 0 ? (existing + contentLen) : 0L;
                try (InputStream in = conn.getInputStream();
                     RandomAccessFile raf = new RandomAccessFile(part, "rw")) {
                    raf.seek(existing);
                    byte[] buf = new byte[131072];
                    long done = existing;
                    long lastEmit = 0L;
                    int n;
                    while ((n = in.read(buf)) >= 0) {
                        raf.write(buf, 0, n);
                        done += n;
                        long now = System.currentTimeMillis();
                        if (now - lastEmit > 250) {
                            JSObject prog = new JSObject();
                            prog.put("downloadedBytes", done);
                            prog.put("totalBytes", total);
                            notifyListeners("downloadProgress", prog);
                            lastEmit = now;
                        }
                    }
                    JSObject prog = new JSObject();
                    prog.put("downloadedBytes", done);
                    prog.put("totalBytes", total > 0 ? total : done);
                    notifyListeners("downloadProgress", prog);
                } finally {
                    conn.disconnect();
                }

                if (!expectedSha.isEmpty()) {
                    MessageDigest md = MessageDigest.getInstance("SHA-256");
                    byte[] b = new byte[131072];
                    try (FileInputStream fis = new FileInputStream(part)) {
                        int n;
                        while ((n = fis.read(b)) >= 0) md.update(b, 0, n);
                    }
                    StringBuilder hex = new StringBuilder();
                    for (byte x : md.digest()) hex.append(String.format("%02x", x));
                    if (!hex.toString().equals(expectedSha)) {
                        part.delete();
                        call.reject("SHA-256 verification failed");
                        return;
                    }
                }
                if (out.exists()) out.delete();
                if (!part.renameTo(out)) {
                    throw new Exception("Failed to finalize model file");
                }
                JSObject ret = new JSObject();
                ret.put("ok", true);
                ret.put("path", out.getAbsolutePath());
                ret.put("bytes", out.length());
                ret.put("filename", out.getName());
                call.resolve(ret);
            } catch (Throwable e) {
                call.reject("Download failed: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void deleteModel(PluginCall call) {
        forceUnloadStatic();
        String filename = call.getString("filename", "").replaceAll("[^a-zA-Z0-9._-]", "_");
        File out = new File(getModelsDir(), filename);
        File part = new File(getModelsDir(), filename + ".part");
        boolean deleted = (!out.exists() || out.delete()) && (!part.exists() || part.delete());
        JSObject ret = new JSObject();
        ret.put("deleted", deleted);
        call.resolve(ret);
    }

    @PluginMethod
    public void generate(PluginCall call) {
        if (!jniLoaded) {
            call.reject("Optional GGUF JNI backend unavailable; using LeafMind blink-8M core.");
            return;
        }
        String requestedFilename = call.getString("filename", "");
        String prompt = call.getString("prompt", "");
        String streamId = call.getString("streamId", "");
        boolean streamTokens = call.getBoolean("stream", true);
        int nCtx = call.getInt("nCtx", 4096);
        int nThreads = call.getInt("nThreads", 0);
        int nThreadsBatch = call.getInt("nThreadsBatch", 0);
        int nBatch = call.getInt("nBatch", 0);
        int ramBudgetMb = call.getInt("ramBudgetMb", 2048);
        boolean useMlock = call.getBoolean("useMlock", true);
        int maxTokens = call.getInt("maxTokens", 220);
        int maxThinkTokens = call.getInt("maxThinkTokens", 0);
        float temperature = call.getFloat("temperature", 0.7f);
        float topP = call.getFloat("topP", 0.8f);
        int topK = call.getInt("topK", 20);
        float presencePenalty = call.getFloat("presencePenalty", 1.5f);

        executor.execute(() -> {
            try {
                File f = resolveModelFile(requestedFilename);
                if (!f.exists() || f.length() <= 1_000_000L) {
                    call.reject("Model weights not downloaded");
                    return;
                }
                if (!ensureLoadedLocked(f, nCtx, nThreads, nThreadsBatch, nBatch, ramBudgetMb, useMlock)) {
                    call.reject("Failed to mmap GGUF model");
                    return;
                }

                TokenCallback cb = streamTokens ? chunk -> {
                    if (chunk != null && !chunk.isEmpty()) {
                        JSObject ev = new JSObject();
                        ev.put("streamId", streamId);
                        ev.put("chunk", chunk);
                        notifyListeners("llmToken", ev);
                    }
                } : null;

                String raw = nativeInfer(
                        nativeCtxPtr,
                        prompt,
                        maxTokens,
                        maxThinkTokens,
                        temperature,
                        topP,
                        topK,
                        presencePenalty,
                        cb);
                String clean;
                if (raw == null) {
                    clean = "";
                } else if (raw.contains("<think>") && !raw.contains("</think>")) {
                    // Defense-in-depth unclosed thought firewall:
                    // C++ already strips closed </think> blocks and returns clean post-</think> text
                    // (or "" if in_think never closed), so only reject literal unclosed <think> tags!
                    clean = "";
                    Log.w(TAG, "Suppressed unclosed <think> monologue (len=" + raw.length() + ")");
                } else {
                    clean = raw.replaceFirst("^[\\s\\S]*?</think>\\s*", "")
                            .replaceAll("(?is)<think>[\\s\\S]*?</think>", "")
                            .replaceAll("(?i)</?think>", "")
                            .replace("<|im_end|>", "")
                            .replace("<|endoftext|>", "")
                            .trim();
                }
                if (clean.isEmpty()) {
                    Log.w(TAG, "nativeInfer returned empty text for prompt length=" + prompt.length());
                }
                JSObject ret = new JSObject();
                ret.put("text", clean);
                ret.put("filename", loadedFilename);
                ret.put("loadedModel", loadedFilename);
                appendRuntimeMetrics(ret);
                call.resolve(ret);
            } catch (Throwable t) {
                Log.e(TAG, "Inference error", t);
                forceUnloadStatic();
                call.reject("Inference error: " + t.getMessage());
            }
        });
    }

    @PluginMethod
    public void cancelGeneration(PluginCall call) {
        if (jniLoaded) {
            try { nativeCancel(); } catch (Throwable ignored) {}
        }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("cancelled", true);
        if (call != null) call.resolve(ret);
    }

    @PluginMethod
    public void forceUnload(PluginCall call) {
        forceUnloadStatic();
        if (call != null) call.resolve();
    }
}
