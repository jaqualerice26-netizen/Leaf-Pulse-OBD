package com.leafpulse.obd;

import android.content.Intent;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebView;

import androidx.activity.OnBackPressedCallback;
import androidx.core.graphics.Insets;
import androidx.core.splashscreen.SplashScreen;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private int topInsetPx = 0;
    private int bottomInsetPx = 0;
    private int kbInsetPx = 0;
    private OnBackPressedCallback predictiveBackCallback;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Android 12–15 official Jetpack Core SplashScreen handoff (zero flash)
        SplashScreen.installSplashScreen(this);

        registerPlugin(LeafNativeTransportPlugin.class);
        registerPlugin(SensorFusionPlugin.class);
        registerPlugin(VaultStoragePlugin.class);
        registerPlugin(DeviceProfilerPlugin.class);
        super.onCreate(savedInstanceState);

        // Edge-to-edge obsidian canvas: zero gray/white flash from OS splash into WebView
        final int obsidian = Color.parseColor("#04060A");
        getWindow().getDecorView().setBackgroundColor(obsidian);
        if (getBridge() != null && getBridge().getWebView() != null) {
            final WebView wv = getBridge().getWebView();
            wv.setBackgroundColor(obsidian);
            // Protect live OBD telemetry WebView renderer from aggressive OS background kills
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                wv.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
            }
        }
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            getWindow().setStatusBarContrastEnforced(false);
            getWindow().setNavigationBarContrastEnforced(false);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            // Android 15 (API 35) edge-to-edge standard cutout mode
            getWindow().getAttributes().layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS;
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            getWindow().getAttributes().layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        }
        WindowInsetsControllerCompat ctl = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        ctl.setAppearanceLightStatusBars(false);
        ctl.setAppearanceLightNavigationBars(false);

        // Feed real system bar + soft keyboard heights to CSS (--sat / --sab / --kb)
        final View root = getWindow().getDecorView();
        ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            Insets ime = insets.getInsets(WindowInsetsCompat.Type.ime());
            topInsetPx = bars.top;
            bottomInsetPx = bars.bottom;
            kbInsetPx = Math.max(0, ime.bottom - bars.bottom);
            pushInsetsToWebView();
            return ViewCompat.onApplyWindowInsets(v, insets);
        });

        // Android 14/15 Predictive Back + Jetpack OnBackPressedDispatcher integration
        predictiveBackCallback = new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                final WebView wv = (getBridge() != null) ? getBridge().getWebView() : null;
                if (wv == null) {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                    setEnabled(true);
                    return;
                }
                wv.evaluateJavascript(
                        "(function(){return typeof window.__lpHandleNativeBack==='function'?Boolean(window.__lpHandleNativeBack()):false;})()",
                        result -> {
                            if (!"true".equals(result)) {
                                setEnabled(false);
                                getOnBackPressedDispatcher().onBackPressed();
                                setEnabled(true);
                            }
                        }
                );
            }
        };
        getOnBackPressedDispatcher().addCallback(this, predictiveBackCallback);

        handleShortcutIntent(getIntent(), true);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleShortcutIntent(intent, false);
    }

    private void handleShortcutIntent(Intent intent, boolean isColdStart) {
        if (intent == null) return;
        final String raw = intent.getStringExtra("lp_shortcut");
        if (raw == null || raw.isEmpty()) return;
        final String safe;
        if ("connect".equals(raw) || "cells".equals(raw) || "controls".equals(raw) || "copilot".equals(raw)) {
            safe = raw;
        } else {
            return;
        }
        intent.removeExtra("lp_shortcut");
        final String js = "(function(){if(typeof window.__lpHandleShortcut==='function'){window.__lpHandleShortcut('" + safe + "');}else{window.__lpPendingShortcut='" + safe + "';}})();";
        if (getBridge() == null || getBridge().getWebView() == null) return;
        final WebView wv = getBridge().getWebView();
        wv.post(() -> wv.evaluateJavascript(js, null));
        if (isColdStart) {
            wv.postDelayed(() -> wv.evaluateJavascript(js, null), 1200);
        }
    }

    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (level >= TRIM_MEMORY_RUNNING_LOW) {
            if (getBridge() != null && getBridge().getWebView() != null) {
                getBridge().getWebView().post(() ->
                    getBridge().getWebView().evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('leafpulse:trimMemory',{detail:{level:" + level + "}}));",
                        null
                    )
                );
            }
        }
    }

    @Override
    public void onPause() {
        dispatchNativeLifecycleEvent("leafpulse:appPause");
        super.onPause();
    }

    @Override
    public void onResume() {
        super.onResume();
        pushInsetsToWebView();
        dispatchNativeLifecycleEvent("leafpulse:appResume");
    }

    private void dispatchNativeLifecycleEvent(final String eventName) {
        if (getBridge() == null) return;
        final WebView wv = getBridge().getWebView();
        if (wv == null) return;
        wv.post(() -> wv.evaluateJavascript(
                "window.dispatchEvent(new CustomEvent('" + eventName + "'));",
                null
        ));
    }

    private void pushInsetsToWebView() {
        if (getBridge() == null) return;
        final WebView wv = getBridge().getWebView();
        if (wv == null) return;
        final float density = getResources().getDisplayMetrics().density;
        final int topCss = Math.round(topInsetPx / density);
        final int bottomCss = Math.round(bottomInsetPx / density);
        final int kbCss = Math.round(kbInsetPx / density);
        final String js = "(function(){var s=document.documentElement.style;"
                + "s.setProperty('--sat','" + topCss + "px');"
                + "s.setProperty('--sab','" + bottomCss + "px');"
                + "s.setProperty('--kb','" + kbCss + "px');})();";
        wv.post(() -> wv.evaluateJavascript(js, null));
        // Re-apply after page load in case the first injection ran before the DOM existed
        wv.postDelayed(() -> wv.evaluateJavascript(js, null), 900);
    }
}
