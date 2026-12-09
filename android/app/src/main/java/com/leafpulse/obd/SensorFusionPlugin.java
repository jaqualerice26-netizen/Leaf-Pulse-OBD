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

/**
 * LeafPulse v11.0-p2 — SensorFusionPlugin
 * Subscribes to TYPE_PRESSURE, TYPE_GRAVITY, TYPE_LINEAR_ACCELERATION at low rate,
 * computes 500 ms (2 Hz) averaged ticks, and auto-pauses when backgrounded or stationary.
 */
@CapacitorPlugin(name = "SensorFusion")
public class SensorFusionPlugin extends Plugin implements SensorEventListener {
    private SensorManager sensorManager;
    private Sensor pressureSensor;
    private Sensor gravitySensor;
    private Sensor linAccelSensor;

    private boolean wantActive = false;
    private boolean registered = false;
    private boolean idlePaused = false;

    private float sumP = 0f;
    private int cntP = 0;
    private float sumGx = 0f, sumGy = 0f, sumGz = 0f;
    private int cntG = 0;
    private double sumSqA = 0.0;
    private int cntA = 0;
    private float lastPressureHpa = Float.NaN;
    private long lastEmitMs = 0L;

    @Override
    public void load() {
        sensorManager = (SensorManager) getContext().getSystemService(Context.SENSOR_SERVICE);
        if (sensorManager != null) {
            pressureSensor = sensorManager.getDefaultSensor(Sensor.TYPE_PRESSURE);
            gravitySensor = sensorManager.getDefaultSensor(Sensor.TYPE_GRAVITY);
            linAccelSensor = sensorManager.getDefaultSensor(Sensor.TYPE_LINEAR_ACCELERATION);
        }
    }

    @PluginMethod
    public void getCapabilities(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("hasBarometer", pressureSensor != null);
        ret.put("hasGravity", gravitySensor != null);
        ret.put("hasLinearAcceleration", linAccelSensor != null);
        call.resolve(ret);
    }

    @PluginMethod
    public void startFusion(PluginCall call) {
        wantActive = true;
        idlePaused = false;
        registerSensorsIfNeeded();
        JSObject ret = new JSObject();
        ret.put("active", registered);
        ret.put("hasBarometer", pressureSensor != null);
        call.resolve(ret);
    }

    @PluginMethod
    public void stopFusion(PluginCall call) {
        wantActive = false;
        unregisterSensors();
        call.resolve();
    }

    @PluginMethod
    public void setIdlePaused(PluginCall call) {
        boolean pause = call.getBoolean("paused", false);
        idlePaused = pause;
        if (pause) unregisterSensors();
        else if (wantActive) registerSensorsIfNeeded();
        JSObject ret = new JSObject();
        ret.put("registered", registered);
        call.resolve(ret);
    }

    private void registerSensorsIfNeeded() {
        if (registered || sensorManager == null || !wantActive || idlePaused) return;
        int periodUs = 100_000; // 10 Hz internal, averaged to 2 Hz emission
        if (pressureSensor != null) sensorManager.registerListener(this, pressureSensor, periodUs);
        if (gravitySensor != null) sensorManager.registerListener(this, gravitySensor, periodUs);
        if (linAccelSensor != null) sensorManager.registerListener(this, linAccelSensor, periodUs);
        lastEmitMs = System.currentTimeMillis();
        registered = true;
    }

    private void unregisterSensors() {
        if (!registered || sensorManager == null) return;
        try { sensorManager.unregisterListener(this); } catch (Exception ignored) {}
        registered = false;
    }

    @Override
    public void onSensorChanged(SensorEvent event) {
        if (event == null || event.sensor == null) return;
        int type = event.sensor.getType();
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
        }

        long now = System.currentTimeMillis();
        if (now - lastEmitMs >= 500L) {
            JSObject tick = new JSObject();
            if (cntP > 0) tick.put("pressureHpa", Math.round((sumP / cntP) * 1000.0) / 1000.0);
            else if (!Float.isNaN(lastPressureHpa)) tick.put("pressureHpa", Math.round(lastPressureHpa * 1000.0) / 1000.0);
            if (cntG > 0) {
                tick.put("gravX", Math.round((sumGx / cntG) * 1000.0) / 1000.0);
                tick.put("gravY", Math.round((sumGy / cntG) * 1000.0) / 1000.0);
                tick.put("gravZ", Math.round((sumGz / cntG) * 1000.0) / 1000.0);
            }
            if (cntA > 0) {
                double rmsG = Math.sqrt(sumSqA / cntA) / 9.80665;
                tick.put("rmsVerticalG", Math.round(rmsG * 10000.0) / 10000.0);
            }
            tick.put("hasBarometer", pressureSensor != null);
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
        unregisterSensors();
        super.handleOnPause();
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        if (wantActive && !idlePaused) registerSensorsIfNeeded();
    }

    @Override
    protected void handleOnDestroy() {
        unregisterSensors();
        super.handleOnDestroy();
    }
}
