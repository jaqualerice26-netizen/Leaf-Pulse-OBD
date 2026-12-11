package com.leafpulse.obd;

import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebView;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private int topInsetPx = 0;
    private int bottomInsetPx = 0;
    private int kbInsetPx = 0;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(LeafNativeTransportPlugin.class);
        registerPlugin(SensorFusionPlugin.class);
        registerPlugin(VaultStoragePlugin.class);
        registerPlugin(DeviceProfilerPlugin.class);
        super.onCreate(savedInstanceState);

        // Edge-to-edge obsidian canvas: zero gray/white flash from OS splash into WebView
        final int obsidian = Color.parseColor("#04060A");
        getWindow().getDecorView().setBackgroundColor(obsidian);
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().setBackgroundColor(obsidian);
        }
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            getWindow().setStatusBarContrastEnforced(false);
            getWindow().setNavigationBarContrastEnforced(false);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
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
