package io.github.pettocrypto_hash.voidrunners;

import android.os.Bundle;
import android.webkit.WebView;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

/**
 * VOID RUNNERS runs full screen: status and navigation bar stay hidden, a swipe from the edge shows
 * them for a moment. Capacitor's SystemBars hides them once at start (capacitor.config.json); ads,
 * the Play purchase sheet and the app switcher bring them back, so they are hidden again whenever
 * the game window regains focus.
 *
 * Interruptions (a notification, the notification shade, a call, an ad, another app): whenever the
 * activity resumes or its window gets the focus back, the WebView's JavaScript timers are switched
 * on again – WebView.pauseTimers() is global for the process and its counterpart can get lost
 * between SDKs (see VrSystemPlugin). The page handles everything else itself (src/core/lifecycle.js).
 */
public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(VrSystemPlugin.class);
        super.onCreate(savedInstanceState);
        hideSystemBars();
    }

    @Override
    public void onResume() {
        super.onResume();
        resumeWebViewTimers();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            hideSystemBars();
            resumeWebViewTimers();
        }
    }

    private void resumeWebViewTimers() {
        if (getBridge() == null) return;
        WebView webView = getBridge().getWebView();
        if (webView != null) webView.resumeTimers();
    }

    private void hideSystemBars() {
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        controller.hide(WindowInsetsCompat.Type.systemBars());
    }
}
