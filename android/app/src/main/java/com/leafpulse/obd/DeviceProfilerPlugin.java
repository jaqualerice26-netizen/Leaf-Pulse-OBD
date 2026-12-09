package com.leafpulse.obd;

import android.app.ActivityManager;
import android.content.Context;
import android.opengl.GLES20;
import android.os.Build;
import android.os.PowerManager;
import android.os.StatFs;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileReader;

/**
 * LeafPulse v11.0-p4 — DeviceProfilerPlugin
 * Reads exact RAM, SoC, GPU renderer, cpufreq big cores, free disk, thermal status & ABI in <15ms.
 */
@CapacitorPlugin(name = "DeviceProfiler")
public class DeviceProfilerPlugin extends Plugin {
    private PowerManager.OnThermalStatusChangedListener thermalListener = null;

    @Override
    public void load() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                thermalListener = status -> {
                    JSObject ev = new JSObject();
                    ev.put("thermalStatus", status);
                    ev.put("severe", status >= PowerManager.THERMAL_STATUS_SEVERE);
                    notifyListeners("thermalChange", ev);
                };
                try { pm.addThermalStatusListener(thermalListener); } catch (Exception ignored) {}
            }
        }
    }

    private static int countBigCores() {
        int big = 0;
        for (int cpu = 0; cpu < 16; cpu++) {
            File f = new File("/sys/devices/system/cpu/cpu" + cpu + "/cpufreq/cpuinfo_max_freq");
            if (!f.exists()) continue;
            try (BufferedReader br = new BufferedReader(new FileReader(f))) {
                long khz = Long.parseLong(br.readLine().trim());
                if (khz >= 2_200_000L) big++;
            } catch (Exception ignored) {}
        }
        return big;
    }

    @PluginMethod
    public void getHardwareProfile(PluginCall call) {
        JSObject ret = new JSObject();
        ActivityManager am = (ActivityManager) getContext().getSystemService(Context.ACTIVITY_SERVICE);
        double totalRamGb = 4.0;
        double availRamGb = 1.5;
        boolean lowMem = false;
        if (am != null) {
            ActivityManager.MemoryInfo mi = new ActivityManager.MemoryInfo();
            am.getMemoryInfo(mi);
            totalRamGb = Math.round((mi.totalMem / (1024.0 * 1024.0 * 1024.0)) * 100.0) / 100.0;
            availRamGb = Math.round((mi.availMem / (1024.0 * 1024.0 * 1024.0)) * 100.0) / 100.0;
            lowMem = mi.lowMemory;
        }

        String socMfg = Build.MANUFACTURER;
        String socModel = Build.HARDWARE;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            if (Build.SOC_MANUFACTURER != null && !Build.SOC_MANUFACTURER.isEmpty()) socMfg = Build.SOC_MANUFACTURER;
            if (Build.SOC_MODEL != null && !Build.SOC_MODEL.isEmpty()) socModel = Build.SOC_MODEL;
        }

        StatFs stat = new StatFs(getContext().getFilesDir().getAbsolutePath());
        double freeDiskGb = Math.round((stat.getAvailableBytes() / (1024.0 * 1024.0 * 1024.0)) * 100.0) / 100.0;

        int thermalStatus = 0;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
            if (pm != null) thermalStatus = pm.getCurrentThermalStatus();
        }

        String glRenderer = GLES20.glGetString(GLES20.GL_RENDERER);
        JSArray abis = new JSArray();
        boolean hasArm64 = false;
        for (String abi : Build.SUPPORTED_ABIS) {
            abis.put(abi);
            if ("arm64-v8a".equals(abi)) hasArm64 = true;
        }

        ret.put("totalRamGb", totalRamGb);
        ret.put("availRamGb", availRamGb);
        ret.put("lowMemory", lowMem);
        ret.put("socManufacturer", socMfg);
        ret.put("socModel", socModel);
        ret.put("gpuRenderer", glRenderer != null ? glRenderer : "unknown");
        ret.put("bigCoreCount", countBigCores());
        ret.put("freeDiskGb", freeDiskGb);
        ret.put("thermalStatus", thermalStatus);
        ret.put("hasArm64", hasArm64);
        ret.put("abis", abis);
        call.resolve(ret);
    }

    @Override
    protected void handleOnDestroy() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && thermalListener != null) {
            PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                try { pm.removeThermalStatusListener(thermalListener); } catch (Exception ignored) {}
            }
        }
        super.handleOnDestroy();
    }
}
