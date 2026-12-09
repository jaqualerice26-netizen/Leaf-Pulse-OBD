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

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(LeafNativeTransportPlugin.class);
        registerPlugin(SensorFusionPlugin.class);
        registerPlugin(VaultStoragePlugin.class);
        registerPlugin(DeviceProfilerPlugin.class);
        registerPlugin(LocalLlmPlugin.class);
        super.onCreate(savedInstanceState);

        // Edge-to-edge: draw under fully transparent status & navigation bars (first-party Google style)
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

        // Feed real system bar heights to CSS (--sat / --sab) since older WebViews report env() as 0
        final View root = getWindow().getDecorView();
        ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            topInsetPx = bars.top;
            bottomInsetPx = bars.bottom;
            pushInsetsToWebView();
            return ViewCompat.onApplyWindowInsets(v, insets);
        });
    }

    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (level >= TRIM_MEMORY_RUNNING_LOW) {
            LocalLlmPlugin.forceUnloadStatic();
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
    public void onResume() {
        super.onResume();
        pushInsetsToWebView();
    }

    private void pushInsetsToWebView() {
        if (getBridge() == null) return;
        final WebView wv = getBridge().getWebView();
        if (wv == null) return;
        final float density = getResources().getDisplayMetrics().density;
        final int topCss = Math.round(topInsetPx / density);
        final int bottomCss = Math.round(bottomInsetPx / density);
        final String js = "(function(){var s=document.documentElement.style;"
                + "s.setProperty('--sat','" + topCss + "px');"
                + "s.setProperty('--sab','" + bottomCss + "px');})();";
        wv.post(() -> wv.evaluateJavascript(js, null));
        // Re-apply after page load in case the first injection ran before the DOM existed
        wv.postDelayed(() -> wv.evaluateJavascript(js, null), 900);
    }
}
