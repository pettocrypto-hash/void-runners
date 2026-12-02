package io.github.pettocrypto_hash.voidrunners;

import android.content.Context;
import android.os.Bundle;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

/**
 * VOID RUNNERS runs full screen: status and navigation bar stay hidden, a swipe from the edge shows
 * them for a moment. Capacitor's SystemBars hides them once at start (capacitor.config.json); ads,
 * the Play purchase sheet and the app switcher bring them back, so when the game window regains the
 * focus they are hidden again – but only when they are really showing (2.0, plan Phase 1.5: a hide on
 * every focus change resized the page after each notification shade).
 *
 * Interruptions (a notification, the notification shade, a call, an ad, another app): whenever the
 * activity resumes or its window gets the focus back, the WebView's JavaScript timers are switched
 * on again – WebView.pauseTimers() is global for the process and its counterpart can get lost
 * between SDKs (see VrSystemPlugin). The page handles everything else itself (src/core/lifecycle.js).
 *
 * 2.0 (plan Phase 1.5): Android may end the WebView's renderer process in the background to free
 * memory. Without a handler that ends the whole app; here the activity starts again instead, and the
 * page continues the run it kept when it was hidden (voidrunners.run, src/game/snapshot.js).
 */
public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(VrSystemPlugin.class);
        bridgeBuilder.addWebViewListener(
            new WebViewListener() {
                @Override
                public boolean onRenderProcessGone(WebView webView, RenderProcessGoneDetail detail) {
                    recreate();
                    return true; // handled: the app is not ended
                }
            }
        );
        super.onCreate(savedInstanceState);
        applySavedOrientation();
        hideSystemBars(true);
    }

    /** 2.0: opens in the orientation chosen in the settings (VrSystemPlugin.setOrientation); portrait by default. */
    private void applySavedOrientation() {
        try {
            boolean landscape = getSharedPreferences(VrSystemPlugin.PREFS, Context.MODE_PRIVATE).getBoolean(VrSystemPlugin.KEY_LANDSCAPE, false);
            int want = VrSystemPlugin.orientationFor(landscape);
            if (getRequestedOrientation() != want) setRequestedOrientation(want);
        } catch (Exception ignored) {
            // the manifest's portrait stays
        }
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
            hideSystemBars(false);
            resumeWebViewTimers();
        }
    }

    private void resumeWebViewTimers() {
        if (getBridge() == null) return;
        WebView webView = getBridge().getWebView();
        if (webView != null) webView.resumeTimers();
    }

    /** Hides the system bars; unless `always`, only when at least one of them is showing right now. */
    private void hideSystemBars(boolean always) {
        if (!always) {
            WindowInsetsCompat insets = ViewCompat.getRootWindowInsets(getWindow().getDecorView());
            // checked one by one: isVisible(mask) is only true when every type in the mask shows
            if (insets != null && !insets.isVisible(WindowInsetsCompat.Type.statusBars()) && !insets.isVisible(WindowInsetsCompat.Type.navigationBars())) return;
        }
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        controller.hide(WindowInsetsCompat.Type.systemBars());
    }
}
