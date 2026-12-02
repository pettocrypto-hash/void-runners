package io.github.pettocrypto_hash.voidrunners;

import android.app.Activity;
import android.content.Context;
import android.content.pm.ActivityInfo;
import android.webkit.WebView;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * The app's own small bridge to the system (JavaScript: src/native/plugins.js, VrSystem).
 *
 * resumeTimers(): WebView.pauseTimers() stops the JavaScript timers of EVERY WebView in the process,
 * and any SDK inside the app may call it (ad SDKs do when the app is interrupted). If its resume gets
 * lost, the game's page keeps drawing but no setTimeout fires any more. The page notices that
 * (src/core/timers.js: frames keep coming, a zero-delay timeout does not) and asks for its timers
 * back here. MainActivity does the same on every resume and focus gain.
 *
 * setOrientation({ landscape }) (2.0, setting "Ausrichtung"): locks the activity to portrait or to
 * landscape (both sides, the sensor picks which) and remembers it, so the next start opens in it
 * (MainActivity.applySavedOrientation). Turning the phone alone never changes the orientation.
 */
@CapacitorPlugin(name = "VrSystem")
public class VrSystemPlugin extends Plugin {

    static final String PREFS = "vr_system";
    static final String KEY_LANDSCAPE = "landscape";

    static int orientationFor(boolean landscape) {
        return landscape ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE : ActivityInfo.SCREEN_ORIENTATION_PORTRAIT;
    }

    @PluginMethod
    public void setOrientation(PluginCall call) {
        final boolean landscape = Boolean.TRUE.equals(call.getBoolean("landscape", false));
        final Activity activity = getActivity();
        try {
            activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(KEY_LANDSCAPE, landscape).apply();
        } catch (Exception ignored) {
            // no storage: the lock still applies to this session
        }
        activity.runOnUiThread(() -> {
            try {
                int want = orientationFor(landscape);
                if (activity.getRequestedOrientation() != want) activity.setRequestedOrientation(want);
            } catch (Exception ignored) {
                // an activity that is finishing: nothing to lock
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void resumeTimers(PluginCall call) {
        getActivity()
            .runOnUiThread(() -> {
                try {
                    WebView webView = getBridge().getWebView();
                    if (webView != null) webView.resumeTimers();
                } catch (Exception ignored) {
                    // a WebView that is being torn down: nothing to resume
                }
                call.resolve();
            });
    }
}
