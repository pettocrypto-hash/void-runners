// The Capacitor plugins of the Android app. The game has no bundler, so a browser cannot resolve these
// bare imports: this file only runs inside the app, from www/, where tools/build-android.mjs bundles it
// with esbuild (over the copy build:www made). The web version never imports it – src/native/native.js
// loads it only inside the native shell. @capacitor/app has no JavaScript here: its native part alone
// turns Back into history.back() (main.js's popstate guard closes the top screen).
export { AdMob, RewardAdPluginEvents, InterstitialAdPluginEvents } from '@capacitor-community/admob';
export { NativePurchases, PURCHASE_TYPE } from '@capgo/native-purchases';
export { Haptics } from '@capacitor/haptics';
