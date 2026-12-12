package com.leafpulse.obd;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothSocket;
import android.companion.AssociationInfo;
import android.companion.AssociationRequest;
import android.companion.BluetoothDeviceFilter;
import android.companion.CompanionDeviceManager;
import android.content.Context;
import android.content.Intent;
import android.content.IntentSender;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.provider.Settings;
import android.speech.RecognizerIntent;
import android.speech.tts.TextToSpeech;
import android.util.Base64;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.WindowManager;

import androidx.activity.result.ActivityResult;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.lang.reflect.Method;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Pattern;

/**
 * LeafPulse v11.0 Native Android Transport Plugin.
 * Liberates LeafPulse from Chrome Web Bluetooth / browser sandbox limits:
 *  - Bluetooth Classic (SPP / RFCOMM) for OBDLink LX/MX+, BAFX, Konnwei, ELM327 BT 2.0/3.0
 *  - Raw Wi-Fi ELM327 TCP Sockets (192.168.0.10:35000 or custom IP:Port)
 *  - Native FLAG_KEEP_SCREEN_ON for uninterrupted cockpit driving telemetry
 *  - Native Android FileProvider Share / Save for PDF Buyer's Reports, CSVs, and JSON backups
 */
@CapacitorPlugin(
    name = "LeafNativeTransport",
    permissions = {
        @Permission(strings = { "android.permission.BLUETOOTH_CONNECT" }, alias = "BLUETOOTH_CONNECT"),
        @Permission(strings = { "android.permission.BLUETOOTH_SCAN" }, alias = "BLUETOOTH_SCAN"),
        @Permission(strings = { Manifest.permission.BLUETOOTH }, alias = "BLUETOOTH"),
        @Permission(strings = { Manifest.permission.BLUETOOTH_ADMIN }, alias = "BLUETOOTH_ADMIN")
    }
)
public class LeafNativeTransportPlugin extends Plugin {
    private static final UUID SPP_UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");

    private final ExecutorService ioExecutor = Executors.newCachedThreadPool();
    private final Object lock = new Object();

    private BluetoothSocket btSocket = null;
    private Socket tcpSocket = null;
    private InputStream activeIn = null;
    private OutputStream activeOut = null;
    private volatile boolean readerRunning = false;
    private String activeKind = "none";
    private String pendingBtPermAction = null;
    private String pendingBtEnableAction = null;
    private TextToSpeech tts = null;
    private volatile boolean ttsReady = false;
    private String pendingTtsText = null;

    private boolean hasBtConnectPermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true;
        return ContextCompat.checkSelfPermission(getContext(), Manifest.permission.BLUETOOTH_CONNECT)
                == PackageManager.PERMISSION_GRANTED;
    }

    private BluetoothAdapter getBluetoothAdapter() {
        BluetoothManager bm = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
        return bm != null ? bm.getAdapter() : BluetoothAdapter.getDefaultAdapter();
    }

    @PermissionCallback
    private void onBtClassicPermResult(PluginCall call) {
        if (call == null) return;
        String action = pendingBtPermAction;
        pendingBtPermAction = null;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                && getPermissionState("BLUETOOTH_CONNECT") != PermissionState.GRANTED
                && !hasBtConnectPermission()) {
            call.reject("Bluetooth permission denied. Allow Nearby Devices in Android App Settings.");
            return;
        }
        if ("connectClassic".equals(action)) {
            connectClassic(call);
        } else {
            listClassicDevices(call);
        }
    }

    @ActivityCallback
    private void onBtEnableForClassic(PluginCall call, ActivityResult result) {
        if (call == null) return;
        String action = pendingBtEnableAction;
        pendingBtEnableAction = null;
        BluetoothAdapter adapter = getBluetoothAdapter();
        if (adapter == null || !adapter.isEnabled()) {
            call.reject("Turn on Bluetooth in Android settings first.");
            return;
        }
        if ("connectClassic".equals(action)) {
            connectClassic(call);
        } else {
            listClassicDevices(call);
        }
    }

    @SuppressLint("MissingPermission")
    @PluginMethod
    public void listClassicDevices(PluginCall call) {
        if (!hasBtConnectPermission()) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                pendingBtPermAction = "listClassicDevices";
                requestPermissionForAliases(new String[]{ "BLUETOOTH_CONNECT", "BLUETOOTH_SCAN" }, call, "onBtClassicPermResult");
                return;
            }
            call.reject("Grant Bluetooth permission and tap Refresh Paired Devices.");
            return;
        }
        BluetoothAdapter adapter = getBluetoothAdapter();
        if (adapter == null) {
            call.reject("Bluetooth is unavailable on this device.");
            return;
        }
        if (!adapter.isEnabled()) {
            pendingBtEnableAction = "listClassicDevices";
            try {
                startActivityForResult(call, new Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE), "onBtEnableForClassic");
                return;
            } catch (Exception e) {
                pendingBtEnableAction = null;
                call.reject("Turn on Bluetooth in Android settings first.");
                return;
            }
        }

        JSArray devices = new JSArray();
        Set<BluetoothDevice> bonded = adapter.getBondedDevices();
        if (bonded != null) {
            for (BluetoothDevice dev : bonded) {
                String name = dev.getName() != null ? dev.getName() : "Bluetooth Device";
                String upper = name.toUpperCase(Locale.US);
                boolean likelyObd = upper.contains("OBD") || upper.contains("ELM") || upper.contains("VLINK")
                        || upper.contains("V-LINK") || upper.contains("IOS-VLINK") || upper.contains("VGATE")
                        || upper.contains("LELINK") || upper.contains("BAFX") || upper.contains("KONNWEI")
                        || upper.contains("CARISTA") || upper.contains("VEEPEAK") || upper.contains("VIECAR")
                        || upper.contains("SCAN") || upper.contains("CAN") || upper.contains("CHX")
                        || upper.contains("CBT");
                JSObject item = new JSObject();
                item.put("name", name);
                item.put("address", dev.getAddress());
                item.put("likelyObd", likelyObd);
                devices.put(item);
            }
        }
        JSObject ret = new JSObject();
        ret.put("devices", devices);
        call.resolve(ret);
    }

    /**
     * Google Android CompanionDeviceManager (API 26–35) system pairing sheet for OBD-II scanners.
     * Offers smoother OS-managed Bluetooth pairing and background presence without blanket location prompts.
     */
    @SuppressLint("MissingPermission")
    @PluginMethod
    public void associateObdCompanion(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            JSObject ret = new JSObject();
            ret.put("supported", false);
            ret.put("reason", "requires_android_8_plus");
            call.resolve(ret);
            return;
        }
        CompanionDeviceManager cdm = (CompanionDeviceManager) getContext().getSystemService(Context.COMPANION_DEVICE_SERVICE);
        if (cdm == null || getActivity() == null) {
            JSObject ret = new JSObject();
            ret.put("supported", false);
            ret.put("reason", "service_unavailable");
            call.resolve(ret);
            return;
        }
        final String rawPattern = call.getString("namePattern", "(?i).*(OBD|ELM|VLINK|VGATE|LELINK|BAFX|KONNWEI|CARISTA|VEEPEAK|VIECAR|SCAN).*");
        try {
            BluetoothDeviceFilter filter = new BluetoothDeviceFilter.Builder()
                    .setNamePattern(Pattern.compile(rawPattern))
                    .build();
            AssociationRequest request = new AssociationRequest.Builder()
                    .addDeviceFilter(filter)
                    .setSingleDevice(false)
                    .build();
            final AtomicBoolean settled = new AtomicBoolean(false);
            CompanionDeviceManager.Callback cb = new CompanionDeviceManager.Callback() {
                private void launchChooser(IntentSender chooserLauncher) {
                    if (!settled.compareAndSet(false, true)) return;
                    try {
                        getActivity().startIntentSenderForResult(chooserLauncher, 0x4C50, null, 0, 0, 0);
                        JSObject ret = new JSObject();
                        ret.put("supported", true);
                        ret.put("launched", true);
                        ret.put("protocol", "CompanionDeviceManager");
                        call.resolve(ret);
                    } catch (Exception e) {
                        call.reject("Companion chooser failed: " + e.getMessage());
                    }
                }

                @Override
                public void onDeviceFound(IntentSender chooserLauncher) {
                    launchChooser(chooserLauncher);
                }

                @Override
                public void onAssociationPending(IntentSender chooserLauncher) {
                    launchChooser(chooserLauncher);
                }

                @Override
                public void onAssociationCreated(AssociationInfo associationInfo) {
                    if (!settled.compareAndSet(false, true)) return;
                    JSObject ret = new JSObject();
                    ret.put("supported", true);
                    ret.put("associated", true);
                    ret.put("protocol", "CompanionDeviceManager");
                    call.resolve(ret);
                }

                @Override
                public void onFailure(CharSequence error) {
                    if (!settled.compareAndSet(false, true)) return;
                    call.reject("Companion pairing error: " + (error != null ? error.toString() : "unknown"));
                }
            };
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                cdm.associate(request, getContext().getMainExecutor(), cb);
            } else {
                cdm.associate(request, cb, null);
            }
        } catch (Exception e) {
            call.reject("CompanionDeviceManager request failed: " + e.getMessage());
        }
    }

    @SuppressLint("MissingPermission")
    private BluetoothSocket connectRfcommWithFallback(BluetoothDevice device) throws IOException {
        IOException lastErr = null;
        // Stage 1: Standard secure SPP RFCOMM socket
        BluetoothSocket sock1 = null;
        try {
            sock1 = device.createRfcommSocketToServiceRecord(SPP_UUID);
            sock1.connect();
            return sock1;
        } catch (IOException e) {
            lastErr = e;
            try { if (sock1 != null) sock1.close(); } catch (Exception ignored) {}
            try { Thread.sleep(120); } catch (InterruptedException ignored) {}
        }
        // Stage 2: Insecure SPP RFCOMM (many ELM327 BT 2.0/3.0 clones)
        BluetoothSocket sock2 = null;
        try {
            sock2 = device.createInsecureRfcommSocketToServiceRecord(SPP_UUID);
            sock2.connect();
            return sock2;
        } catch (IOException e) {
            lastErr = e;
            try { if (sock2 != null) sock2.close(); } catch (Exception ignored) {}
            try { Thread.sleep(120); } catch (InterruptedException ignored) {}
        }
        // Stage 3: Reflection channel 1 RFCOMM (fallback for clones with broken SDP records)
        BluetoothSocket sock3 = null;
        try {
            Method m = device.getClass().getMethod("createRfcommSocket", int.class);
            sock3 = (BluetoothSocket) m.invoke(device, 1);
            if (sock3 != null) {
                sock3.connect();
                return sock3;
            }
        } catch (Exception e) {
            try { if (sock3 != null) sock3.close(); } catch (Exception ignored) {}
            if (e instanceof IOException) lastErr = (IOException) e;
            else lastErr = new IOException("Channel 1 RFCOMM failed: " + e.getMessage(), e);
        }
        throw lastErr != null ? lastErr : new IOException("RFCOMM connection failed.");
    }

    @SuppressLint("MissingPermission")
    @PluginMethod
    public void connectClassic(PluginCall call) {
        final String address = call.getString("address");
        if (address == null || address.trim().isEmpty()) {
            call.reject("Bluetooth MAC address is required.");
            return;
        }
        if (!hasBtConnectPermission()) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                pendingBtPermAction = "connectClassic";
                requestPermissionForAliases(new String[]{ "BLUETOOTH_CONNECT", "BLUETOOTH_SCAN" }, call, "onBtClassicPermResult");
                return;
            }
            call.reject("Bluetooth Connect permission is required.");
            return;
        }

        BluetoothAdapter preAdapter = getBluetoothAdapter();
        if (preAdapter == null) {
            call.reject("Bluetooth is unavailable on this device.");
            return;
        }
        if (!preAdapter.isEnabled()) {
            pendingBtEnableAction = "connectClassic";
            try {
                startActivityForResult(call, new Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE), "onBtEnableForClassic");
                return;
            } catch (Exception e) {
                pendingBtEnableAction = null;
                call.reject("Bluetooth is turned off.");
                return;
            }
        }

        ioExecutor.execute(() -> {
            closeActiveSockets(false);
            try {
                BluetoothAdapter adapter = getBluetoothAdapter();
                if (adapter == null || !adapter.isEnabled()) {
                    call.reject("Bluetooth is turned off.");
                    return;
                }
                try { adapter.cancelDiscovery(); } catch (Exception ignored) {}

                BluetoothDevice device = adapter.getRemoteDevice(address.trim());
                BluetoothSocket sock = connectRfcommWithFallback(device);

                synchronized (lock) {
                    btSocket = sock;
                    activeIn = sock.getInputStream();
                    activeOut = sock.getOutputStream();
                    activeKind = "classic";
                    readerRunning = true;
                }
                startReaderLoop("classic");

                JSObject ret = new JSObject();
                ret.put("connected", true);
                ret.put("kind", "classic");
                ret.put("name", device.getName() != null ? device.getName() : "OBD-II BT Classic");
                ret.put("address", device.getAddress());
                call.resolve(ret);
            } catch (Exception e) {
                closeActiveSockets(false);
                call.reject("BT Classic connect failed: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void connectTcp(PluginCall call) {
        final String host = call.getString("host", "192.168.0.10").trim();
        final int port = call.getInt("port", 35000);
        if (host.isEmpty() || port <= 0 || port > 65535) {
            call.reject("Valid Wi-Fi OBD IP and port are required (e.g. 192.168.0.10:35000).");
            return;
        }

        ioExecutor.execute(() -> {
            closeActiveSockets(false);
            try {
                Socket sock = new Socket();
                sock.setTcpNoDelay(true);
                sock.connect(new InetSocketAddress(host, port), 4500);
                synchronized (lock) {
                    tcpSocket = sock;
                    activeIn = sock.getInputStream();
                    activeOut = sock.getOutputStream();
                    activeKind = "wifi";
                    readerRunning = true;
                }
                startReaderLoop("wifi");

                JSObject ret = new JSObject();
                ret.put("connected", true);
                ret.put("kind", "wifi");
                ret.put("host", host);
                ret.put("port", port);
                call.resolve(ret);
            } catch (Exception e) {
                closeActiveSockets(false);
                call.reject("Wi-Fi OBD connect failed (" + host + ":" + port + "): " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void write(PluginCall call) {
        final String data = call.getString("data");
        if (data == null) {
            call.reject("Missing data payload.");
            return;
        }
        ioExecutor.execute(() -> {
            try {
                OutputStream out;
                synchronized (lock) {
                    out = activeOut;
                }
                if (out == null) {
                    call.reject("Native socket not connected.");
                    return;
                }
                byte[] bytes = data.getBytes(StandardCharsets.US_ASCII);
                out.write(bytes);
                out.flush();
                call.resolve();
            } catch (Exception e) {
                closeActiveSockets(true);
                call.reject("Native write failed: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void disconnect(PluginCall call) {
        ioExecutor.execute(() -> {
            closeActiveSockets(false);
            call.resolve();
        });
    }

    @PluginMethod
    public void setKeepScreenOn(PluginCall call) {
        final boolean enabled = call.getBoolean("enabled", false);
        if (getActivity() != null) {
            getActivity().runOnUiThread(() -> {
                if (enabled) {
                    getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                } else {
                    getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                }
            });
        }
        call.resolve();
    }

    @PluginMethod
    public void startBackgroundService(PluginCall call) {
        final String title = call.getString("title", "LeafPulse Continuity Active");
        final String text = call.getString("text", "Monitoring OBD link & odometer trip memory");
        try {
            Intent svcIntent = new Intent(getContext(), LeafKeepAliveService.class);
            svcIntent.setAction(LeafKeepAliveService.ACTION_START);
            svcIntent.putExtra(LeafKeepAliveService.EXTRA_TITLE, title);
            svcIntent.putExtra(LeafKeepAliveService.EXTRA_TEXT, text);
            ContextCompat.startForegroundService(getContext(), svcIntent);

            boolean ignoringBattery = true;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
                ignoringBattery = pm == null || pm.isIgnoringBatteryOptimizations(getContext().getPackageName());
            }
            JSObject ret = new JSObject();
            ret.put("started", true);
            ret.put("ignoringBatteryOptimizations", ignoringBattery);
            call.resolve(ret);
        } catch (Exception e) {
            JSObject ret = new JSObject();
            ret.put("started", false);
            ret.put("error", e.getMessage());
            call.resolve(ret);
        }
    }

    @PluginMethod
    public void updateServiceStatus(PluginCall call) {
        final String title = call.getString("title", "LeafPulse Continuity Active");
        final String text = call.getString("text", "");
        try {
            Intent svcIntent = new Intent(getContext(), LeafKeepAliveService.class);
            svcIntent.setAction(LeafKeepAliveService.ACTION_UPDATE);
            svcIntent.putExtra(LeafKeepAliveService.EXTRA_TITLE, title);
            svcIntent.putExtra(LeafKeepAliveService.EXTRA_TEXT, text);
            getContext().startService(svcIntent);
        } catch (Exception ignored) {}
        call.resolve();
    }

    @PluginMethod
    public void stopBackgroundService(PluginCall call) {
        try {
            Intent svcIntent = new Intent(getContext(), LeafKeepAliveService.class);
            svcIntent.setAction(LeafKeepAliveService.ACTION_STOP);
            getContext().startService(svcIntent);
        } catch (Exception ignored) {}
        call.resolve();
    }

    @PluginMethod
    public void getPowerStatus(PluginCall call) {
        boolean ignoring = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
            ignoring = pm == null || pm.isIgnoringBatteryOptimizations(getContext().getPackageName());
        }
        JSObject ret = new JSObject();
        ret.put("ignoringBatteryOptimizations", ignoring);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestBatteryExemption(PluginCall call) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
                if (pm != null && !pm.isIgnoringBatteryOptimizations(getContext().getPackageName())) {
                    Intent i = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    if (i.resolveActivity(getContext().getPackageManager()) != null) {
                        getContext().startActivity(i);
                    } else {
                        Intent fallback = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                        fallback.setData(Uri.parse("package:" + getContext().getPackageName()));
                        fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        getContext().startActivity(fallback);
                    }
                }
            }
        } catch (Exception ignored) {}
        call.resolve();
    }

    @PluginMethod
    public void haptic(PluginCall call) {
        final String style = call.getString("style", "light");
        if (getActivity() != null) {
            getActivity().runOnUiThread(() -> {
                View target = (getBridge() != null && getBridge().getWebView() != null)
                        ? getBridge().getWebView()
                        : getActivity().getWindow().getDecorView();

                int hfc = HapticFeedbackConstants.KEYBOARD_TAP;
                if ("tick".equals(style)) {
                    hfc = HapticFeedbackConstants.CLOCK_TICK;
                } else if ("select".equals(style)) {
                    hfc = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                            ? HapticFeedbackConstants.CONTEXT_CLICK
                            : HapticFeedbackConstants.KEYBOARD_TAP;
                } else if ("heavy".equals(style)) {
                    hfc = HapticFeedbackConstants.LONG_PRESS;
                } else if ("success".equals(style)) {
                    hfc = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
                            ? HapticFeedbackConstants.CONFIRM
                            : (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                                ? HapticFeedbackConstants.CONTEXT_CLICK
                                : HapticFeedbackConstants.KEYBOARD_TAP);
                } else if ("warn".equals(style)) {
                    hfc = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
                            ? HapticFeedbackConstants.REJECT
                            : HapticFeedbackConstants.LONG_PRESS;
                }

                boolean ok = target != null && target.performHapticFeedback(
                        hfc,
                        HapticFeedbackConstants.FLAG_IGNORE_VIEW_SETTING
                );
                boolean needsMultiPulseFallback = ("success".equals(style) || "warn".equals(style))
                        && Build.VERSION.SDK_INT < Build.VERSION_CODES.R;
                if (!ok || needsMultiPulseFallback) {
                    triggerVibratorFallback(style);
                }
            });
        }
        call.resolve();
    }

    @SuppressLint("MissingPermission")
    @SuppressWarnings("deprecation")
    private void triggerVibratorFallback(String style) {
        try {
            Vibrator vib = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                VibratorManager vm = (VibratorManager) getContext().getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                if (vm != null) vib = vm.getDefaultVibrator();
            } else {
                vib = (Vibrator) getContext().getSystemService(Context.VIBRATOR_SERVICE);
            }
            if (vib == null || !vib.hasVibrator()) return;

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                if ("success".equals(style)) {
                    vib.vibrate(VibrationEffect.createWaveform(new long[]{0, 10, 42, 14}, -1));
                } else if ("warn".equals(style)) {
                    vib.vibrate(VibrationEffect.createWaveform(new long[]{0, 16, 38, 16, 38, 24}, -1));
                } else if ("tick".equals(style)) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        vib.vibrate(VibrationEffect.createPredefined(VibrationEffect.EFFECT_TICK));
                    } else {
                        vib.vibrate(VibrationEffect.createOneShot(5, 70));
                    }
                } else if ("light".equals(style)) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        vib.vibrate(VibrationEffect.createPredefined(VibrationEffect.EFFECT_TICK));
                    } else {
                        vib.vibrate(VibrationEffect.createOneShot(7, 100));
                    }
                } else if ("select".equals(style)) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        vib.vibrate(VibrationEffect.createPredefined(VibrationEffect.EFFECT_CLICK));
                    } else {
                        vib.vibrate(VibrationEffect.createOneShot(11, 155));
                    }
                } else {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        vib.vibrate(VibrationEffect.createPredefined(VibrationEffect.EFFECT_HEAVY_CLICK));
                    } else {
                        vib.vibrate(VibrationEffect.createOneShot(18, 230));
                    }
                }
            } else {
                if ("success".equals(style)) vib.vibrate(new long[]{0, 12, 42, 16}, -1);
                else if ("warn".equals(style)) vib.vibrate(new long[]{0, 16, 38, 16, 38, 24}, -1);
                else if ("tick".equals(style)) vib.vibrate(6);
                else if ("light".equals(style)) vib.vibrate(8);
                else if ("select".equals(style)) vib.vibrate(12);
                else vib.vibrate(20);
            }
        } catch (Exception ignored) {}
    }

    @PluginMethod
    public void saveAndShareFile(PluginCall call) {
        final String rawName = call.getString("filename", "leafpulse_export.bin");
        final String mimeType = call.getString("mimeType", "application/octet-stream");
        final String base64 = call.getString("base64", "");
        final String title = call.getString("title", "Share LeafPulse Report");

        // Sanitize filename to a single safe segment
        final String safeName = rawName.replaceAll("[^a-zA-Z0-9._-]", "_");
        if (base64 == null || base64.isEmpty()) {
            call.reject("Empty file content.");
            return;
        }

        ioExecutor.execute(() -> {
            try {
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                File outFile = new File(getContext().getCacheDir(), safeName);
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    fos.write(bytes);
                    fos.flush();
                }

                String authority = getContext().getPackageName() + ".fileprovider";
                Uri uri = FileProvider.getUriForFile(getContext(), authority, outFile);

                Intent shareIntent = new Intent(Intent.ACTION_SEND);
                shareIntent.setType(mimeType);
                shareIntent.putExtra(Intent.EXTRA_STREAM, uri);
                shareIntent.putExtra(Intent.EXTRA_SUBJECT, title);
                shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

                Intent chooser = Intent.createChooser(shareIntent, title);
                chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(chooser);

                JSObject ret = new JSObject();
                ret.put("shared", true);
                ret.put("path", outFile.getAbsolutePath());
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("Native file share failed: " + e.getMessage());
            }
        });
    }

    private void startReaderLoop(final String kind) {
        ioExecutor.execute(() -> {
            byte[] buf = new byte[1024];
            while (readerRunning) {
                try {
                    InputStream in;
                    synchronized (lock) {
                        in = activeIn;
                    }
                    if (in == null) break;
                    int n = in.read(buf);
                    if (n < 0) {
                        closeActiveSockets(true);
                        break;
                    }
                    if (n > 0) {
                        String chunk = new String(buf, 0, n, StandardCharsets.US_ASCII);
                        JSObject ev = new JSObject();
                        ev.put("data", chunk);
                        ev.put("kind", kind);
                        notifyListeners("rx", ev);
                    }
                } catch (IOException e) {
                    if (readerRunning) {
                        closeActiveSockets(true);
                    }
                    break;
                }
            }
        });
    }

    private void closeActiveSockets(boolean emitEvent) {
        boolean wasConnected;
        String prevKind;
        synchronized (lock) {
            wasConnected = (btSocket != null || tcpSocket != null);
            prevKind = activeKind;
            readerRunning = false;
            try { if (activeIn != null) activeIn.close(); } catch (Exception ignored) {}
            try { if (activeOut != null) activeOut.close(); } catch (Exception ignored) {}
            try { if (btSocket != null) btSocket.close(); } catch (Exception ignored) {}
            try { if (tcpSocket != null) tcpSocket.close(); } catch (Exception ignored) {}
            activeIn = null;
            activeOut = null;
            btSocket = null;
            tcpSocket = null;
            activeKind = "none";
        }
        if (emitEvent && wasConnected) {
            JSObject ev = new JSObject();
            ev.put("kind", prevKind);
            notifyListeners("disconnected", ev);
        }
    }

    @PluginMethod
    public void startVoiceRecognition(PluginCall call) {
        final String lang = call.getString("lang", "en-US");
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang);
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        intent.putExtra(RecognizerIntent.EXTRA_PROMPT, "Ask LeafMind Co-Pilot...");
        if (intent.resolveActivity(getContext().getPackageManager()) == null) {
            call.reject("Speech recognizer unavailable on this device.");
            return;
        }
        try {
            startActivityForResult(call, intent, "handleVoiceResult");
        } catch (Exception e) {
            call.reject("Speech recognition launch failed: " + e.getMessage());
        }
    }

    @ActivityCallback
    private void handleVoiceResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject ret = new JSObject();
        if (result != null && result.getResultCode() == Activity.RESULT_OK && result.getData() != null) {
            ArrayList<String> matches = result.getData().getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
            String transcript = (matches != null && !matches.isEmpty()) ? matches.get(0) : "";
            ret.put("transcript", transcript);
            ret.put("cancelled", false);
        } else {
            ret.put("transcript", "");
            ret.put("cancelled", true);
        }
        call.resolve(ret);
    }

    @PluginMethod
    public void speakText(PluginCall call) {
        final String text = call.getString("text", "").trim();
        if (text.isEmpty()) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            call.resolve(ret);
            return;
        }
        Runnable speakTask = () -> {
            if (tts == null) {
                pendingTtsText = text;
                tts = new TextToSpeech(getContext().getApplicationContext(), status -> {
                    if (status == TextToSpeech.SUCCESS && tts != null) {
                        tts.setLanguage(Locale.US);
                        tts.setSpeechRate(1.04f);
                        ttsReady = true;
                        if (pendingTtsText != null && !pendingTtsText.isEmpty()) {
                            tts.speak(pendingTtsText, TextToSpeech.QUEUE_FLUSH, null, "leafmind");
                            pendingTtsText = null;
                        }
                    }
                });
            } else if (ttsReady) {
                tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "leafmind");
            } else {
                pendingTtsText = text;
            }
        };
        if (getActivity() != null) {
            getActivity().runOnUiThread(speakTask);
        } else {
            speakTask.run();
        }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void stopSpeak(PluginCall call) {
        pendingTtsText = null;
        if (tts != null) {
            try { tts.stop(); } catch (Exception ignored) {}
        }
        call.resolve();
    }

    @Override
    protected void handleOnDestroy() {
        pendingTtsText = null;
        if (tts != null) {
            try { tts.stop(); } catch (Exception ignored) {}
            try { tts.shutdown(); } catch (Exception ignored) {}
            tts = null;
            ttsReady = false;
        }
        closeActiveSockets(false);
        ioExecutor.shutdownNow();
        super.handleOnDestroy();
    }
}
