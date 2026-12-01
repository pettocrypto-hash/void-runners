package io.github.pettocrypto_hash.voidrunners;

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
 */
@CapacitorPlugin(name = "VrSystem")
public class VrSystemPlugin extends Plugin {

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
