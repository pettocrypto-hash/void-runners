package io.github.pettocrypto_hash.voidrunners;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.webkit.WebView;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.play.core.appupdate.AppUpdateInfo;
import com.google.android.play.core.appupdate.AppUpdateManager;
import com.google.android.play.core.appupdate.AppUpdateManagerFactory;
import com.google.android.play.core.appupdate.AppUpdateOptions;
import com.google.android.play.core.install.model.AppUpdateType;
import com.google.android.play.core.install.model.UpdateAvailability;
import com.google.android.play.core.review.ReviewInfo;
import com.google.android.play.core.review.ReviewManager;
import com.google.android.play.core.review.ReviewManagerFactory;
import java.util.concurrent.atomic.AtomicBoolean;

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
 *
 * 2.2 (PLAN-2.2.md E, G) – Google Play's in-app updates and in-app review (Play Core libraries
 * app-update and review, android/app/build.gradle). The page decides when to ask
 * (src/native/play-core.js); these calls only report and start, and none of them ever rejects:
 * checkUpdate() → { available, inProgress, immediate, code } or { error } (a build Play did not
 *   install – the DEV app, a sideloaded APK – answers with an error: no prompt there).
 * startUpdate({ resume? }) → { result: 'ok' | 'canceled' | 'failed' | 'notAllowed' | 'none' }:
 *   Google's immediate update (its own full-screen dialog and download; once installed, Play restarts
 *   the app in the new version). An immediate update this app started that is still running is
 *   resumed; with resume: true only that ('none' when nothing of ours runs any more). Play's fresh
 *   answer before the dialog comes within INFO_TIMEOUT_MS or the call ends 'failed' (2.2 review: a
 *   Play that never answered held the prompt's button until the app restarted).
 * cancelUpdate() → { canceled }: the page closed its prompt (SPÄTER, Back) while startUpdate still
 *   waits for Play's answer – that call ends 'canceled' at once, and the late answer starts nothing
 *   (2.2 review: Google's dialog came up over the menu after the player had said SPÄTER). Once Play
 *   answered, its dialog is on its way and this cancels nothing ({ canceled: false }).
 * openStore() → { opened }: the game's page in the Play Store (its web page without the Play app).
 * prepareReview() → { ok }: Google's review info fetched ahead (its own advice), kept for the next
 *   requestReview within REVIEW_AHEAD_MS – whose window then opens at once.
 * requestReview() → { ok }: Google's review window from that fetched answer – only from it (2.2
 *   review: no request of its own, whose window would open a moment later over whatever comes next).
 *   ok: the flow ran; Google decides whether its window shows and never tells.
 */
@CapacitorPlugin(name = "VrSystem")
public class VrSystemPlugin extends Plugin {

    static final String PREFS = "vr_system";
    static final String KEY_LANDSCAPE = "landscape";
    static final long INFO_TIMEOUT_MS = 10000L; // Play answers in well under a second; without an answer by then there is none
    // Google: a ReviewInfo is valid for a limited time only – fetched while the results show, used in the menu
    static final long REVIEW_AHEAD_MS = 5 * 60 * 1000L;

    /** A startUpdate call; it ends exactly once (Play's dialog, 'failed', or 'canceled' by cancelUpdate). */
    private static final class Waiting {
        final PluginCall call;
        final AtomicBoolean settled = new AtomicBoolean(false);

        Waiting(PluginCall call) {
            this.call = call;
        }
    }

    /** prepareReview's answer and when it came (SystemClock.elapsedRealtime). */
    private static final class Ahead {
        final ReviewInfo info;
        final long at;

        Ahead(ReviewInfo info, long at) {
            this.info = info;
            this.at = at;
        }
    }

    private AppUpdateManager updates; // created on first use
    private ReviewManager reviews; // created on first use
    private volatile Waiting updateWaiting; // the last startUpdate (cancelUpdate ends it while it still waits)
    private volatile Ahead reviewAhead; // prepareReview's answer, for one requestReview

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

    private AppUpdateManager updateManager() {
        if (updates == null) updates = AppUpdateManagerFactory.create(getContext());
        return updates;
    }

    private static JSObject error(String what) {
        JSObject r = new JSObject();
        r.put("error", what);
        return r;
    }

    private static void resolveResult(PluginCall call, String result) {
        JSObject r = new JSObject();
        r.put("result", result);
        call.resolve(r);
    }

    @PluginMethod
    public void checkUpdate(PluginCall call) {
        try {
            updateManager()
                .getAppUpdateInfo()
                .addOnSuccessListener(info -> {
                    try {
                        int availability = info.updateAvailability();
                        JSObject r = new JSObject();
                        r.put("available", availability == UpdateAvailability.UPDATE_AVAILABLE);
                        r.put("inProgress", availability == UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS);
                        r.put("immediate", info.isUpdateTypeAllowed(AppUpdateType.IMMEDIATE));
                        r.put("code", info.availableVersionCode());
                        call.resolve(r);
                    } catch (Exception e) {
                        call.resolve(error("info"));
                    }
                })
                .addOnFailureListener(e -> call.resolve(error("play")));
        } catch (Exception e) {
            call.resolve(error("init"));
        }
    }

    @PluginMethod
    public void startUpdate(PluginCall call) {
        final Activity activity = getActivity();
        final boolean resumeOnly = Boolean.TRUE.equals(call.getBoolean("resume", false));
        // the call ends once: with Play's dialog, 'failed' when Play's answer does not come in time, or
        // 'canceled' when the page closed its prompt first (cancelUpdate) – a late answer then starts
        // nothing, the page has moved on
        final Waiting waiting = new Waiting(call);
        final AtomicBoolean settled = waiting.settled;
        updateWaiting = waiting;
        final Handler handler = new Handler(Looper.getMainLooper());
        final Runnable giveUp = () -> {
            if (settled.compareAndSet(false, true)) resolveResult(call, "failed");
        };
        try {
            final AppUpdateManager manager = updateManager();
            handler.postDelayed(giveUp, INFO_TIMEOUT_MS);
            // a fresh answer: Play starts an update from one AppUpdateInfo only once
            manager
                .getAppUpdateInfo()
                .addOnSuccessListener(info -> {
                    handler.removeCallbacks(giveUp);
                    if (settled.compareAndSet(false, true)) launchUpdate(call, manager, info, activity, resumeOnly);
                })
                .addOnFailureListener(e -> {
                    handler.removeCallbacks(giveUp);
                    if (settled.compareAndSet(false, true)) resolveResult(call, "failed");
                });
        } catch (Exception e) {
            handler.removeCallbacks(giveUp);
            if (settled.compareAndSet(false, true)) resolveResult(call, "failed");
        }
    }

    @PluginMethod
    public void cancelUpdate(PluginCall call) {
        final Waiting waiting = updateWaiting;
        final boolean canceled = waiting != null && waiting.settled.compareAndSet(false, true);
        if (canceled) resolveResult(waiting.call, "canceled"); // the page's startUpdate ends here
        JSObject r = new JSObject();
        r.put("canceled", canceled);
        call.resolve(r);
    }

    private static void launchUpdate(PluginCall call, AppUpdateManager manager, AppUpdateInfo info, Activity activity, boolean resumeOnly) {
        try {
            int availability = info.updateAvailability();
            boolean running = availability == UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS;
            if (resumeOnly && !running) {
                resolveResult(call, "none"); // nothing of ours runs any more: the page asks Play afresh
                return;
            }
            if (!running && availability != UpdateAvailability.UPDATE_AVAILABLE) {
                resolveResult(call, "none");
                return;
            }
            if (!running && !info.isUpdateTypeAllowed(AppUpdateType.IMMEDIATE)) {
                resolveResult(call, "notAllowed"); // the page opens the Play Store instead
                return;
            }
            manager
                .startUpdateFlow(info, activity, AppUpdateOptions.newBuilder(AppUpdateType.IMMEDIATE).build())
                .addOnSuccessListener(code -> {
                    if (code != null && code == Activity.RESULT_OK) resolveResult(call, "ok");
                    else if (code != null && code == Activity.RESULT_CANCELED) resolveResult(call, "canceled");
                    else resolveResult(call, "failed");
                })
                .addOnFailureListener(e -> resolveResult(call, "failed"));
        } catch (Exception e) {
            resolveResult(call, "failed");
        }
    }

    @PluginMethod
    public void openStore(PluginCall call) {
        final Activity activity = getActivity();
        activity.runOnUiThread(() -> {
            JSObject r = new JSObject();
            r.put("opened", openStoreListing(activity));
            call.resolve(r);
        });
    }

    static boolean openStoreListing(Activity activity) {
        String id = activity.getPackageName();
        try {
            Intent market = new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + id));
            market.setPackage("com.android.vending"); // the Play Store itself, not another app that claims market://
            activity.startActivity(market);
            return true;
        } catch (Exception ignored) {
            // no Play Store app: its web page
        }
        try {
            activity.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=" + id)));
            return true;
        } catch (Exception e) {
            return false;
        }
    }

    private ReviewManager reviewManager() {
        if (reviews == null) reviews = ReviewManagerFactory.create(getContext());
        return reviews;
    }

    private static void resolveOk(PluginCall call, boolean ok) {
        JSObject r = new JSObject();
        r.put("ok", ok);
        call.resolve(r);
    }

    @PluginMethod
    public void prepareReview(PluginCall call) {
        try {
            reviewManager()
                .requestReviewFlow()
                .addOnCompleteListener(request -> {
                    ReviewInfo info = request.isSuccessful() ? request.getResult() : null;
                    if (info != null) reviewAhead = new Ahead(info, SystemClock.elapsedRealtime());
                    resolveOk(call, info != null);
                });
        } catch (Exception e) {
            resolveOk(call, false);
        }
    }

    @PluginMethod
    public void requestReview(PluginCall call) {
        final Activity activity = getActivity();
        try {
            final ReviewManager manager = reviewManager();
            final Ahead ahead = reviewAhead;
            reviewAhead = null; // one window per answer
            // 2.2 review: only a fresh answer fetched ahead – none, or a stale one: no window (the page
            // asks again after a later run)
            if (ahead == null || SystemClock.elapsedRealtime() - ahead.at > REVIEW_AHEAD_MS) {
                resolveOk(call, false);
                return;
            }
            activity.runOnUiThread(() -> launchReview(call, manager, ahead.info, activity));
        } catch (Exception e) {
            resolveOk(call, false);
        }
    }

    private static void launchReview(PluginCall call, ReviewManager manager, ReviewInfo info, Activity activity) {
        try {
            // 2.2 review: ok only when the flow really ran (before: true even after a failed launch,
            // which marked the profile asked and never asked again)
            manager.launchReviewFlow(activity, info).addOnCompleteListener(flow -> resolveOk(call, flow.isSuccessful()));
        } catch (Exception e) {
            resolveOk(call, false);
        }
    }
}
