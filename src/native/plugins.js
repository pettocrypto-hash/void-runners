// The Capacitor plugins of the Android app. The game has no bundler, so a browser cannot resolve these
// bare imports: this file only runs inside the app, from www/, where tools/build-android.mjs bundles it
// with esbuild (over the copy build:www made). The web version never imports it – src/native/native.js
// loads it only inside the native shell. @capacitor/app's native part turns Back into history.back()
// (main.js's popstate guard closes the top screen) – that only works while NO 'backButton' listener is
// registered, so never add one; its pause / resume events feed the lifecycle (native.js).
// VrSystem is the app's own small plugin (android: VrSystemPlugin.java): resumeTimers(), setOrientation(),
// and since 2.2 Google Play's in-app update and review (checkUpdate, startUpdate, openStore, requestReview –
// src/native/play-core.js decides when).
export { AdMob, RewardAdPluginEvents, InterstitialAdPluginEvents } from '@capacitor-community/admob';
export { NativePurchases, PURCHASE_TYPE } from '@capgo/native-purchases';
export { Haptics } from '@capacitor/haptics';
export { App } from '@capacitor/app';
import { registerPlugin } from '@capacitor/core';
export const VrSystem = registerPlugin('VrSystem');
