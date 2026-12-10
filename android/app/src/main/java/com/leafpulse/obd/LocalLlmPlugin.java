package com.leafpulse.obd;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.Build;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * LeafPulse v11.0-p4 — LocalLlmPlugin
 * Optional Tier 1-4 on-device GGUF downloader (HTTP Range resumable + unmetered Wi-Fi guard + SHA-256)
 * and llama.cpp JNI lifecycle host with forceUnload() on onTrimMemory / thermal / driving.
 */
@CapacitorPlugin(name = "LocalLlm")
public class LocalLlmPlugin extends Plugin {
    private static volatile boolean jniLoaded = false;
    private static volatile long nativeCtxPtr = 0L;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    static {
        try {
            System.loadLibrary("leafpulse_llama");
            jniLoaded = true;
        } catch (UnsatisfiedLinkError ignored) {
            jniLoaded = false;
        }
    }

    private static native long nativeLoadModel(String modelPath, int nCtx, int nThreads);
    private static native String nativeInfer(long ctxPtr, String prompt, int maxTokens);
    private static native void nativeUnload(long ctxPtr);

    public static void forceUnloadStatic() {
        if (nativeCtxPtr != 0L && jniLoaded) {
            try { nativeUnload(nativeCtxPtr); } catch (Throwable ignored) {}
            nativeCtxPtr = 0L;
        }
    }

    private File getModelsDir() {
        File d = new File(getContext().getFilesDir(), "models");
        if (!d.exists()) d.mkdirs();
        return d;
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

    @PluginMethod
    public void getCapabilities(PluginCall call) {
        try {
            JSObject ret = new JSObject();
            ret.put("jniAvailable", jniLoaded);
            ret.put("loaded", nativeCtxPtr != 0L);
            ret.put("unmeteredWifi", isUnmeteredNetwork());
            File qwenFile = new File(getModelsDir(), "Qwen3-0.6B-Q4_K_M.gguf");
            ret.put("qwen3_06b_installed", qwenFile.exists() && qwenFile.length() > 1_000_000L);
            ret.put("qwen3_06b_bytes", qwenFile.exists() ? qwenFile.length() : 0L);
            ret.put("qwen3_06b_path", qwenFile.exists() ? qwenFile.getAbsolutePath() : "");
            call.resolve(ret);
        } catch (Throwable t) {
            call.reject("LocalLlm capabilities unavailable: " + t.getMessage());
        }
    }

    private HttpURLConnection openWithRedirects(String urlStr, long rangeStart) throws Exception {
        String current = urlStr;
        for (int hop = 0; hop < 6; hop++) {
            HttpURLConnection conn = (HttpURLConnection) new URL(current).openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(30000);
            conn.setRequestProperty("User-Agent", "LeafPulse-OBD/16.0");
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
                    byte[] buf = new byte[65536];
                    long done = existing;
                    long lastEmit = 0L;
                    int n;
                    while ((n = in.read(buf)) >= 0) {
                        raf.write(buf, 0, n);
                        done += n;
                        long now = System.currentTimeMillis();
                        if (now - lastEmit > 300) {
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
                    byte[] b = new byte[65536];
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
        String filename = call.getString("filename", "").replaceAll("[^a-zA-Z0-9._-]", "_");
        String prompt = call.getString("prompt", "");
        int nCtx = call.getInt("nCtx", 2048);
        executor.execute(() -> {
            try {
                File f = new File(getModelsDir(), filename);
                if (!f.exists()) {
                    call.reject("Model weights not downloaded");
                    return;
                }
                if (nativeCtxPtr == 0L) {
                    nativeCtxPtr = nativeLoadModel(f.getAbsolutePath(), nCtx, 4);
                }
                if (nativeCtxPtr == 0L) {
                    call.reject("Failed to mmap GGUF model");
                    return;
                }
                String raw = nativeInfer(nativeCtxPtr, prompt, 256);
                // Qwen3.5 </think> sanitizer
                String clean = raw == null ? "" : raw.replaceFirst("^[\\s\\S]*?</think>\\s*", "").trim();
                JSObject ret = new JSObject();
                ret.put("text", clean);
                call.resolve(ret);
            } catch (Throwable t) {
                forceUnloadStatic();
                call.reject("Inference error: " + t.getMessage());
            }
        });
    }

    @PluginMethod
    public void forceUnload(PluginCall call) {
        forceUnloadStatic();
        if (call != null) call.resolve();
    }
}
