package com.leafpulse.obd;

import android.content.Context;
import android.hardware.Sensor;
import android.hardware.SensorEvent;
import android.hardware.SensorEventListener;
import android.hardware.SensorManager;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.ArrayDeque;
import java.util.Iterator;

/**
 * LeafPulse Continuity — SensorFusionPlugin
 * Subscribes to TYPE_PRESSURE, TYPE_GRAVITY, TYPE_LINEAR_ACCELERATION, and micro-watt TYPE_STEP_COUNTER.
 * Supports background step/walk-away detection when keepAliveInBackground is enabled so parking
 * and exiting the Leaf is detected silently without continuous GPS drain.
 */
@CapacitorPlugin(name = "SensorFusion")
public class SensorFusionPlugin extends Plugin implements SensorEventListener {
    private SensorManager sensorManager;
    private Sensor pressureSensor;
    private Sensor gravitySensor;
    private Sensor linAccelSensor;
    private Sensor stepCounterSensor;

    private boolean wantActive = false;
    private boolean registered = false;
    private boolean idlePaused = false;
    private boolean keepAliveInBackground = false;
    private boolean isInBackground = false;

    private float sumP = 0f;
    private int cntP = 0;
    private float sumGx = 0f, sumGy = 0f, sumGz = 0f;
    private int cntG = 0;
    private double sumSqA = 0.0;
    private int cntA = 0;
    private float lastPressureHpa = Float.NaN;
    private long lastEmitMs = 0L;

    // Hardware Step Counter sliding window (for walk-away detection)
    private long baseSteps = -1L;
    private long lastTotalSteps = 0L;
    private long lastStepTriggerMs = 0L;
    private final ArrayDeque<long[]> stepHistory = new ArrayDeque<>(); // [tsMs, deltaSteps]

    @Override
    public void load() {
        sensorManager = (SensorManager) getContext().getSystemService(Context.SENSOR_SERVICE);
        if (sensorManager != null) {
            pressureSensor = sensorManager.getDefaultSensor(Sensor.TYPE_PRESSURE);
            gravitySensor = sensorManager.getDefaultSensor(Sensor.TYPE_GRAVITY);
            linAccelSensor = sensorManager.getDefaultSensor(Sensor.TYPE_LINEAR_ACCELERATION);
            stepCounterSensor = sensorManager.getDefaultSensor(Sensor.TYPE_STEP_COUNTER);
        }
    }

    @PluginMethod
    public void getCapabilities(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("hasBarometer", pressureSensor != null);
        ret.put("hasGravity", gravitySensor != null);
        ret.put("hasLinearAcceleration", linAccelSensor != null);
        ret.put("hasStepCounter", stepCounterSensor != null);
        call.resolve(ret);
    }

    @PluginMethod
    public void startFusion(PluginCall call) {
        wantActive = true;
        idlePaused = false;
        if (call.hasOption("backgroundSensors")) {
            keepAliveInBackground = Boolean.TRUE.equals(call.getBoolean("backgroundSensors", false));
        }
        registerSensorsIfNeeded();
        JSObject ret = new JSObject();
        ret.put("active", registered);
        ret.put("hasBarometer", pressureSensor != null);
        ret.put("hasStepCounter", stepCounterSensor != null);
        call.resolve(ret);
    }

    @PluginMethod
    public void stopFusion(PluginCall call) {
        wantActive = false;
        keepAliveInBackground = false;
        unregisterSensors();
        call.resolve();
    }

    @PluginMethod
    public void setKeepAlive(PluginCall call) {
        keepAliveInBackground = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        if (keepAliveInBackground && wantActive) {
            idlePaused = false;
            registerSensorsIfNeeded();
        }
        JSObject ret = new JSObject();
        ret.put("keepAlive", keepAliveInBackground);
        ret.put("registered", registered);
        call.resolve(ret);
    }

    @PluginMethod
    public void setIdlePaused(PluginCall call) {
        boolean pause = Boolean.TRUE.equals(call.getBoolean("paused", false));
        // If background continuity mode is active, keep low-power motion/step detection alive
        if (pause && keepAliveInBackground) {
            isInBackground = true;
            idlePaused = false;
            registerSensorsIfNeeded();
        } else {
            idlePaused = pause;
            if (pause) unregisterSensors();
            else if (wantActive) registerSensorsIfNeeded();
        }
        JSObject ret = new JSObject();
        ret.put("registered", registered);
        call.resolve(ret);
    }

    private void registerSensorsIfNeeded() {
        if (registered || sensorManager == null || !wantActive || idlePaused) return;
        int periodUs = isInBackground ? 200_000 : 100_000; // 5 Hz in background, 10 Hz foreground
        if (pressureSensor != null) sensorManager.registerListener(this, pressureSensor, periodUs);
        if (gravitySensor != null) sensorManager.registerListener(this, gravitySensor, periodUs);
        if (linAccelSensor != null) sensorManager.registerListener(this, linAccelSensor, periodUs);
        if (stepCounterSensor != null) {
            sensorManager.registerListener(this, stepCounterSensor, SensorManager.SENSOR_DELAY_NORMAL);
        }
        lastEmitMs = System.currentTimeMillis();
        registered = true;
    }

    private void unregisterSensors() {
        if (!registered || sensorManager == null) return;
        try { sensorManager.unregisterListener(this); } catch (Exception ignored) {}
        registered = false;
    }

    private int recentStepsWithinWindow(long now, long windowMs) {
        while (!stepHistory.isEmpty() && (now - stepHistory.peekFirst()[0]) > windowMs) {
            stepHistory.pollFirst();
        }
        int total = 0;
        for (Iterator<long[]> it = stepHistory.iterator(); it.hasNext(); ) {
            total += (int) it.next()[1];
        }
        return total;
    }

    @Override
    public void onSensorChanged(SensorEvent event) {
        if (event == null || event.sensor == null) return;
        int type = event.sensor.getType();
        long now = System.currentTimeMillis();

        if (type == Sensor.TYPE_PRESSURE) {
            sumP += event.values[0];
            cntP++;
            lastPressureHpa = event.values[0];
        } else if (type == Sensor.TYPE_GRAVITY) {
            sumGx += event.values[0];
            sumGy += event.values[1];
            sumGz += event.values[2];
            cntG++;
        } else if (type == Sensor.TYPE_LINEAR_ACCELERATION) {
            float az = event.values[2];
            sumSqA += (double) az * (double) az;
            cntA++;
        } else if (type == Sensor.TYPE_STEP_COUNTER) {
            long total = Math.round(event.values[0]);
            if (baseSteps < 0L) {
                baseSteps = total;
                lastTotalSteps = total;
            }
            long delta = Math.max(0L, total - lastTotalSteps);
            lastTotalSteps = total;
            if (delta > 0 && delta <= 80) {
                stepHistory.addLast(new long[]{ now, delta });
                int recent45s = recentStepsWithinWindow(now, 45_000L);
                if (recent45s >= 8 && (now - lastStepTriggerMs) > 25_000L) {
                    lastStepTriggerMs = now;
                    JSObject walkEv = new JSObject();
                    walkEv.put("recentSteps", recent45s);
                    walkEv.put("stepCount", Math.max(0L, total - baseSteps));
                    walkEv.put("ts", now);
                    notifyListeners("walkAwayDetected", walkEv);
                }
            }
        }

        if (now - lastEmitMs >= 500L) {
            JSObject tick = new JSObject();
            if (cntP > 0) tick.put("pressureHpa", Math.round((sumP / cntP) * 1000.0) / 1000.0);
            else if (!Float.isNaN(lastPressureHpa)) tick.put("pressureHpa", Math.round(lastPressureHpa * 1000.0) / 1000.0);
            if (cntG > 0) {
                tick.put("gravX", Math.round((sumGx / cntG) * 1000.0) / 1000.0);
                tick.put("gravY", Math.round((sumGy / cntG) * 1000.0) / 1000.0);
                tick.put("gravZ", Math.round((sumGz / cntG) * 1000.0) / 1000.0);
            }
            double rmsG = 0.0;
            if (cntA > 0) {
                rmsG = Math.sqrt(sumSqA / cntA) / 9.80665;
                tick.put("rmsVerticalG", Math.round(rmsG * 10000.0) / 10000.0);
            }
            int recentSteps = recentStepsWithinWindow(now, 45_000L);
            String motionClass = "STATIONARY";
            if (recentSteps >= 5) motionClass = "WALKING";
            else if (rmsG >= 0.015) motionClass = "VEHICLE";

            tick.put("recentSteps", recentSteps);
            tick.put("stepCount", baseSteps >= 0 ? Math.max(0L, lastTotalSteps - baseSteps) : 0L);
            tick.put("motionClass", motionClass);
            tick.put("hasBarometer", pressureSensor != null);
            tick.put("hasStepCounter", stepCounterSensor != null);
            tick.put("ts", now);
            notifyListeners("baroImuTick", tick);

            sumP = 0f; cntP = 0;
            sumGx = 0f; sumGy = 0f; sumGz = 0f; cntG = 0;
            sumSqA = 0.0; cntA = 0;
            lastEmitMs = now;
        }
    }

    @Override
    public void onAccuracyChanged(Sensor sensor, int accuracy) {}

    @Override
    protected void handleOnPause() {
        isInBackground = true;
        if (!keepAliveInBackground) {
            unregisterSensors();
        }
        super.handleOnPause();
    }

    @Override
    protected void handleOnResume() {
        isInBackground = false;
        super.handleOnResume();
        if (wantActive && !idlePaused) registerSensorsIfNeeded();
    }

    @Override
    protected void handleOnDestroy() {
        keepAliveInBackground = false;
        unregisterSensors();
        super.handleOnDestroy();
    }
}
